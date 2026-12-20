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

export function tileUrlError(value: string) {
  const url = URL.parse(value);
  if (!url) return 'invalidUrl';
  if (url.protocol !== 'https:') return 'httpsRequired';
  if (
    url.username ||
    url.password ||
    url.hash ||
    !value.startsWith(`${url.origin}/`) ||
    /[\s\\]/.test(value)
  )
    return 'invalidUrl';
  const template = value.slice(url.origin.length);
  if (!['{z}', '{x}', '{y}'].every((token) => template.includes(token))) return 'missingTokens';
  return /[{}]/.test(template.replaceAll(/\{[xyz]\}/g, '')) ? 'invalidUrl' : null;
}

export function validTileProvider(value: unknown): value is TileProvider {
  return (
    value !== null &&
    typeof value === 'object' &&
    'url' in value &&
    typeof value.url === 'string' &&
    'attribution' in value &&
    typeof value.attribution === 'string' &&
    !!value.attribution.trim() &&
    !tileUrlError(value.url)
  );
}

export function restoreMapSource(value: unknown): MapSource {
  if (value === 'overview') return value;
  return validTileProvider(value) ? value : 'offline';
}
