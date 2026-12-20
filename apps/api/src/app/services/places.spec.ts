import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';

import { afterEach, expect, it } from 'vitest';

import { loadPlaceLayers, loadPlaces } from './places.ts';

const path = `.places-${randomUUID()}.geojson`;
afterEach(() => rm(path, { force: true }));

const city = { country: '中国', province: '广东省', city: '深圳市' };
const district = { ...city, district: '南山区' };
const shell = [
  [113, 22],
  [115, 22],
  [115, 24],
  [113, 24],
  [113, 22],
];
const hole = [
  [113.5, 22.5],
  [113.5, 23],
  [114, 23],
  [114, 22.5],
  [113.5, 22.5],
];
const island = [
  [116, 22],
  [117, 22],
  [116, 23],
  [116, 22],
];

function feature(properties: unknown, coordinates: unknown, type = 'Polygon') {
  return { type: 'Feature', properties, geometry: { type, coordinates } };
}

async function load(...features: unknown[]) {
  await writeFile(path, JSON.stringify({ type: 'FeatureCollection', features }));
  return loadPlaces(path);
}

it('matches individual islands, not their bounding boxes or lake interiors, and includes edges', async () => {
  const { lookup } = await load(feature(city, [[shell, hole], [island]], 'MultiPolygon'));
  await rm(path);
  expect(lookup(23.5, 114)).toEqual(city);
  expect(lookup(22.75, 113.75)).toBeUndefined();
  expect(lookup(22.75, 114)).toEqual(city);
  expect(lookup(22.25, 116.25)).toEqual(city);
  expect(lookup(22.75, 116.75)).toBeUndefined();
  expect(lookup(22.5, 116.5)).toEqual(city);
  expect(lookup(22, 113)).toEqual(city);
  expect(lookup(23, 115.5)).toBeUndefined();
  expect(lookup(NaN, 114)).toBeUndefined();
});

it('prefers districts, breaks ties by input order, and falls back to the surrounding city', async () => {
  const { lookup } = await load(
    feature(city, [shell]),
    feature({ ...district, adcode: 440305 }, [hole]),
    feature({ ...city, district: '福田区' }, [hole]),
  );
  expect(lookup(22.75, 113.75)).toEqual(district);
  expect(lookup(23, 114)).toEqual(district);
  expect(lookup(23.5, 114)).toEqual(city);
});

it('indexes names from custom boundaries and distinguishes exact locations from substrings', async () => {
  const places = await load(feature(district, [shell]));
  expect(places.labels).toContain('深圳');
  expect(places.search('深圳', true)?.(district)).toBe(true);
  expect(places.search('深圳', true)?.({ ...city, city: '新深圳市' })).toBe(false);
  expect(places.search('深圳')?.(district)).toBe(true);
});

it.each([
  ['empty collection', []],
  ['missing province', [feature({ city: '深圳市' }, [shell])]],
  ['empty district', [feature({ ...city, district: '  ' }, [shell])]],
  ['unsupported geometry', [feature(city, shell, 'LineString')]],
  ['empty polygon', [feature(city, [[]], 'MultiPolygon')]],
  ['unclosed ring', [feature(city, [shell.slice(0, 4)])]],
  [
    'degenerate ring',
    [
      feature(city, [
        [
          [0, 0],
          [1, 1],
          [2, 2],
          [0, 0],
        ],
      ]),
    ],
  ],
  ['bad latitude', [feature(city, [[...shell, [114, 91], shell[0]]])]],
  ['non-numeric longitude', [feature(city, [[...shell, ['114', 23], shell[0]]])]],
  ['exterior hole', [feature(city, [shell, island])]],
] as const)('rejects %s', async (_, features) => {
  await expect(load(...features)).rejects.toThrow(/features/);
});

it('propagates missing file and JSON errors instead of silently disabling lookups', async () => {
  await expect(loadPlaces(path)).rejects.toMatchObject({ code: 'ENOENT' });
  await writeFile(path, '{');
  await expect(loadPlaces(path)).rejects.toThrow(SyntaxError);
});

function layer(shapeGroup: string, level: number, shapeName: string | null, ring = shell) {
  return Buffer.from(
    JSON.stringify({
      type: 'FeatureCollection',
      features: [feature({ shapeGroup, shapeType: `ADM${level}`, shapeName }, [ring])],
    }),
  );
}

async function bundle(...layers: Buffer[]) {
  await writeFile(path, Buffer.concat(layers));
  return loadPlaceLayers(
    path,
    layers.map((bytes) => bytes.length),
  );
}

it('joins byte-delimited Chinese layers at the lookup point and searches original and folded names', async () => {
  const places = await bundle(
    layer('CHN', 1, '辽宁省'),
    layer('CHN', 2, 'Panjinshi'),
    layer('CHN', 3, '雙臺子區 (Shuāngtáizi Qū)', hole),
  );
  const match = {
    country: '中国',
    province: '辽宁省',
    city: '盘锦市 (Panjinshi)',
    district: '雙臺子區 (Shuāngtáizi Qū)',
  };
  expect(places.lookup(22.75, 113.75)).toEqual(match);
  expect(places.labels).toContain('盘锦');
  expect(places.labels).not.toContain('合肥');
  expect(places.search('Panjin', true)?.(match)).toBe(true);
  expect(places.lookup(23.5, 114)).toEqual({
    country: '中国',
    province: '辽宁省',
    city: '盘锦市 (Panjinshi)',
  });
  for (const query of [
    '雙臺子',
    'shuangtaizi qu',
    '辽宁省盘锦',
    '辽宁省 Panjin',
    'Panjin',
    'China',
  ]) {
    expect(places.search(query)?.(match)).toBe(true);
  }
  expect(places.search('Panjin')?.({ ...match, country: '日本' })).toBe(false);
  expect(places.search('Tokyo')).toBeUndefined();
});

it('requires both Japanese layers at the same point and skips unnamed municipalities', async () => {
  const prefecture = layer('JPN', 1, 'Tokyo');
  const places = await bundle(prefecture, layer('JPN', 2, 'Chiyoda', hole));
  expect(places.lookup(22.75, 113.75)).toEqual({
    country: '日本',
    province: 'Tokyo',
    city: 'Chiyoda',
  });
  expect(places.lookup(23.5, 114)).toBeUndefined();
  const unnamed = await bundle(prefecture, layer('JPN', 2, null));
  expect(unnamed.lookup(22.75, 113.75)).toBeUndefined();
});

it('rejects mixed countries, reordered layers and invalid byte lengths', async () => {
  const prefecture = layer('JPN', 1, 'Tokyo');
  const city = layer('JPN', 2, 'Chiyoda');
  await expect(bundle(prefecture, layer('CHN', 2, 'Beijingshi'))).rejects.toThrow(/shapeGroup/);
  await expect(bundle(city, prefecture)).rejects.toThrow(/shapeType/);
  await expect(loadPlaceLayers(path, [city.length, prefecture.length - 1])).rejects.toThrow(
    /sizes/,
  );
});
