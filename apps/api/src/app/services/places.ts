import { readFile } from 'node:fs/promises';

import Flatbush from 'flatbush';
import pointInPolygon from 'point-in-polygon-hao';
import { z } from 'zod';

import { chinaTiles } from './china-tiles.ts';

const name = z.string().trim().min(1);
const place = z.object({
  province: name,
  city: name,
  district: name.optional(),
  country: name.optional(),
});
export type Place = z.infer<typeof place>;

function normalizedName(text: string) {
  return text.normalize('NFC').toLowerCase().replace(/\s+/g, '');
}

function searchName(place: Place) {
  return normalizedName([place.country, place.province, place.city, place.district].join(''));
}

function aliases(name: string) {
  const parts = name
    .split(/[()]/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts
    .flatMap((part) => [
      part,
      part.replace(
        /(?:省|市|县|区|區|縣|都|府|自治区|特别行政区| province| city| prefecture)$/i,
        '',
      ),
      part.replace(/shi$/i, ''),
    ])
    .filter((part) => part.length >= 2);
}

function exactMatcher(labels: Set<string>) {
  const terms = new Set([...labels].map(foldedName));
  return (term: string) => {
    if (!terms.has(term)) return;
    const matches = new Map<string, boolean>();
    return (place: Place) =>
      Object.values(place).some((value) => {
        if (!value) return false;
        if (!matches.has(value))
          matches.set(
            value,
            aliases(value).some((alias) => foldedName(alias) === term),
          );
        return matches.get(value);
      });
  };
}

const crs = z
  .object({
    type: z.literal('name'),
    properties: z.object({
      name: z.enum(['urn:ogc:def:crs:OGC:1.3:CRS84', 'urn:ogc:def:crs:EPSG::4326', 'EPSG:4326']),
    }),
  })
  .optional();
const collection = <T extends z.ZodType>(properties: T) =>
  z.object({
    type: z.literal('FeatureCollection'),
    crs,
    features: z
      .array(
        z.object({
          type: z.literal('Feature'),
          crs,
          properties,
          geometry: z.object({
            type: z.enum(['Polygon', 'MultiPolygon']),
            crs,
            coordinates: z.array(z.unknown()).min(1),
          }),
        }),
      )
      .min(1),
  });

function validPosition(lng: number, lat: number) {
  return (
    Number.isFinite(lng) && Math.abs(lng) <= 180 && Number.isFinite(lat) && Math.abs(lat) <= 90
  );
}

// Validate in place rather than cloning millions of positions through a nested schema.
function validateRing(ring: unknown, where: string): asserts ring is number[][] {
  if (!Array.isArray(ring) || ring.length < 4) throw new Error(`${where}: expected 4+ positions`);
  let twiceArea = 0;
  for (let i = 0; i < ring.length; i++) {
    const point = ring[i];
    if (
      !Array.isArray(point) ||
      (point.length !== 2 && point.length !== 3) ||
      !validPosition(point[0], point[1]) ||
      (point.length === 3 && !Number.isFinite(point[2]))
    ) {
      throw new Error(`${where}[${i}]: invalid WGS84 position`);
    }
    if (i > 0) {
      const [x, y] = ring[0];
      const [a, b] = ring[i - 1];
      twiceArea += (a - x) * (point[1] - y) - (b - y) * (point[0] - x);
    }
  }
  const first: number[] = ring[0];
  const last = ring.at(-1);
  if (first.length !== last.length || first.some((value, i) => value !== last[i])) {
    throw new Error(`${where}: unclosed ring`);
  }
  if (!twiceArea) throw new Error(`${where}: zero-area ring`);
}

function parsePolygon(value: unknown, where: string) {
  if (!Array.isArray(value) || !value.length) throw new Error(`${where}: expected polygon rings`);
  const rings = value.map((ring: unknown, i) => {
    validateRing(ring, `${where}.rings[${i}]`);
    return ring;
  });
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity;
  for (const [lng, lat] of rings[0]) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  for (const hole of rings.slice(1)) {
    if (pointInPolygon(hole[0], [rings[0]]) === false) throw new Error(`${where}: exterior hole`);
  }
  return { rings, west, south, east, north };
}

function indexFeatures<T>(
  features: { properties: T; geometry: { type: string; coordinates: unknown[] } }[],
  priority: (properties: T) => number = () => 0,
) {
  // Index islands separately so distant parts of a city don't inflate its search envelope.
  const parts = features.flatMap(({ geometry, properties }, i) => {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    return polygons.map((polygon, j) => ({
      ...parsePolygon(polygon, `features[${i}].polygons[${j}]`),
      properties,
    }));
  });
  const index = new Flatbush(parts.length);
  for (const part of parts) index.add(part.west, part.south, part.east, part.north);
  index.finish();
  return (lat: number, lng: number) => {
    if (!validPosition(lng, lat)) return undefined;
    const candidates = index.search(lng, lat, lng, lat);
    candidates.sort(
      (a, b) => priority(parts[b].properties) - priority(parts[a].properties) || a - b,
    );
    for (const id of candidates) {
      const { rings, properties } = parts[id];
      if (pointInPolygon([lng, lat], rings) !== false) return properties;
    }
    return undefined;
  };
}

/**
 * Local UTF-8 GeoJSON FeatureCollection, WGS84 [longitude, latitude, optional altitude].
 * Supply topologically valid Polygons/MultiPolygons split at the antimeridian.
 * Properties must contain province and city, optionally district and country;
 * e.g. {province: '广东省', city: '深圳市', district: '南山区'}. No GCJ-02 conversion.
 * Edges (including hole edges) count. Districts win, then the first feature in file order.
 */
export async function loadPlaces(path: string) {
  const { features } = collection(place).parse(JSON.parse(await readFile(path, 'utf8')));
  const lookup = indexFeatures(features, (properties) => Number(!!properties.district));
  const names = new Set(features.map(({ properties }) => searchName(properties)));
  const labels = new Set(
    features.flatMap(({ properties }) =>
      Object.values(properties).flatMap((name) => (name ? aliases(name) : [])),
    ),
  );
  const match = exactMatcher(labels);

  return {
    labels,
    search(query: string, exact = false) {
      if (exact) return match(foldedName(query));
      const term = normalizedName(query);
      const matches = new Set([...names].filter((name) => name.includes(term)));
      return matches.size ? (place: Place) => matches.has(searchName(place)) : undefined;
    },
    lookup(lat: number, lng: number): Place | undefined {
      const match = lookup(lat, lng);
      return match && { ...match };
    },
  };
}

function foldedName(text: string) {
  return normalizedName(text)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

const provinces = new Map([
  ['Anhui', '安徽省'],
  ['Beijing', '北京市'],
  ['Chongqing', '重庆市'],
  ['Fujian', '福建省'],
  ['Gansu', '甘肃省'],
  ['Guangdong', '广东省'],
  ['Guangxi', '广西壮族自治区'],
  ['Guizhou', '贵州省'],
  ['Hainan', '海南省'],
  ['Hebei', '河北省'],
  ['Heilongjiang', '黑龙江省'],
  ['Henan', '河南省'],
  ['Hubei', '湖北省'],
  ['Hunan', '湖南省'],
  ['Inner', '内蒙古自治区'],
  ['Jiangsu', '江苏省'],
  ['Jiangxi', '江西省'],
  ['Jilin', '吉林省'],
  ['Liaoning', '辽宁省'],
  ['Ningxia', '宁夏回族自治区'],
  ['Qinghai', '青海省'],
  ['Shaanxi', '陕西省'],
  ['Shandong', '山东省'],
  ['Shanghai', '上海市'],
  ['Shanxi', '山西省'],
  ['Sichuan', '四川省'],
  ['Tianjin', '天津市'],
  ['Tibet', '西藏自治区'],
  ['Xinjiang', '新疆维吾尔自治区'],
  ['Yunnan', '云南省'],
  ['Zhejiang', '浙江省'],
]);
const cityNames = new Map(
  chinaTiles.map(([, label, pinyin]) => {
    const [province, city] = label.split(' · ');
    return [`${province}:${pinyin}`, city ?? province];
  }),
);

const prefectures =
  '北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県'.split(
    ' ',
  );

/** Raw geoBoundaries FeatureCollections concatenated without separators, in ADM order. */
export async function loadPlaceLayers(
  path: string,
  sizes: readonly number[],
): Promise<Awaited<ReturnType<typeof loadPlaces>>> {
  const bytes = await readFile(path);
  if (
    (sizes.length !== 2 && sizes.length !== 3) ||
    sizes.some((size) => !Number.isSafeInteger(size) || size <= 0) ||
    sizes.reduce((sum, size) => sum + size, 0) !== bytes.length
  )
    throw new Error('Invalid geoBoundaries layer sizes');

  const [group, country, english] =
    sizes.length === 3 ? ['CHN', '中国', 'China'] : ['JPN', '日本', 'Japan'];
  const countries = [group, country, english].map(foldedName);
  const names = new Set<string>();
  const labels = new Set([group, country, english]);
  const localCities = new Map(
    chinaTiles.map(([, label, pinyin]) => [pinyin, label.split(' · ').at(-1)!]),
  );
  let offset = 0;
  const [provinceAt, cityAt, districtAt] = sizes.map((size, i) => {
    const layer = collection(
      z.object({
        shapeGroup: z.literal(group),
        shapeType: z.literal(`ADM${i + 1}`),
        // Some municipalities have no name in the simplified snapshot.
        shapeName: name.nullable(),
        shapeISO: z.string().nullish(),
      }),
    );
    const { features } = layer.parse(JSON.parse(bytes.toString('utf8', offset, offset + size)));
    offset += size;
    for (const { properties } of features) {
      if (!properties.shapeName) continue;
      if (i === 0) {
        // The pinned CHN ADM1 snapshot mislabels Guangdong as its capital.
        if (properties.shapeName === 'Guangzhou Province')
          properties.shapeName = 'Guangdong Province';
        const local =
          group === 'CHN'
            ? provinces.get(properties.shapeName.split(' ')[0])
            : prefectures[Number(properties.shapeISO?.replace(/^JP-/, '')) - 1];
        if (local) {
          names.add(foldedName(local));
          names.add(foldedName(properties.shapeName));
          properties.shapeName = `${local} (${properties.shapeName})`;
        }
      }
      names.add(foldedName(properties.shapeName));
      for (const label of aliases(properties.shapeName)) labels.add(label);
      if (group === 'CHN' && i === 1) {
        const local = localCities.get(foldedName(properties.shapeName));
        if (local) for (const label of aliases(local)) labels.add(label);
      }
    }
    return indexFeatures(features, ({ shapeName }) => Number(!!shapeName));
  });
  if (group === 'CHN') for (const city of cityNames.values()) names.add(city);
  const match = exactMatcher(labels);
  return {
    labels,
    lookup(lat, lng) {
      const province = provinceAt(lat, lng)?.shapeName;
      const original = cityAt(lat, lng)?.shapeName;
      if (!province || !original) return undefined;
      const local =
        group === 'CHN'
          ? cityNames.get(`${province.split(' ')[0]}:${foldedName(original)}`)
          : undefined;
      const city = local ? `${local} (${original})` : original;
      const district = districtAt?.(lat, lng)?.shapeName;
      return district ? { country, province, city, district } : { country, province, city };
    },
    search(query, exact = false) {
      const term = foldedName(query);
      if (exact) {
        if (countries.includes(term)) return (place) => place.country === country;
        const includes = match(term);
        return includes && ((place) => place.country === country && includes(place));
      }
      const all = countries.some((alias) => alias.includes(term));
      const prefix = countries.find((alias) => term.startsWith(alias));
      const local = prefix ? term.slice(prefix.length) : term;
      if (!all && ![...names].some((name) => name.includes(local) || local.startsWith(name)))
        return undefined;
      return (place) => {
        if (place.country !== country) return false;
        if (all) return true;
        const parts = [place.province, place.city, place.district ?? ''];
        return [
          parts.join(''),
          parts.map((part) => part.replace(/ \([^)]*\)$/, '')).join(''),
          parts.map((part) => part.replace(/^[^()]+ \(([^)]*)\)$/, '$1')).join(''),
        ].some((value) => foldedName(value).includes(local));
      };
    },
  };
}
