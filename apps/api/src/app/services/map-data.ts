import { openAsBlob } from 'node:fs';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';

import { Compression, PMTiles, SharedPromiseCache, TileType, type DecompressFunc } from 'pmtiles';
import { z } from 'zod';

import type { LocalMapSource, PlaceDto } from '@day-r/dto';

import { BadRequestError, NotFoundError } from '../http-errors.ts';
import { createMapPackages } from './map-packages.ts';
import { loadPlaceLayers, loadPlaces } from './places.ts';

type Boundaries = Awaited<ReturnType<typeof loadPlaces>>;
const unpack = promisify(gunzip);
const maxBlock = 32 * 1024 * 1024;
const decompress: DecompressFunc = async (data, compression) => {
  if (compression === Compression.None) return data;
  if (compression !== Compression.Gzip) throw new Error('Unsupported PMTiles compression');
  const bytes = await unpack(new Uint8Array(data), { maxOutputLength: maxBlock });
  return Uint8Array.from(bytes).buffer;
};
const mimeTypes = new Map([
  [TileType.Png, 'image/png'],
  [TileType.Jpeg, 'image/jpeg'],
  [TileType.Webp, 'image/webp'],
  [TileType.Avif, 'image/avif'],
  [TileType.Mvt, 'application/vnd.mapbox-vector-tile'],
]);

async function openTiles(path: string) {
  const file = await openAsBlob(path);
  const magic = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (Buffer.from(magic).toString('ascii', 0, 7) !== 'PMTiles' || magic[7] !== 3)
    throw new Error('Expected PMTiles v3');
  const archive = new PMTiles(
    {
      getKey: () => path,
      async getBytes(offset, length) {
        if (
          offset < 0 ||
          length <= 0 ||
          length > maxBlock ||
          (offset + length > file.size && !(offset === 0 && length === 16384))
        ) {
          throw new Error('Invalid PMTiles range');
        }
        return { data: await file.slice(offset, offset + length).arrayBuffer() };
      },
    },
    new SharedPromiseCache(64, false, decompress),
    decompress,
  );
  const header = await archive.getHeader();
  const mime = mimeTypes.get(header.tileType);
  if (
    !mime ||
    !header.numAddressedTiles ||
    !header.tileDataLength ||
    header.tileDataOffset + header.tileDataLength > file.size ||
    header.minZoom > header.maxZoom ||
    header.maxZoom > 26 ||
    header.minLon < -180 ||
    header.maxLon > 180 ||
    header.minLon >= header.maxLon ||
    header.minLat < -90 ||
    header.maxLat > 90 ||
    header.minLat >= header.maxLat ||
    ![Compression.None, Compression.Gzip].includes(header.tileCompression)
  ) {
    throw new Error('Invalid or unsupported PMTiles header');
  }
  let vectorLayers: string[] | undefined;
  if (header.tileType === TileType.Mvt) {
    const metadata = z
      .object({ vector_layers: z.array(z.object({ id: z.string() })) })
      .parse(await archive.getMetadata());
    vectorLayers = metadata.vector_layers
      .map(({ id }) => id)
      .filter((id) =>
        [
          'water',
          'landuse',
          'park',
          'building',
          'buildings',
          'transportation',
          'roads',
          'waterway',
          'boundaries',
          'boundary',
        ].includes(id),
      );
    if (!vectorLayers.length) throw new Error('Unsupported vector tile schema');
  }
  return { archive, header, mime, vectorLayers };
}

export async function createMapData(root: string) {
  const packages = await createMapPackages(root, async (path, kind, sizes) => {
    try {
      if (kind === 'tiles') await openTiles(path);
      else if (sizes) await loadPlaceLayers(path, sizes);
      else await loadPlaces(path);
    } catch (cause) {
      throw new BadRequestError(
        `Invalid ${kind === 'tiles' ? 'PMTiles v3' : 'administrative GeoJSON'} file`,
        { cause },
      );
    }
  });

  let cachedTiles: { path: string; data: ReturnType<typeof openTiles> } | undefined;
  function activeTiles() {
    const item = packages.installed().find((entry) => entry.kind === 'tiles' && entry.active);
    if (!item) {
      cachedTiles = undefined;
      return;
    }
    const path = packages.path(item.id);
    if (cachedTiles?.path !== path) cachedTiles = { path, data: openTiles(path) };
    return { item, data: cachedTiles.data };
  }

  const indexes = new Map<string, ReturnType<typeof loadPlaces>>();
  let placesKey: string | undefined;
  let current: Promise<Boundaries | undefined> | undefined;
  function places() {
    const layers = packages
      .installed()
      .filter((item) => item.kind === 'boundaries' && item.active)
      .map(({ id, layerSizes }) => ({ path: packages.path(id), layerSizes }));
    const paths = layers.map(({ path }) => path);
    const key = JSON.stringify(paths);
    if (key !== placesKey) {
      placesKey = key;
      for (const path of indexes.keys()) if (!paths.includes(path)) indexes.delete(path);
      current = Promise.all(
        layers.map(({ path, layerSizes }) => {
          const index =
            indexes.get(path) ??
            (layerSizes ? loadPlaceLayers(path, layerSizes) : loadPlaces(path));
          indexes.set(path, index);
          return index;
        }),
      ).then((loaded) => {
        if (!loaded.length) return undefined;
        return {
          labels: new Set(loaded.flatMap((index) => [...index.labels])),
          lookup(lat: number, lng: number) {
            let fallback: PlaceDto | undefined;
            for (const index of loaded) {
              const match = index.lookup(lat, lng);
              if (match?.district) return match;
              fallback ??= match;
            }
            return fallback;
          },
          search(term: string, exact = false) {
            const tests = loaded.map((index) => index.search(term, exact)).filter((test) => !!test);
            return tests.length
              ? (place: PlaceDto) => tests.some((test) => test(place))
              : undefined;
          },
        };
      });
    }
    return current;
  }
  return {
    packages,
    places,
    async source(): Promise<LocalMapSource> {
      const selected = activeTiles();
      if (!selected) return null;
      const { id, name, sha256, attribution } = selected.item;
      const { header, vectorLayers } = await selected.data;
      return {
        id,
        name,
        sha256,
        attribution,
        vectorLayers,
        minzoom: header.minZoom,
        maxzoom: header.maxZoom,
        bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
      };
    },
    async tile(hash: string, z: number, x: number, y: number) {
      const selected = activeTiles();
      if (!selected || selected.item.sha256 !== hash) throw new NotFoundError('Map package');
      const { archive, mime } = await selected.data;
      const tile = await archive.getZxy(z, x, y);
      return tile ? { data: Buffer.from(tile.data), mime } : undefined;
    },
  };
}

export type MapData = Awaited<ReturnType<typeof createMapData>>;
