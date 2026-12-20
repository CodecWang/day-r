import type { MapPackages } from '@day-r/dto';

import { chinaTiles } from './china-tiles.ts';

const osm = '© OpenStreetMap contributors · Protomaps';
const snapshot = '1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc';

function boundaries(
  code: 'CHN' | 'JPN',
  name: string,
  sizes: number[],
  sha256: string,
  attribution: string,
) {
  const layers = sizes.map((bytes, index) => ({
    url: `https://www.geoboundaries.org/data/snapshots/${snapshot}/gbOpen/${code}/ADM${index + 1}/geoBoundaries-${code}-ADM${index + 1}_simplified.geojson`,
    bytes,
  }));
  return {
    id: `gb-${code.toLowerCase()}`,
    name,
    kind: 'boundaries' as const,
    version: 'gbOpen · 1c423398',
    attribution: `geoBoundaries · ${attribution}`,
    url: layers[0].url,
    layers,
    bytes: sizes.reduce((total, size) => total + size, 0),
    sha256,
  };
}
const japanCities = [
  [
    'tokyo',
    '东京 Tokyo',
    27576152,
    '80c4440ab5ba42282267b53cb519c68a092a85fd41741c7cf3d93f7baf5e5645',
  ],
  [
    'kyoto',
    '京都 Kyoto',
    11721214,
    '5f41fe4f9641379361a3cb48398b35ff2cc7018c58cd4616dc847e1b6933faa4',
  ],
] as const;

export const builtInCatalog: MapPackages['catalog'] = [
  boundaries(
    'CHN',
    '中国 · China ADM1–3',
    [262885, 7017708, 34505932],
    '0421970cb4a926cf20bd525088ff0ea10862df3484936b5ca25d4030de1dff3c',
    'Wikimedia Commons (PD) · NASG / Revolutionary GIS (PDDL 1.0) · Lee Beryman / © OpenStreetMap contributors (ODbL 1.0)',
  ),
  boundaries(
    'JPN',
    '日本 · Japan ADM1–2',
    [2236176, 6423456],
    '819371173dfd928dbb6d3f9d899c546e1ce5255a72f6315ccdc177a0654b49c3',
    '© OpenStreetMap contributors / Wambacher (ODbL 1.0, CC BY-SA 2.0)',
  ),
  {
    id: 'world-relief',
    name: '全球地形 · World relief (z0–6)',
    kind: 'tiles',
    version: '1.5.0',
    attribution: 'Natural Earth · map-jr',
    url: 'https://github.com/map-jr/natural-earth-tiles/releases/download/v1.5.0/ne2sr.pmtiles',
    bytes: 19207614,
    sha256: 'ac2dab0114d465bb7d468e0cbf5b26e2cdec5617d69d9d901ad5057c70516e94',
  },
  {
    id: 'japan',
    name: '日本全境 · Japan (z0–14)',
    kind: 'tiles',
    version: '2026-05-26',
    attribution: osm,
    url: 'https://github.com/JetPackRide/japan-alerts-basemap/releases/download/basemap-2026-05-26/japan-basemap.pmtiles',
    bytes: 1727133432,
    sha256: '52da7525338a42609b9ee1665184d7f7397fe4615ff954192ec86739ad894c15',
  },
  ...japanCities.map(([city, name, bytes, sha256]) => ({
    id: `jp-${city}`,
    name: `日本 · ${name} (z0–14)`,
    kind: 'tiles' as const,
    version: '1.0.0',
    attribution: `${osm} · ESA WorldCover (CC BY 4.0) · Natural Earth`,
    url: `https://github.com/CevatAYDN/waylura-maps/releases/download/v1.0.0/${city}-z14.pmtiles`,
    bytes,
    sha256,
  })),
  ...chinaTiles.map(([code, name, pinyin, bytes, sha256]) => ({
    id: `cn-${code}`,
    name: `${name} · ${pinyin.replace(/shi$/, '')} (z0–15)`,
    kind: 'tiles' as const,
    version: '2026-10-29',
    attribution: osm,
    url: `https://github.com/DeveloperYe/china-offline-basemaps/releases/download/city-${code}-20261029/${code}.pmtiles`,
    bytes,
    sha256,
  })),
];
