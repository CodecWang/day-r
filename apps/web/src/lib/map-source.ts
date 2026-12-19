export type TileProvider = { url: string; attribution: string };
export type MapSource = 'overview' | 'offline' | TileProvider;

export const streets: TileProvider = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '© OpenStreetMap contributors',
};
export const terrain: TileProvider = {
  url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
  attribution: '© OpenStreetMap contributors, SRTM · © OpenTopoMap (CC BY-SA 3.0)',
};

export function validTileProvider(value: unknown): value is TileProvider {
  if (
    !value ||
    typeof value !== 'object' ||
    !('url' in value) ||
    typeof value.url !== 'string' ||
    !('attribution' in value) ||
    typeof value.attribution !== 'string' ||
    !value.attribution.trim()
  )
    return false;
  const url = URL.parse(value.url);
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    !value.url.startsWith(`${url.origin}/`) ||
    /[\s\\]/.test(value.url)
  )
    return false;
  const template = value.url.slice(url.origin.length);
  return (
    ['{z}', '{x}', '{y}'].every((token) => template.includes(token)) &&
    !/[{}]/.test(template.replaceAll(/\{[xyz]\}/g, ''))
  );
}

export function restoreMapSource(value: unknown): MapSource {
  if (value === 'overview') return value;
  return validTileProvider(value) ? value : 'offline';
}
