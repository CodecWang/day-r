import { createHash } from 'node:crypto';
import {
  chmod,
  mkdtemp,
  mkdir,
  open,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Fastify, { type FastifyInstance } from 'fastify';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPhotoDao, Prisma, withMember, type DaoClient, type Library } from '@day-r/db';
import {
  albumDtoSchema,
  albumListDtoSchema,
  albumPhotoPickerDtoSchema,
  batchResultSchema,
  errorResponseSchema,
  photoDetailDtoSchema,
  photoListDtoSchema,
} from '@day-r/dto';
import { PRIVATE_MARKER, PRIVATE_MARKER_CONTENT } from '@day-r/queue';

import { app } from './app.ts';
import type { ApiDaos, Database } from './database.ts';
import { ServiceUnavailableError } from './http-errors.ts';
import { createDownloads, streamArchive } from './services/downloads.ts';
import type { IngestionOptions } from './services/ingestion.ts';

const album = {
  albumId: 'album001',
  title: 'Travel',
  coverId: null,
  pinned: false,
  featured: false,
  startDate: null,
  endDate: null,
};
const photo = {
  Favorites: [] as { userId: number }[],
  photoId: 'photo001',
  ratio: 1.5,
  blurHash: 'blurhash',
  timelineAt: new Date('2025-12-31T16:30:00Z'),
  timelineLocal: new Date('2026-01-01T01:30:00Z'),
  createdAt: new Date('2026-02-01T00:00:00Z'),
  Thumbnail: [
    {
      type: 'sm',
      size: 100,
      width: 200,
      height: 100,
      format: 'avif',
      filePath: '/private/thumbnails/image.avif',
    },
  ],
};

function createTestDatabase() {
  const daos: ApiDaos = {
    album: {
      count: vi.fn<ApiDaos['album']['count']>().mockResolvedValue(1),
      findByAlbumId: vi.fn<ApiDaos['album']['findByAlbumId']>().mockResolvedValue(album),
      captureRange: vi.fn<ApiDaos['album']['captureRange']>(),
      list: vi.fn<ApiDaos['album']['list']>().mockResolvedValue([
        {
          ...album,
          createdDay: photo.timelineLocal,
          createdAt: photo.timelineAt,
          _count: { AlbumPhoto: 2 },
          Photo: null,
        },
      ]),
      listByDate: vi.fn<ApiDaos['album']['listByDate']>().mockResolvedValue([
        {
          ...album,
          createdDay: photo.timelineLocal,
          createdAt: photo.timelineAt,
          _count: { AlbumPhoto: 2 },
          Photo: null,
        },
      ]),
      create: vi.fn<ApiDaos['album']['create']>().mockResolvedValue(album),
      update: vi.fn<ApiDaos['album']['update']>().mockResolvedValue(album),
      setCover: vi.fn<ApiDaos['album']['setCover']>().mockResolvedValue(album),
      deleteByAlbumIds: vi
        .fn<ApiDaos['album']['deleteByAlbumIds']>()
        .mockResolvedValue({ count: 1 }),
      clearCoversByPhotoIds: vi
        .fn<ApiDaos['album']['clearCoversByPhotoIds']>()
        .mockResolvedValue({ count: 1 }),
      setCoverIfEmpty: vi.fn<ApiDaos['album']['setCoverIfEmpty']>().mockResolvedValue({ count: 1 }),
      addPhotos: vi.fn<ApiDaos['album']['addPhotos']>().mockResolvedValue({ count: 1 }),
      removePhotos: vi.fn<ApiDaos['album']['removePhotos']>().mockResolvedValue({ count: 1 }),
      findPhotoIds: vi
        .fn<ApiDaos['album']['findPhotoIds']>()
        .mockResolvedValue([{ photoId: photo.photoId }]),
    },
    photo: {
      mapPhotos: vi.fn<ApiDaos['photo']['mapPhotos']>(),
      locationCandidates: vi.fn<ApiDaos['photo']['locationCandidates']>(),
      findOriginals: vi.fn<ApiDaos['photo']['findOriginals']>(),
      lockByPhotoIds: vi
        .fn<ApiDaos['photo']['lockByPhotoIds']>()
        .mockImplementation(async (ids) => ids.map((photoId) => ({ photoId }))),
      updateAttributes: vi.fn<ApiDaos['photo']['updateAttributes']>().mockResolvedValue(),
      setFavorite: vi.fn<ApiDaos['photo']['setFavorite']>().mockResolvedValue(),
      addTags: vi.fn<ApiDaos['photo']['addTags']>().mockResolvedValue(),
      removeTags: vi.fn<ApiDaos['photo']['removeTags']>().mockResolvedValue({ count: 1 }),
      listCameraOptions: vi.fn<ApiDaos['photo']['listCameraOptions']>().mockResolvedValue({
        iso: [100, 160, 800],
        exposureTime: [0.001, 0.008, 1],
        fNumber: [1.78, 2.8, 8],
        cameras: [
          { make: 'Canon', models: ['EOS'] },
          { make: 'Nikon', models: ['Z 6'] },
        ],
      }),
      count: vi.fn<ApiDaos['photo']['count']>().mockResolvedValue(2),
      libraryStats: vi.fn<ApiDaos['photo']['libraryStats']>(),
      activity: vi.fn<ApiDaos['photo']['activity']>().mockResolvedValue([]),
      listMonths: vi.fn<ApiDaos['photo']['listMonths']>().mockResolvedValue([]),
      findByHash: vi.fn<ApiDaos['photo']['findByHash']>(),
      findByPhotoId: vi.fn<ApiDaos['photo']['findByPhotoId']>().mockResolvedValue({
        ...photo,
        assetId: null,
        trashedAt: null,
        trashedById: null,
        libraryId: 1,
        previewVersion: 0,
        previewRequestedAt: null,
        favorite: false,
        rating: null,
        PhotoTag: [],
        id: 1,
        hash: '0123456789abcdef0123456789abcdef',
        fileSize: 4250000n,
        width: 6000,
        height: 3000,
        modifiedTime: photo.timelineAt,
        createdAt: photo.timelineAt,
        updatedAt: photo.timelineAt,
        Exif: null,
        Thumbnail: [
          {
            id: 1,
            photoId: photo.photoId,
            filePath: '/private/thumbnails/image.avif',
            type: 'sm',
            size: 100,
            width: 200,
            height: 100,
            format: 'avif',
            createdAt: photo.timelineAt,
            updatedAt: photo.timelineAt,
          },
        ],
        PhotoFile: [
          {
            id: 1,
            photoId: photo.photoId,
            filePath: '/private/photos/image.jpg',
            sourceId: 1,
            relativePath: 'image.jpg',
            indexedSize: null,
            indexedMtimeNs: null,
            missingSince: null,
            fileName: 'image.jpg',
            createdAt: photo.timelineAt,
            updatedAt: photo.timelineAt,
          },
        ],
      }),
      list: vi.fn<ApiDaos['photo']['list']>().mockResolvedValue([photo]),
      listByAlbumId: vi.fn<ApiDaos['photo']['listByAlbumId']>().mockResolvedValue([photo]),
      create: vi.fn<ApiDaos['photo']['create']>(),
      update: vi.fn<ApiDaos['photo']['update']>(),
      deleteByPhotoIds: vi
        .fn<ApiDaos['photo']['deleteByPhotoIds']>()
        .mockResolvedValue({ count: 1 }),
    },
    tag: {
      lockByTagIds: vi
        .fn<ApiDaos['tag']['lockByTagIds']>()
        .mockImplementation(async (ids) => ids.map((tagId) => ({ tagId }))),
      count: vi.fn<ApiDaos['tag']['count']>().mockResolvedValue(1),
      list: vi
        .fn<ApiDaos['tag']['list']>()
        .mockResolvedValue([{ tagId: 'tag00001', name: 'Travel', _count: { PhotoTag: 2 } }]),
      create: vi
        .fn<ApiDaos['tag']['create']>()
        .mockResolvedValue({ tagId: 'tag00001', name: 'Travel' }),
      update: vi
        .fn<ApiDaos['tag']['update']>()
        .mockResolvedValue({ tagId: 'tag00001', name: 'Travel' }),
      delete: vi
        .fn<ApiDaos['tag']['delete']>()
        .mockResolvedValue({ tagId: 'tag00001', name: 'Travel' }),
    },
  };
  const database: Database = {
    semantic: {
      recordCount: vi.fn<Database['semantic']['recordCount']>().mockResolvedValue(0),
      status: vi.fn<Database['semantic']['status']>(),
      configure: vi.fn<Database['semantic']['configure']>(),
      rank: vi.fn<Database['semantic']['rank']>(),
    },
    membership: async () => ({ userId: 1, libraryId: 1, role: 'OWNER', systemAdmin: true }),
    deletion: {
      purgePreview: vi.fn<Database['deletion']['purgePreview']>(),
      purge: vi.fn<Database['deletion']['purge']>(),
      trashCount: vi.fn<Database['deletion']['trashCount']>(),
      storageSummary: vi.fn<Database['deletion']['storageSummary']>(),
      duplicates: vi.fn<Database['deletion']['duplicates']>(),
      trash: vi.fn<Database['deletion']['trash']>().mockResolvedValue({ count: 1 }),
      list: vi.fn<Database['deletion']['list']>().mockResolvedValue({ items: [] }),
      preview: vi.fn<Database['deletion']['preview']>(),
      moveCopies: vi.fn<Database['deletion']['moveCopies']>(),
      progress: vi.fn<Database['deletion']['progress']>(),
      history: vi.fn<Database['deletion']['history']>(),
      restore: vi.fn<Database['deletion']['restore']>(),
      retry: vi.fn<Database['deletion']['retry']>(),
    },
    people: {
      searchNames: vi.fn<Database['people']['searchNames']>().mockResolvedValue([]),
      settings: vi.fn<Database['people']['settings']>(),
      clearPreview: vi.fn<Database['people']['clearPreview']>(),
      configure: vi.fn<Database['people']['configure']>(),
      list: vi
        .fn<Database['people']['list']>()
        .mockResolvedValue({ people: [], skip: 0, take: 3, total: 0 }),
      faces: vi.fn<Database['people']['faces']>(),
      forPhoto: vi.fn<Database['people']['forPhoto']>().mockResolvedValue([]),
      change: vi.fn<Database['people']['change']>(),
    },
    daos,
    library: {
      withAssetLock: async (_id, work) => work(),
      exclusive: async (work) => work(),
      sources: vi.fn<Library['sources']>().mockResolvedValue([]),
      assertSources: vi.fn<Library['assertSources']>().mockResolvedValue([]),
      configureSources: vi.fn<Library['configureSources']>().mockImplementation(async (sources) => {
        vi.mocked(database.library.sources).mockResolvedValue(
          sources.map((source, index) => ({
            ...source,
            id: index + 1,
            revision: 1,
            lastScannedAt: null,
            lastScannedRevision: null,
          })),
        );
      }),
      reconcile: vi.fn<Library['reconcile']>().mockResolvedValue(),
      pending: vi.fn<Library['pending']>().mockResolvedValue([]),
      referenced: vi.fn<Library['referenced']>().mockResolvedValue(false),
      completeDeletion: vi.fn<Library['completeDeletion']>().mockResolvedValue(),
      scheduleUploadDeletion: vi.fn<Library['scheduleUploadDeletion']>().mockResolvedValue(),
      rememberPreviews: vi.fn<Library['rememberPreviews']>().mockResolvedValue(),
      rememberThumbnails: vi.fn<Library['rememberThumbnails']>().mockResolvedValue(),
    },
    async transaction(work) {
      return work(daos);
    },
  };
  return database;
}

describe('API', () => {
  let server: FastifyInstance;
  let database: Database;
  let storageDirectory: string;
  let displayRoots: Record<string, string>;
  const photoPath = (...segments: string[]) => join(storageDirectory, ...segments);
  const newSource = (path: string) => ({ path, enabled: true, exclusions: [] });
  const source = (path: string, id = 1) => ({
    ...newSource(path),
    id,
    revision: 1,
    lastScannedAt: null,
    lastScannedRevision: null,
  });

  beforeEach(async () => {
    database = createTestDatabase();
    storageDirectory = await realpath(await mkdtemp(join(tmpdir(), 'day-r-storage-api-')));
    displayRoots = {};
    server = Fastify();
    await server.register(app, {
      database,
      storage: {
        appDataRoot: join(storageDirectory, '.day-r'),
        storageDirs: [storageDirectory],
        displayRoots,
      },
    });
  });

  it('only shows the face reset preview to library owners', async () => {
    const path = '/api/v1/people/settings/clear-preview';
    vi.spyOn(database, 'membership').mockResolvedValueOnce({
      userId: 1,
      libraryId: 1,
      role: 'EDITOR',
      systemAdmin: false,
    });
    expect((await server.inject(path)).statusCode).toBe(403);
    expect(database.people.clearPreview).not.toHaveBeenCalled();
    const counts = { faces: 5, people: 2 };
    vi.mocked(database.people.clearPreview).mockResolvedValue(counts);
    expect((await server.inject(path)).json()).toEqual(counts);
  });

  it('only returns aggregate preview storage to administrator owners', async () => {
    const path = '/api/v1/storage/summary';
    const membership = vi.spyOn(database, 'membership');
    for (const member of [
      { role: 'OWNER', systemAdmin: false },
      { role: 'EDITOR', systemAdmin: true },
    ] as const) {
      membership.mockResolvedValueOnce({ userId: 1, libraryId: 1, ...member });
      expect((await server.inject(path)).statusCode).toBe(403);
    }
    expect(database.deletion.storageSummary).not.toHaveBeenCalled();
    const summary = {
      files: 1,
      bytes: 100,
      duplicateFiles: 0,
      duplicateBytes: 0,
      movableBytes: 0,
      previews: {
        libraryLogicalBytes: 10,
        installationLogicalBytes: 40,
        installationIndexedBytes: 30,
        installationSavedBytes: 10,
      },
    };
    vi.mocked(database.deletion.storageSummary).mockResolvedValue(summary);
    expect((await server.inject(path)).json()).toEqual(summary);
  });

  it('counts actual shared model bytes without counting missing files or staging downloads', async () => {
    const directory = photoPath('.day-r', 'models');
    await mkdir(join(directory, 'chinese-clip-rn50'), { recursive: true });
    await writeFile(join(directory, 'face_detection_yunet_2023mar.onnx'), Buffer.alloc(23));
    await writeFile(join(directory, 'face_recognition_sface_2021dec_int8.onnx'), Buffer.alloc(72));
    await writeFile(join(directory, 'chinese-clip-rn50', 'image.onnx'), Buffer.alloc(41));
    await writeFile(join(directory, 'chinese-clip-rn50', 'vocab.txt'), Buffer.alloc(17));
    await writeFile(join(directory, 'chinese-clip-rn50', 'text.onnx.part'), Buffer.alloc(100));
    const response = await server.inject('/api/v1/storage/resources');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      models: { detector: 23, standard: 0, light: 72, semantic: 58 },
      maps: { tiles: 0, boundaries: 0, freeBytes: expect.any(Number) },
    });
  });

  it('rejects missing or corrupt offline models before changing recognition settings', async () => {
    const enable = () =>
      server.inject({
        method: 'POST',
        url: '/api/v1/people/settings',
        payload: { action: 'enable', model: 'light', download: false },
      });
    expect((await enable()).statusCode).toBe(400);
    const directory = photoPath('.day-r', 'models');
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'face_detection_yunet_2023mar.onnx'), Buffer.alloc(232589));
    expect((await enable()).json().error.code).toBe('INVALID_FACE_MODEL');
    expect(database.people.configure).not.toHaveBeenCalled();
  });

  it('requires membership before reading map points', async () => {
    vi.spyOn(database, 'membership').mockResolvedValueOnce(null).mockResolvedValueOnce('forbidden');
    expect((await server.inject('/api/v1/map/points')).statusCode).toBe(401);
    expect((await server.inject('/api/v1/map/points')).statusCode).toBe(403);
    expect(database.daos.photo.mapPhotos).not.toHaveBeenCalled();
  });

  it('only allows administrator owners to manage server map data', async () => {
    vi.spyOn(database, 'membership').mockResolvedValue({
      userId: 1,
      libraryId: 1,
      role: 'OWNER',
      systemAdmin: false,
    });
    expect((await server.inject('/api/v1/map/packages')).statusCode).toBe(403);
    expect(
      (
        await server.inject({
          method: 'POST',
          url: '/api/v1/map/packages',
          payload: { action: 'cancel' },
        })
      ).statusCode,
    ).toBe(403);
    const source = await server.inject('/api/v1/map/source');
    expect(source.json()).toBeNull();
    expect(source.headers['cache-control']).toBe('private, no-store');
  });

  function importPackage(id: string, kind: 'tiles' | 'boundaries', payload: Buffer) {
    const query = new URLSearchParams({
      id,
      name: id,
      kind,
      version: '1',
      attribution: 'Test',
      bytes: String(payload.length),
    });
    return server.inject({
      method: 'POST',
      url: `/api/v1/map/import?${query}`,
      headers: { 'content-type': 'application/octet-stream' },
      payload,
    });
  }

  it('serves an imported PMTiles archive only while selected and rejects invalid replacements', async () => {
    // PMTiles v3, one z0 tile in an uncompressed root directory.
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const header = Buffer.alloc(127);
    header.write('PMTiles');
    header[7] = 3;
    for (const [offset, value] of [
      [8, 127],
      [16, 5],
      [24, 132],
      [32, 2],
      [40, 134],
      [56, 134],
      [64, png.length],
      [72, 1],
      [80, 1],
      [88, 1],
    ])
      header.writeUInt32LE(value, offset);
    header.set([1, 1, 1, 2], 96);
    header.writeInt32LE(-1800000000, 102);
    header.writeInt32LE(-850000000, 106);
    header.writeInt32LE(1800000000, 110);
    header.writeInt32LE(850000000, 114);
    const archive = Buffer.concat([
      header,
      Buffer.from([1, 0, 1, png.length, 1]),
      Buffer.from('{}'),
      png,
    ]);
    const imported = await importPackage('local', 'tiles', archive);
    expect(imported.statusCode).toBe(200);
    const sha256 = createHash('sha256').update(archive).digest('hex');
    expect(imported.json().installed).toMatchObject([{ id: 'local', sha256, active: true }]);
    expect((await server.inject('/api/v1/storage/resources')).json().maps).toMatchObject({
      tiles: archive.length,
      boundaries: 0,
    });
    expect((await server.inject('/api/v1/map/source')).json()).toMatchObject({
      sha256,
      minzoom: 0,
      maxzoom: 0,
    });
    const url = `/api/v1/map/tiles/${sha256}/0/0/0`;
    const tile = await server.inject(url);
    expect(tile.headers['content-type']).toBe('image/png');
    expect(tile.rawPayload).toEqual(png);
    expect(tile.headers['cache-control']).toBe('private, no-cache');
    const etag = tile.headers.etag;
    expect(etag).toBeTruthy();
    const headers = { 'if-none-match': `"old", W/${etag}` };
    const cached = await server.inject({ url, headers });
    expect(cached.statusCode).toBe(304);
    expect(cached.body).toBe('');
    expect(cached.headers.etag).toBe(etag);
    expect(cached.headers['cache-control']).toBe('private, no-cache');
    const stale = await server.inject({ url, headers: { 'if-none-match': '"old"' } });
    expect(stale.statusCode).toBe(200);
    expect(stale.rawPayload).toEqual(png);
    vi.spyOn(database, 'membership').mockResolvedValueOnce(null);
    const denied = await server.inject({ url, headers });
    expect(denied.statusCode).toBe(401);
    expect(denied.headers['cache-control']).toBe('private, no-store');
    expect((await importPackage('invalid', 'tiles', Buffer.from('not PMTiles'))).statusCode).toBe(
      400,
    );
    expect((await server.inject(url)).statusCode).toBe(200);
    await server.inject({
      method: 'POST',
      url: '/api/v1/map/packages',
      payload: { action: 'select', id: null },
    });
    const inactive = await server.inject({ url, headers });
    expect(inactive.statusCode).toBe(404);
    expect(inactive.headers['cache-control']).toBe('private, no-store');
    expect(inactive.headers.etag).toBeUndefined();
  });

  it('activates and removes installed boundaries without stale geocoding or restarting', async () => {
    const place = { province: '浙江省', city: '杭州市' };
    const data = Buffer.from(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: place,
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [120, 30],
                  [121, 30],
                  [121, 31],
                  [120, 31],
                  [120, 30],
                ],
              ],
            },
          },
        ],
      }),
    );
    vi.mocked(database.daos.photo.mapPhotos).mockResolvedValue({
      total: 1,
      photos: [
        {
          photoId: 'photo001',
          Exif: { gpsLatitude: 30.2, gpsLongitude: 120.1 },
          Ratings: [],
        },
      ],
    });
    const lookup = async () => (await server.inject('/api/v1/map/points')).json().points[0].place;
    expect(await lookup()).toBeUndefined();
    expect((await importPackage('region', 'boundaries', data)).statusCode).toBe(200);
    expect(await lookup()).toEqual(place);
    const removed = await server.inject({
      method: 'POST',
      url: '/api/v1/map/packages',
      payload: { action: 'remove', id: 'region' },
    });
    expect(removed.json().installed).toEqual([]);
    expect(await lookup()).toBeUndefined();
  });

  it('applies gallery conditions and album scope to map counts and locations', async () => {
    vi.mocked(database.daos.photo.mapPhotos).mockResolvedValue({ total: 0, photos: [] });
    const url =
      '/api/v1/map/points?albumId=album001&timelineFrom=2026-01-01&tagIds=tag00001&personIds=person01&rating=5';
    expect((await server.inject(`${url}&timelineTo=2025-01-01`)).statusCode).toBe(400);
    expect(database.daos.photo.mapPhotos).not.toHaveBeenCalled();
    expect((await server.inject(url)).statusCode).toBe(200);
    expect(database.daos.photo.mapPhotos).toHaveBeenCalledWith({
      AND: expect.arrayContaining([
        expect.objectContaining({ Face: expect.anything() }),
        expect.objectContaining({ OR: [expect.objectContaining({ Ratings: expect.anything() })] }),
        { PhotoTag: { some: { tagId: { in: ['tag00001'] } } } },
        { AlbumPhoto: { some: { albumId: 'album001' } } },
        { timelineLocal: { gte: new Date('2026-01-01T00:00:00Z') } },
      ]),
    });
  });

  it('resolves local boundaries and searches the same district in lists and timelines', async () => {
    const place = { province: '浙江省', city: '杭州市', district: '西湖区' };
    const data = Buffer.from(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: place,
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [120, 30],
                  [121, 30],
                  [121, 31],
                  [120, 31],
                  [120, 30],
                ],
              ],
            },
          },
        ],
      }),
    );
    expect((await importPackage('region', 'boundaries', data)).statusCode).toBe(200);
    const rows = [120.1, 119].map((gpsLongitude, i) => ({
      photoId: `photo00${i + 1}`,
      Exif: { gpsLatitude: 30.2, gpsLongitude },
      Ratings: [],
    }));
    vi.mocked(database.daos.photo.mapPhotos).mockResolvedValue({ total: 2, photos: rows });
    vi.mocked(database.daos.photo.locationCandidates).mockResolvedValue(rows);
    const response = await server.inject('/api/v1/map/points');
    expect(response.json()).toMatchObject({
      placesEnabled: true,
      points: [{ place }, { photoId: 'photo002' }],
    });
    expect(response.json().points[1]).not.toHaveProperty('place');
    vi.mocked(database.people.searchNames).mockResolvedValue([
      { name: '小陈', personId: 'person01' },
    ]);
    const parsed = await server.inject(
      `/api/v1/semantic/parse?q=${encodeURIComponent('2025年小陈杭州四星以上的狗狗照片')}`,
    );
    expect(parsed.json()).toEqual({
      place: '杭州',
      q: '狗狗',
      timelineFrom: '2025-01-01',
      timelineTo: '2025-12-31',
      personIds: ['person01'],
      rating: ['4'],
      ratingComparison: 'gte',
    });
    expect(database.semantic.rank).not.toHaveBeenCalled();
    const query = `?q=${encodeURIComponent('西湖')}`;
    expect((await server.inject(`/api/v1/photos${query}`)).statusCode).toBe(200);
    expect((await server.inject(`/api/v1/photos/timeline${query}`)).statusCode).toBe(200);
    const where = { OR: expect.arrayContaining([{ photoId: { in: ['photo001'] } }]) };
    expect(database.daos.photo.list).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(database.daos.photo.count).toHaveBeenCalledWith(where);
    expect(vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1]?.values).toContainEqual([
      'photo001',
    ]);
    const region = `region=${encodeURIComponent('西湖区')}&timelineFrom=2025-01-01`;
    expect((await server.inject(`/api/v1/photos?${region}`)).statusCode).toBe(200);
    expect((await server.inject(`/api/v1/photos/timeline?${region}`)).statusCode).toBe(200);
    const byRegion = {
      photoId: { in: ['photo001'] },
      AND: { timelineLocal: { gte: new Date('2025-01-01') } },
    };
    expect(database.daos.photo.count).toHaveBeenLastCalledWith(byRegion);
    expect(vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1]?.values).toEqual([
      ['photo001'],
      new Date('2025-01-01'),
    ]);
    expect((await server.inject(`/api/v1/map/points?${region}`)).json()).toMatchObject({
      total: 1,
      points: [{ photoId: 'photo001' }],
    });
    await server.inject('/api/v1/photos?region=unknown');
    expect(database.daos.photo.count).toHaveBeenLastCalledWith(
      expect.objectContaining({ photoId: { in: [] } }),
    );
    const city = `mode=semantic&place=${encodeURIComponent('杭州')}&timelineFrom=2025-01-01`;
    expect((await server.inject(`/api/v1/photos?${city}`)).statusCode).toBe(200);
    const byCity = {
      photoId: { in: ['photo001'] },
      AND: { timelineLocal: { gte: new Date('2025-01-01') } },
    };
    expect(database.daos.photo.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: byCity }),
    );
    expect(database.daos.photo.count).toHaveBeenLastCalledWith(byCity);
    expect(database.semantic.rank).not.toHaveBeenCalled();
    vi.mocked(database.semantic.rank).mockResolvedValue({ matches: [], broader: [] });
    expect((await server.inject(`/api/v1/photos?${city}&q=dog`)).statusCode).toBe(200);
    expect(database.semantic.rank).toHaveBeenCalledWith(
      'dog',
      expect.objectContaining({ values: [new Date('2025-01-01')] }),
      ['photo001'],
      undefined,
    );
  });

  it('returns ordered map points with personal ratings and counts all visible photos', async () => {
    vi.spyOn(database, 'membership').mockResolvedValue({
      userId: 7,
      libraryId: 3,
      role: 'VIEWER',
      systemAdmin: false,
    });
    const row = (photoId: string, gpsLatitude: number | null, gpsLongitude: number | null) => ({
      photoId,
      Exif: { gpsLatitude, gpsLongitude },
      Ratings: [],
    });
    const count = vi.fn<(args: Prisma.PhotoCountArgs) => Promise<number>>().mockResolvedValue(10);
    type MapPhotos = Awaited<ReturnType<ApiDaos['photo']['mapPhotos']>>;
    const findMany = vi
      .fn<(args: Prisma.PhotoFindManyArgs) => Promise<MapPhotos['photos']>>()
      .mockResolvedValue([
        { ...row('photo003', 0, -180), Ratings: [{ rating: 4 }] },
        row('photo004', 0, 0),
        row('photo005', -91, 10),
        row('photo006', 10, 181),
        row('photo007', NaN, 10),
        row('photo008', 10, Infinity),
        row('photo009', null, 10),
        row('photo001', 90, 0),
      ]);
    database.daos.photo = createPhotoDao({
      contentSource: { findMany: async () => [{ ...source('/library'), Exclusions: [] }] },
      photo: { count, findMany },
    } as unknown as DaoClient);

    const response = await server.inject('/api/v1/map/points');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      total: 10,
      points: [
        { photoId: 'photo003', lat: 0, lng: -180, rating: 4 },
        { photoId: 'photo001', lat: 90, lng: 0, rating: null },
      ],
    });
    const visible = count.mock.calls[0][0].where;
    expect(visible).toMatchObject({
      libraryId: 3,
      trashedAt: null,
      PhotoFile: { some: { OR: [{ sourceId: 1 }] } },
    });
    expect(visible).not.toHaveProperty('Exif');
    expect(findMany.mock.calls[0][0]).toMatchObject({
      where: visible,
      orderBy: [{ timelineAt: 'desc' }, { photoId: 'asc' }],
      select: { Ratings: { where: { userId: 7 } } },
    });
  });

  describe('original downloads', () => {
    const url = '/api/v1/photos/photo001/download';
    const timestamp = '20261218-175022';
    async function original(relativePath: string, bytes: Buffer) {
      const filePath = photoPath(relativePath);
      await writeFile(filePath, bytes);
      const { mtimeNs, size } = await stat(filePath, { bigint: true });
      return {
        hash: createHash('md5').update(bytes).digest('hex'),
        PhotoFile: [
          {
            filePath,
            relativePath,
            indexedSize: size,
            indexedMtimeNs: mtimeNs,
            Source: { path: storageDirectory },
          },
        ],
      };
    }

    it('checks managed ownership on every download and never accepts a normal parent source', async () => {
      const managedPath = photoPath('.dayr-private', 'family-1234abcd');
      await mkdir(managedPath, { recursive: true });
      await writeFile(photoPath('.dayr-private', PRIVATE_MARKER), PRIVATE_MARKER_CONTENT);
      const member = { userId: 1, libraryId: 1, role: 'OWNER' as const, systemAdmin: true };
      const membership = vi
        .spyOn(database, 'membership')
        .mockResolvedValue({ ...member, managedPath });
      const bytes = Buffer.from('photo');
      const record = await original('.dayr-private/family-1234abcd/original.jpg', bytes);
      vi.mocked(database.daos.photo.findOriginals).mockResolvedValue(record);
      expect((await server.inject(url)).statusCode).toBe(404);
      record.PhotoFile[0].Source.path = managedPath;
      record.PhotoFile[0].relativePath = 'original.jpg';
      expect((await server.inject(url)).rawPayload).toEqual(bytes);
      membership.mockResolvedValue({ ...member, libraryId: 2 });
      expect((await server.inject(url)).statusCode).toBe(404);
    });

    it('keeps the original filename and bytes and resumes a single range', async () => {
      const bytes = Buffer.from([0xff, 0xd8, 0, 1, 2, 0xff, 0xd9]);
      vi.mocked(database.daos.photo.findOriginals).mockResolvedValue(
        await original('照片.JPG', bytes),
      );
      const head = await server.inject({ method: 'HEAD', url });
      expect(head.statusCode).toBe(200);
      expect(head.headers['content-length']).toBe('7');
      expect(head.rawPayload.length).toBe(0);
      const result = await server.inject(url);
      expect(result.headers['content-disposition']).toContain(encodeURIComponent('照片.JPG'));
      expect(result.rawPayload).toEqual(bytes);
      const part = await server.inject({ url, headers: { range: 'bytes=-3' } });
      expect(part.statusCode).toBe(206);
      expect(part.headers['content-range']).toBe('bytes 4-6/7');
      expect(part.rawPayload).toEqual(bytes.subarray(4));
      expect((await server.inject({ url, headers: { range: 'bytes=7-' } })).statusCode).toBe(416);
    });

    it('streams flat, distinct ZIP entries for viewers and binds tickets to membership', async () => {
      const member = { userId: 1, libraryId: 1, role: 'VIEWER' as const, systemAdmin: false };
      const membership = vi.spyOn(database, 'membership').mockResolvedValue(member);
      await mkdir(photoPath('nested'));
      const bytes = Buffer.alloc(200000, 123);
      const a = await original('旅行.JPG', bytes);
      const b = await original('nested/旅行.jpg', Buffer.from('second'));
      vi.mocked(database.daos.photo.findOriginals).mockImplementation(async (id) =>
        id === 'photo001' ? a : b,
      );
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/downloads',
        payload: { photoIds: ['photo001', 'photo002'], timestamp, albumId: 'album001' },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        available: 2,
        unavailable: 0,
        filename: `DayR-Travel-${timestamp}.zip`,
      });
      const file = `/api/v1/downloads/${response.json().downloadId}/file`;
      membership.mockResolvedValueOnce({ ...member, userId: 2 });
      expect((await server.inject(file)).statusCode).toBe(404);
      membership.mockResolvedValueOnce({ ...member, libraryId: 2 });
      expect((await server.inject(file)).statusCode).toBe(404);
      const result = await server.inject(file);
      expect(result.statusCode).toBe(200);
      const entries = unzipSync(new Uint8Array(result.rawPayload));
      expect(Object.keys(entries)).toEqual(['旅行.JPG', '旅行 (2).jpg']);
      expect(Buffer.from(entries['旅行.JPG']).equals(bytes)).toBe(true);
      expect(Buffer.from(entries['旅行 (2).jpg']).toString()).toBe('second');
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 301000);
      try {
        expect((await server.inject(file)).statusCode).toBe(404);
      } finally {
        clock.mockRestore();
      }
    });

    it('stops opening originals when a ZIP reader cancels and rejects truncated files', async () => {
      const fixture = photoPath('first.jpg');
      const size = 256 * 1024;
      await writeFile(fixture, Buffer.alloc(size));
      const entry = { filename: 'first.jpg', hash: 'first', size, photoId: 'photo001' };
      const first = await open(fixture);
      const resolve = vi
        .fn<Parameters<typeof streamArchive>[0]>()
        .mockResolvedValue({ ...entry, handle: first });
      const stream = streamArchive(resolve, [entry, { ...entry, photoId: 'photo002' }]);
      for await (const chunk of stream) {
        expect(chunk.length).toBeGreaterThan(0);
        break;
      }
      await vi.waitFor(() => expect(first.fd).toBe(-1));
      expect(resolve).toHaveBeenCalledTimes(1);
      await writeFile(fixture, 'short');
      resolve.mockResolvedValue({ ...entry, handle: await open(fixture) });
      await expect(streamArchive(resolve, [entry]).toArray()).rejects.toThrow(
        'Incomplete original',
      );
    });

    it('accepts exactly 100 photos totaling 1 GiB but not one byte more', async () => {
      const downloads = createDownloads(database.daos);
      const photoIds = Array.from({ length: 100 }, (_, i) => String(i).padStart(8, '0'));
      const last = photoIds[99];
      const fixture = photoPath('image.jpg');
      await writeFile(fixture, 'a');
      const prepare = (extra: number) =>
        withMember({ userId: 1, libraryId: 1, role: 'VIEWER', systemAdmin: false }, () =>
          downloads.prepare({ photoIds, timestamp }, async (id) => ({
            handle: await open(fixture),
            filename: `${id}.jpg`,
            hash: id,
            size: id === last ? 1024 ** 3 - 99 + extra : 1,
          })),
        );
      expect(await prepare(0)).toMatchObject({
        available: 100,
        totalBytes: 1024 ** 3,
        filename: `DayR-Photos-${timestamp}.zip`,
      });
      expect(await prepare(1)).toBe('limit');
    });

    it('reports missing copies, rechecks visibility and rejects oversized batches before opening files', async () => {
      const find = vi.mocked(database.daos.photo.findOriginals);
      const prepare = (photoIds: string[]) =>
        server.inject({
          method: 'POST',
          url: '/api/v1/downloads',
          payload: { photoIds, timestamp },
        });
      expect(
        (await prepare(Array.from({ length: 101 }, (_, i) => String(i).padStart(8, '0'))))
          .statusCode,
      ).toBe(413);
      expect(find).not.toHaveBeenCalled();
      find
        .mockResolvedValueOnce(await original('one.png', Buffer.from('abc')))
        .mockResolvedValueOnce({ hash: 'missing', PhotoFile: [] })
        .mockResolvedValue(null);
      const result = await prepare(['photo001', 'photo002']);
      expect(result.json()).toMatchObject({ filename: 'one.png', available: 1, unavailable: 1 });
      expect(
        (await server.inject(`/api/v1/downloads/${result.json().downloadId}/file`)).statusCode,
      ).toBe(404);
    });
  });

  it('patches attributes atomically, deduplicates targets and preserves unrelated tags', async () => {
    const transaction = vi.spyOn(database, 'transaction');
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/photos/attributes',
      payload: {
        photoIds: ['photo002', 'photo001', 'photo001'],
        rating: 5,
        tags: { operation: 'add', tagIds: ['tag00001', 'tag00001'] },
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ count: 2 });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(database.daos.photo.lockByPhotoIds).toHaveBeenCalledWith(['photo001', 'photo002']);
    expect(database.daos.photo.updateAttributes).toHaveBeenCalledWith(['photo001', 'photo002'], 5);
    expect(database.daos.photo.addTags).toHaveBeenCalledWith(
      ['photo001', 'photo002'],
      ['tag00001'],
    );
    expect(database.daos.photo.removeTags).not.toHaveBeenCalled();
  });

  it('replaces all memberships in one transaction after validating references', async () => {
    const transaction = vi.spyOn(database, 'transaction');
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/photos/attributes',
      payload: {
        photoIds: ['photo001', 'photo002'],
        tags: { operation: 'replace', tagIds: ['tag00002'] },
      },
    });
    expect(response.statusCode).toBe(200);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(database.daos.photo.removeTags).toHaveBeenCalledWith(['photo001', 'photo002']);
    expect(database.daos.photo.addTags).toHaveBeenCalledWith(
      ['photo001', 'photo002'],
      ['tag00002'],
    );
    expect(vi.mocked(database.daos.tag.lockByTagIds).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(database.daos.photo.removeTags).mock.invocationCallOrder[0],
    );
    expect(vi.mocked(database.daos.photo.removeTags).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(database.daos.photo.addTags).mock.invocationCallOrder[0],
    );
  });

  it('does not erase existing tags when a replacement tag is missing', async () => {
    vi.mocked(database.daos.tag.lockByTagIds).mockResolvedValue([]);
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/photos/attributes',
      payload: { photoIds: ['photo001'], tags: { operation: 'replace', tagIds: ['tag00002'] } },
    });
    expect(response.statusCode).toBe(404);
    expect(database.daos.photo.removeTags).not.toHaveBeenCalled();
    expect(database.daos.photo.addTags).not.toHaveBeenCalled();
  });

  it('clears rating without clearing tags and returns the current single-photo attributes', async () => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/photos/photo001/attributes',
      payload: { rating: null },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      photoId: 'photo001',
      favorite: false,
      rating: null,
      tags: [],
    });
    expect(database.daos.photo.setFavorite).not.toHaveBeenCalled();
    expect(database.daos.photo.updateAttributes).toHaveBeenCalledWith(['photo001'], null);
    expect(database.daos.photo.removeTags).not.toHaveBeenCalled();
  });

  it.each([
    [{ operation: 'remove', tagIds: ['tag00001'] }, ['tag00001']],
    [{ operation: 'clear' }, undefined],
  ])('applies the explicit tag operation %j without changing rating', async (tags, ids) => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/photos/attributes',
      payload: { photoIds: ['photo001'], tags },
    });
    expect(response.statusCode).toBe(200);
    expect(database.daos.photo.updateAttributes).toHaveBeenCalledWith(['photo001'], undefined);
    expect(database.daos.photo.removeTags).toHaveBeenCalledWith(['photo001'], ids);
  });

  it.each(['photo', 'tag'])(
    'rejects a batch containing a missing %s before writing',
    async (missing) => {
      if (missing === 'photo') vi.mocked(database.daos.photo.lockByPhotoIds).mockResolvedValue([]);
      else vi.mocked(database.daos.tag.lockByTagIds).mockResolvedValue([]);
      const response = await server.inject({
        method: 'PATCH',
        url: '/api/v1/photos/attributes',
        payload: {
          photoIds: ['photo001'],
          rating: 4,
          tags: { operation: 'add', tagIds: ['tag00001'] },
        },
      });
      expect(response.statusCode).toBe(404);
      expect(database.daos.photo.updateAttributes).not.toHaveBeenCalled();
      expect(database.daos.photo.addTags).not.toHaveBeenCalled();
    },
  );

  it('lets viewers change favorites without editing rating or tags, only for visible photos', async () => {
    vi.spyOn(database, 'membership').mockResolvedValue({
      userId: 7,
      libraryId: 3,
      role: 'VIEWER',
      systemAdmin: false,
    });
    const stored = (await database.daos.photo.findByPhotoId('photo001'))!;
    vi.mocked(database.daos.photo.findByPhotoId).mockResolvedValueOnce({
      ...stored,
      favorite: true,
      rating: 2,
    });
    const patch = (favorite: boolean) =>
      server.inject({
        method: 'PATCH',
        url: '/api/v1/photos/photo001/attributes',
        payload: { favorite },
      });
    expect((await patch(true)).json()).toEqual({
      photoId: 'photo001',
      favorite: true,
      rating: 2,
      tags: [],
    });
    expect(database.daos.photo.setFavorite).toHaveBeenCalledWith(['photo001'], true);
    expect((await patch(false)).json().favorite).toBe(false);
    expect(database.daos.photo.setFavorite).toHaveBeenLastCalledWith(['photo001'], false);
    vi.mocked(database.daos.photo.lockByPhotoIds).mockResolvedValueOnce([]);
    expect((await patch(true)).statusCode).toBe(404);
    expect(database.daos.photo.setFavorite).toHaveBeenCalledTimes(2);
    expect(database.daos.photo.removeTags).not.toHaveBeenCalled();
  });

  it('scopes favorites to the member across list, count and timeline without exposing member IDs', async () => {
    vi.spyOn(database, 'membership').mockResolvedValue({
      userId: 7,
      libraryId: 3,
      role: 'VIEWER',
      systemAdmin: false,
    });
    vi.mocked(database.daos.photo.list).mockResolvedValue([
      { ...photo, Favorites: [{ userId: 7 }] },
    ]);
    const query = 'favorite=true&rating=3';
    const result = await server.inject(`/api/v1/photos?${query}`);
    const item = result.json().groups[0].photos[0];
    expect(item.favorite).toBe(true);
    expect(item).not.toHaveProperty('Favorites');
    const where = {
      AND: [
        { Favorites: { some: { userId: 7 } } },
        { OR: [{ Ratings: { some: { userId: 7, rating: 3 } } }] },
      ],
    };
    expect(database.daos.photo.list).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(database.daos.photo.count).toHaveBeenCalledWith(where);
    await server.inject(`/api/v1/photos/timeline?${query}`);
    const sql = vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1];
    expect(sql?.text).toContain('"PhotoFavorite"');
    expect(sql?.values).toEqual([7, 7, 3]);

    const excluded = 'favorite=false';
    await server.inject(`/api/v1/photos?${excluded}`);
    const notFavorites = { Favorites: { none: { userId: 7 } } };
    expect(database.daos.photo.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: notFavorites }),
    );
    expect(database.daos.photo.count).toHaveBeenLastCalledWith(notFavorites);
    await server.inject(`/api/v1/photos/timeline?${excluded}`);
    const negative = vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1];
    expect(negative?.text).toContain('NOT EXISTS (SELECT 1 FROM "PhotoFavorite"');
    expect(negative?.values).toEqual([7]);
  });

  it('shares rating and all-tag filters between list, count and timeline in an album', async () => {
    vi.spyOn(database, 'membership').mockResolvedValue({
      userId: 7,
      libraryId: 3,
      role: 'VIEWER',
      systemAdmin: false,
    });
    const query = 'rating=unrated&rating=5&tagIds=tag00001&tagIds=tag00002&tagMatch=all';
    expect((await server.inject(`/api/v1/albums/album001/photos?${query}`)).statusCode).toBe(200);
    expect(
      (await server.inject(`/api/v1/albums/album001/photos/timeline?${query}`)).statusCode,
    ).toBe(200);
    const filters = [
      {
        OR: [{ Ratings: { some: { userId: 7, rating: 5 } } }, { Ratings: { none: { userId: 7 } } }],
      },
      { PhotoTag: { some: { tagId: 'tag00001' } } },
      { PhotoTag: { some: { tagId: 'tag00002' } } },
    ];
    expect(database.daos.photo.listByAlbumId).toHaveBeenCalledWith(
      'album001',
      expect.objectContaining({ where: { AND: filters } }),
    );
    const scoped = { AND: [...filters, { AlbumPhoto: { some: { albumId: 'album001' } } }] };
    expect(database.daos.photo.count).toHaveBeenCalledWith(scoped);
    expect(vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1]?.values).toEqual(
      expect.arrayContaining([5, 'tag00001', 'tag00002', 'album001']),
    );
  });

  it('supports any-tag matching and genuinely untagged photos', async () => {
    await server.inject('/api/v1/photos?tagIds=tag00001&tagIds=tag00002');
    expect(database.daos.photo.count).toHaveBeenLastCalledWith({
      PhotoTag: { some: { tagId: { in: ['tag00001', 'tag00002'] } } },
    });
    await server.inject('/api/v1/photos?untagged=true');
    expect(database.daos.photo.count).toHaveBeenLastCalledWith({ PhotoTag: { none: {} } });
  });

  it('creates normalized tags, scopes counts to an album and deletes only the tag', async () => {
    const created = await server.inject({
      method: 'POST',
      url: '/api/v1/tags',
      payload: { name: '  TRAVEL  ' },
    });

    expect(created.statusCode).toBe(201);
    expect(database.daos.tag.create).toHaveBeenCalledWith(
      expect.stringMatching(/^[\w-]{8}$/),
      'TRAVEL',
      'travel',
    );
    const listed = await server.inject('/api/v1/tags?albumId=album001&search=Tra');
    expect(listed.json()).toMatchObject({ tags: [{ tagId: 'tag00001', photosCount: 2 }] });
    expect(database.daos.tag.list).toHaveBeenCalledWith(
      {
        normalizedName: { contains: 'tra' },
        PhotoTag: { some: { Photo: { AlbumPhoto: { some: { albumId: 'album001' } } } } },
      },
      0,
      50,
      'album001',
    );
    expect(
      (await server.inject({ method: 'DELETE', url: '/api/v1/tags/tag00001' })).statusCode,
    ).toBe(200);
    expect(database.daos.photo.deleteByPhotoIds).not.toHaveBeenCalled();
  });

  it('resolves exact tag names case-insensitively through the normalized-name index', async () => {
    const listed = await server.inject('/api/v1/tags?tagNames=TRAVEL&tagNames=Caf%C3%A9');
    expect(listed.statusCode).toBe(200);
    expect(database.daos.tag.list).toHaveBeenLastCalledWith(
      { normalizedName: { in: ['travel', 'café'] } },
      0,
      50,
      undefined,
    );
    expect(database.daos.tag.count).toHaveBeenLastCalledWith({
      normalizedName: { in: ['travel', 'café'] },
    });
  });

  it('excludes selected tags before recommendation pagination without losing album scope', async () => {
    const response = await server.inject(
      '/api/v1/tags?take=5&albumId=album001&excludeTagIds=tag00001&excludeTagIds=tag00002',
    );
    const where = {
      tagId: { notIn: ['tag00001', 'tag00002'] },
      PhotoTag: { some: { Photo: { AlbumPhoto: { some: { albumId: 'album001' } } } } },
    };
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ take: 5, skip: 0 });
    expect(database.daos.tag.list).toHaveBeenCalledExactlyOnceWith(where, 0, 5, 'album001');
    expect(database.daos.tag.count).toHaveBeenCalledExactlyOnceWith(where);
  });

  it('normalizes renamed tags and reports duplicate names without database details', async () => {
    vi.mocked(database.daos.tag.update).mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Internal database detail', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
    );
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/tags/tag00001',
      payload: { name: '  CAFE\u0301  ' },
    });

    expect(database.daos.tag.update).toHaveBeenCalledWith('tag00001', 'CAFÉ', 'café');
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: { code: 'TAG_NAME_CONFLICT', message: 'A tag with this name already exists' },
    });
    expect(response.body).not.toContain('Internal database detail');
  });

  it.each([
    ['P2025', 404, 'NOT_FOUND'],
    ['P2003', 409, 'CONFLICT'],
  ] as const)(
    'does not treat a tag rename %s failure as a duplicate name',
    async (code, status, errorCode) => {
      vi.mocked(database.daos.tag.update).mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Internal database detail', {
          code,
          clientVersion: '7.10.1',
        }),
      );
      const response = await server.inject({
        method: 'PATCH',
        url: '/api/v1/tags/tag00001',
        payload: { name: 'Travel' },
      });
      expect(response.statusCode).toBe(status);
      expect(response.json().error.code).toBe(errorCode);
    },
  );

  describe('ingestion API failures', () => {
    let server: FastifyInstance;
    let root: string;
    let database: Database;
    let options: IngestionOptions;
    const listeners = new Set<(connected: boolean) => void>();
    const task = {
      libraryId: 1,
      id: 1,
      taskId: 'task0001',
      type: 'scan',
      scanTrigger: null,
      autoScanKey: null,
      status: 'pending',
      total: 0,
      processed: 0,
      success: 0,
      failed: 0,
      skipped: 0,
      phase: null,
      errorCode: null,
      errorItem: null,
      updated: 0,
      removed: 0,
      duplicates: 0,
      unchanged: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    beforeEach(async () => {
      root = await mkdtemp(join(tmpdir(), 'day-r-upload-unit-'));
      database = createTestDatabase();
      options = {
        publish: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
        listen(listener) {
          listeners.add(listener);
          listener(true);
          return () => listeners.delete(listener);
        },
        queue: {
          add: vi
            .fn<IngestionOptions['queue']['add']>()
            .mockRejectedValue(new Error('Redis unavailable')),
          ready: vi.fn<IngestionOptions['queue']['ready']>().mockResolvedValue(undefined),
          close: vi.fn<IngestionOptions['queue']['close']>().mockResolvedValue(undefined),
        },
        daos: {
          queueTask: {
            list: vi.fn<IngestionOptions['daos']['queueTask']['list']>().mockResolvedValue([]),
            count: vi.fn<IngestionOptions['daos']['queueTask']['count']>().mockResolvedValue(0),
            findByTaskId: vi
              .fn<IngestionOptions['daos']['queueTask']['findByTaskId']>()
              .mockResolvedValue(task),
            create: vi
              .fn<IngestionOptions['daos']['queueTask']['create']>()
              .mockResolvedValue(task),
            update: vi
              .fn<IngestionOptions['daos']['queueTask']['update']>()
              .mockResolvedValue(task),
          },
          thumbnail: {
            findTrashPreview: vi
              .fn<IngestionOptions['daos']['thumbnail']['findTrashPreview']>()
              .mockResolvedValue(null),
            findByPhotoIdAndType: vi
              .fn<IngestionOptions['daos']['thumbnail']['findByPhotoIdAndType']>()
              .mockResolvedValue(null),
            listByPhotoId: vi.fn<IngestionOptions['daos']['thumbnail']['listByPhotoId']>(),
            create: vi.fn<IngestionOptions['daos']['thumbnail']['create']>(),
          },
        },
      };
      server = Fastify();
      await server.register(app, {
        database,
        ingestion: options,
        storage: {
          appDataRoot: root,
          storageDirs: [storageDirectory],
        },
      });
    });

    afterEach(async () => {
      await server.close();
      await rm(root, { recursive: true, force: true });
    });

    function multipart(
      files: number,
      albumIds?: string,
      targetDir: string | null = storageDirectory,
    ) {
      const parts = Array.from(
        { length: files },
        () =>
          '--test-boundary\r\nContent-Disposition: form-data; name="files"; filename="../../escape.png"\r\n' +
          'Content-Type: image/png\r\n\r\nimage bytes\r\n',
      );
      if (albumIds !== undefined)
        parts.push(
          '--test-boundary\r\nContent-Disposition: form-data; name="albumIds"\r\n\r\n' +
            albumIds +
            '\r\n',
        );
      if (targetDir !== null)
        parts.push(
          '--test-boundary\r\nContent-Disposition: form-data; name="targetDir"\r\n\r\n' +
            targetDir +
            '\r\n',
        );
      return parts.join('') + '--test-boundary--\r\n';
    }

    it('streams only invalidations, signals offline mode and unsubscribes on disconnect', async () => {
      const address = await server.listen({ host: '127.0.0.1', port: 0 });
      const response = await fetch(`${address}/api/v1/photos/tasks/events`);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      try {
        expect((await reader.read()).value).toBe('data: changed\n\n');
        for (const listener of listeners) listener(false);
        expect((await reader.read()).value).toBe('data: offline\n\n');
        for (const listener of listeners) listener(true);
        expect((await reader.read()).value).toBe('data: changed\n\n');
      } finally {
        await reader.cancel();
      }
      await vi.waitFor(() => expect(listeners.size).toBe(0));
    });

    it('lists persisted tasks by type with bounded pagination and stable ordering', async () => {
      vi.mocked(options.daos.queueTask.list).mockResolvedValue([task]);
      vi.mocked(options.daos.queueTask.count).mockResolvedValue(21);
      const response = await server.inject('/api/v1/photos/tasks?type=scan&skip=20&take=10');
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        total: 21,
        skip: 20,
        take: 10,
        tasks: [{ taskId: task.taskId, type: 'scan', createdAt: task.createdAt.toISOString() }],
      });
      expect(response.json().tasks[0]).not.toHaveProperty('id');
      expect(options.daos.queueTask.count).toHaveBeenCalledWith({ type: 'scan' });
      expect(options.daos.queueTask.list).toHaveBeenCalledWith({
        where: { type: 'scan' },
        skip: 20,
        take: 10,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      for (const query of ['take=101', 'skip=-1', 'type=unknown']) {
        expect((await server.inject(`/api/v1/photos/tasks?${query}`)).statusCode).toBe(400);
      }
    });

    it('keeps preview history readable when an animation exceeded the preview limit', async () => {
      const preview = { ...task, type: 'preview', status: 'completed' };
      vi.mocked(options.daos.queueTask.list).mockResolvedValue([
        {
          ...preview,
          taskId: 'warn0001',
          status: 'partial',
          errorCode: 'animationLimit',
          errorItem: 'photo001',
        },
        preview,
      ]);
      vi.mocked(options.daos.queueTask.count).mockResolvedValue(2);
      const response = await server.inject('/api/v1/photos/tasks?type=preview&skip=0&take=20');
      expect(response.statusCode).toBe(200);
      expect(response.json().tasks).toMatchObject([
        { status: 'partial', failed: 0, errorCode: 'animationLimit', errorItem: 'photo001' },
        { status: 'completed' },
      ]);
    });

    it('discovers active tasks and establishes a completion cursor without replaying history', async () => {
      const completed = { ...task, taskId: 'done0001', status: 'partial' };
      vi.mocked(options.daos.queueTask.list)
        .mockResolvedValueOnce([completed])
        .mockResolvedValueOnce([completed])
        .mockResolvedValueOnce([task]);
      const response = await server.inject('/api/v1/photos/tasks/activity');
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        tasks: [{ taskId: task.taskId, status: 'pending' }],
        finished: [{ taskId: 'done0001', status: 'partial' }],
        completionCursor: task.updatedAt.toISOString(),
      });
      expect(options.daos.queueTask.list).toHaveBeenNthCalledWith(3, {
        where: { status: { in: ['pending', 'running'] } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      expect((await server.inject('/api/v1/photos/tasks/activity')).json()).toEqual({
        tasks: [],
        finished: [],
        completionCursor: expect.stringMatching(/\.000Z$/),
      });
      vi.mocked(options.daos.queueTask.list).mockRejectedValueOnce(
        new Error('Database unavailable'),
      );
      expect((await server.inject('/api/v1/photos/tasks/activity')).statusCode).toBe(500);
    });

    it('includes simultaneous terminal results at the cursor boundary, including failed fast tasks', async () => {
      const since = task.updatedAt.toISOString();
      vi.mocked(options.daos.queueTask.list).mockResolvedValueOnce([
        { ...task, taskId: 'done0001', status: 'completed' },
        { ...task, taskId: 'done0002', status: 'failed' },
      ]);
      const response = await server.inject(
        `/api/v1/photos/tasks/activity?since=${encodeURIComponent(since)}`,
      );
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        finished: [{ taskId: 'done0001' }, { taskId: 'done0002', status: 'failed' }],
        completionCursor: since,
      });
      expect(options.daos.queueTask.list).toHaveBeenNthCalledWith(1, {
        where: {
          status: { in: ['completed', 'partial', 'failed', 'cancelled'] },
          updatedAt: { gte: task.updatedAt },
        },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      });
      expect((await server.inject('/api/v1/photos/tasks/activity?since=invalid')).statusCode).toBe(
        400,
      );
    });

    it('exposes discovery and scan counters without exposing internal task fields', async () => {
      const stats = { phase: 'discovering', unchanged: 15, updated: 2, duplicates: 3, removed: 1 };
      vi.mocked(options.daos.queueTask.findByTaskId).mockResolvedValueOnce({
        ...task,
        ...stats,
        scanTrigger: 'watch',
        autoScanKey: 'scan0001',
      });
      const response = await server.inject('/api/v1/photos/tasks/task0001');
      expect(response.json()).toMatchObject({ ...stats, scanTrigger: 'watch' });
      expect(response.json()).not.toHaveProperty('autoScanKey');
    });

    it.each(['metadata-refresh', 'preview'])(
      'scopes forced %s maintenance to enabled sources',
      async (type) => {
        vi.mocked(database.library.sources).mockResolvedValue([source(photoPath())]);
        vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
        const url = `/api/v1/photos/${type}`;
        expect(
          (await server.inject({ method: 'POST', url, payload: { force: 'yes' } })).statusCode,
        ).toBe(400);
        const response = await server.inject({ method: 'POST', url, payload: { force: true } });
        expect(response.statusCode).toBe(202);
        expect(options.queue.add).toHaveBeenCalledExactlyOnceWith({
          libraryId: 1,
          type,
          force: true,
          taskId: response.json().taskId,
          photoDirs: [photoPath()],
          sourceVersions: [{ id: 1, revision: 1 }],
        });
        expect(options.publish).toHaveBeenCalledTimes(1);
      },
    );

    it('loads task details by ID without requiring a type and reports missing records', async () => {
      const response = await server.inject('/api/v1/photos/tasks/task0001');
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ taskId: 'task0001', type: 'scan' });
      vi.mocked(options.daos.queueTask.findByTaskId).mockResolvedValueOnce(null);
      expect((await server.inject('/api/v1/photos/tasks/miss0001')).statusCode).toBe(404);
      expect((await server.inject('/api/v1/photos/tasks/invalid')).statusCode).toBe(400);
    });

    it('rejects missing scan configuration instead of returning empty success', async () => {
      const response = await server.inject({ method: 'POST', url: '/api/v1/photos/scan' });
      expect(response.statusCode).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
      expect(options.daos.queueTask.create).not.toHaveBeenCalled();
    });

    it('queues metadata updates and exposes their independent task history', async () => {
      vi.mocked(database.library.sources).mockResolvedValue([source(photoPath())]);
      vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/metadata-refresh',
      });
      expect(response.statusCode).toBe(202);
      expect(options.queue.add).toHaveBeenCalledWith({
        libraryId: 1,
        type: 'metadata-refresh',
        taskId: response.json().taskId,
        photoDirs: [photoPath()],
        sourceVersions: [{ id: 1, revision: 1 }],
      });
      expect(options.daos.queueTask.create).toHaveBeenCalledWith({
        taskId: response.json().taskId,
        type: 'metadata-refresh',
      });
      vi.mocked(options.daos.queueTask.list).mockResolvedValue([
        { ...task, type: 'metadata-refresh' },
      ]);
      const history = await server.inject('/api/v1/photos/tasks?type=metadata-refresh');
      expect(history.statusCode).toBe(200);
      expect(history.json().tasks[0].type).toBe('metadata-refresh');
      vi.mocked(options.queue.add).mockRejectedValueOnce(new Error('Redis unavailable'));
      expect(
        (await server.inject({ method: 'POST', url: '/api/v1/photos/metadata-refresh' }))
          .statusCode,
      ).toBe(503);
      expect(options.daos.queueTask.update).toHaveBeenLastCalledWith(expect.any(String), {
        status: 'failed',
        errorCode: 'queue',
      });
    });

    it('rejects metadata updates without sources and rejects custom job scope', async () => {
      expect(
        (await server.inject({ method: 'POST', url: '/api/v1/photos/metadata-refresh' }))
          .statusCode,
      ).toBe(400);
      expect(
        (
          await server.inject({
            method: 'POST',
            url: '/api/v1/photos/metadata-refresh',
            payload: { photoDirs: ['/elsewhere'] },
          })
        ).statusCode,
      ).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
    });

    it('persists enqueue failure and returns 503 when Redis is unavailable', async () => {
      vi.mocked(database.library.sources).mockResolvedValue([source(photoPath())]);
      const response = await server.inject({ method: 'POST', url: '/api/v1/photos/scan' });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ error: { code: 'QUEUE_UNAVAILABLE' } });
      expect(options.daos.queueTask.update).toHaveBeenCalledWith(
        expect.stringMatching(/^[A-Za-z0-9_-]{8}$/),
        { status: 'failed', errorCode: 'queue' },
      );
      expect(options.queue.add).toHaveBeenCalledWith(
        expect.objectContaining({ photoDirs: [photoPath()] }),
      );
    });

    it('revalidates stored scan directories before creating or enqueuing a task', async () => {
      vi.mocked(database.library.sources).mockResolvedValue([source(`${storageDirectory}-other`)]);
      const response = await server.inject({ method: 'POST', url: '/api/v1/photos/scan' });
      expect(response.statusCode).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
      expect(options.daos.queueTask.create).not.toHaveBeenCalled();
    });

    it('scans only a selected configured source even when another source is unavailable', async () => {
      vi.mocked(database.library.sources).mockResolvedValue([
        source(photoPath()),
        source(photoPath('missing'), 2),
      ]);
      vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/scan',
        payload: { photoDirs: [photoPath()], deep: true },
      });
      expect(response.statusCode).toBe(202);
      expect(options.daos.queueTask.create).toHaveBeenCalledWith({
        type: 'scan',
        taskId: response.json().taskId,
        scanTrigger: 'manual',
      });
      expect(options.queue.add).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'scan',
          deep: true,
          photoDirs: [photoPath()],
        }),
      );
    });

    it('skips disabled roots and snapshots only enabled revisions', async () => {
      await mkdir(join(storageDirectory, 'school'));
      vi.mocked(database.library.sources).mockResolvedValue([
        { ...source(photoPath('offline')), enabled: false },
        source(photoPath('school'), 2),
      ]);
      vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
      const response = await server.inject({ method: 'POST', url: '/api/v1/photos/scan' });
      expect(response.statusCode).toBe(202);
      expect(options.queue.add).toHaveBeenCalledWith(
        expect.objectContaining({
          photoDirs: [photoPath('school')],
          sourceVersions: [{ id: 2, revision: 1 }],
        }),
      );
    });

    it.each([
      { photoDirs: [] },
      { photoDirs: ['school-path'] },
      { photoDirs: ['/outside'] },
      { photoDirs: 'invalid' },
      { extra: true },
    ])('rejects invalid or unconfigured scan selections: %j', async (payload) => {
      await mkdir(join(storageDirectory, 'school'));
      vi.mocked(database.library.sources).mockResolvedValue([source(photoPath())]);
      const requestPayload =
        'photoDirs' in payload &&
        Array.isArray(payload.photoDirs) &&
        payload.photoDirs[0] === 'school-path'
          ? { photoDirs: [photoPath('school')] }
          : payload;
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/scan',
        payload: requestPayload,
      });
      expect(response.statusCode).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
      expect(options.daos.queueTask.create).not.toHaveBeenCalled();
    });

    it('removes staged files when multipart validation fails', async () => {
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/upload',
        headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
        payload: multipart(1, 'not JSON'),
      });
      expect(response.statusCode).toBe(400);
      expect(await readdir(join(root, 'uploads'))).toEqual([]);
      expect(options.queue.add).not.toHaveBeenCalled();
    });

    it('enforces the ten-file limit and cleans rejected uploads', async () => {
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/upload',
        headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
        payload: multipart(11),
      });
      expect(response.statusCode).toBe(413);
      expect(await readdir(join(root, 'uploads'))).toEqual([]);
      expect(options.queue.add).not.toHaveBeenCalled();
    });

    it('checks only the selected destination and flags later batch duplicates without staging', async () => {
      const targetDir = photoPath('school');
      await mkdir(targetDir);
      await writeFile(join(targetDir, '旅行.JPG'), 'existing');
      vi.mocked(database.library.sources).mockResolvedValue([source(targetDir)]);
      const check = (dir: string) =>
        server.inject({
          method: 'POST',
          url: '/api/v1/photos/upload/preflight',
          payload: { targetDir: dir, names: ['first.png', '旅行.JPG', 'first.png', 'other.jpg'] },
        });
      const result = await check(targetDir);
      expect(result.statusCode).toBe(200);
      expect(result.json()).toEqual({ conflicts: [1, 2] });
      expect((await check(storageDirectory)).statusCode).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
      expect(await readdir(join(root, 'uploads'))).toEqual([]);
    });

    it('rejects an upload anywhere below an ignored directory before queuing', async () => {
      await mkdir(photoPath('temp', 'nested'), { recursive: true });
      vi.mocked(database.library.sources).mockResolvedValue([
        { ...source(photoPath()), exclusions: ['temp'] },
      ]);
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/upload',
        headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
        payload: multipart(1, '[]', photoPath('temp', 'nested')),
      });
      expect(response.statusCode).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
      expect(await readdir(join(root, 'uploads'))).toEqual([]);
    });

    it('queues managed uploads only under their own source version, never the parent mount', async () => {
      const managedPath = photoPath('.dayr-private', 'family-1234abcd');
      await mkdir(managedPath, { recursive: true });
      await writeFile(photoPath('.dayr-private', PRIVATE_MARKER), PRIVATE_MARKER_CONTENT);
      vi.spyOn(database, 'membership').mockResolvedValue({
        userId: 1,
        libraryId: 1,
        role: 'OWNER',
        systemAdmin: true,
        managedPath,
      });
      vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
      const upload = () =>
        server.inject({
          method: 'POST',
          url: '/api/v1/photos/upload',
          headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
          payload: multipart(1, '[]', managedPath),
        });
      vi.mocked(database.library.sources).mockResolvedValue([source(photoPath())]);
      expect((await upload()).statusCode).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
      vi.mocked(database.library.sources).mockResolvedValue([
        source(photoPath()),
        source(managedPath, 2),
      ]);
      expect((await upload()).statusCode).toBe(202);
      expect(options.queue.add).toHaveBeenCalledWith(
        expect.objectContaining({
          targetDir: managedPath,
          sourceVersions: [{ id: 2, revision: 1 }],
        }),
      );
    });

    it('retains task-owned staging after an ambiguous enqueue failure without using client filenames', async () => {
      vi.mocked(database.library.sources).mockResolvedValue([source(photoPath())]);
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/upload',
        headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
        payload: multipart(1, '[]'),
      });
      expect(response.statusCode).toBe(503);
      const [directory] = await readdir(join(root, 'uploads'));
      expect(directory).toMatch(/^[A-Za-z0-9_-]{8}$/);
      const files = await readdir(join(root, 'uploads', directory));
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(/^[A-Za-z0-9_-]{8}$/);
      expect(options.daos.queueTask.update).toHaveBeenCalledWith(directory, {
        status: 'failed',
        errorCode: 'queue',
      });
    });

    it.each([1, 10])(
      'queues %i files with an explicit path inside a content source',
      async (files) => {
        await mkdir(join(storageDirectory, 'school'));
        vi.mocked(database.library.sources).mockResolvedValue([source(photoPath('school'))]);
        vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
        const response = await server.inject({
          method: 'POST',
          url: '/api/v1/photos/upload',
          headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
          payload: multipart(files, '[]', photoPath('school')).replaceAll(
            '../../escape.png',
            '旅行.JPG',
          ),
        });
        expect(response.statusCode).toBe(202);
        expect(options.queue.add).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'upload',
            targetDir: photoPath('school'),
            albumIds: [],
          }),
        );
        expect(vi.mocked(options.queue.add).mock.calls[0][0]).toHaveProperty('files.length', files);
        expect(vi.mocked(options.queue.add).mock.calls[0][0]).toHaveProperty(
          'files.0.name',
          '旅行.JPG',
        );
      },
    );

    it.each([null, 'relative', '/outside', 'root-path', 'school-other', 'school-missing'])(
      'rejects missing or unselected upload targets and removes staging: %s',
      async (targetDir) => {
        await mkdir(join(storageDirectory, 'school'));
        const selectedTarget =
          targetDir === 'root-path'
            ? photoPath()
            : targetDir === 'school-other'
              ? photoPath('school-other')
              : targetDir === 'school-missing'
                ? photoPath('school', 'missing')
                : targetDir;
        vi.mocked(database.library.sources).mockResolvedValue([source(photoPath('school'))]);
        const response = await server.inject({
          method: 'POST',
          url: '/api/v1/photos/upload',
          headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
          payload: multipart(1, '[]', selectedTarget),
        });
        expect([400, 404]).toContain(response.statusCode);
        expect(options.queue.add).not.toHaveBeenCalled();
        expect(options.daos.queueTask.create).not.toHaveBeenCalled();
        expect(await readdir(join(root, 'uploads'))).toEqual([]);
      },
    );

    it.skipIf(process.getuid?.() === 0)(
      'rejects a read-only upload directory before queueing',
      async () => {
        const target = join(storageDirectory, 'school');
        await mkdir(target);
        await chmod(target, 0o555);
        vi.mocked(database.library.sources).mockResolvedValue([source(photoPath('school'))]);
        try {
          const response = await server.inject({
            method: 'POST',
            url: '/api/v1/photos/upload',
            headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
            payload: multipart(1, '[]', photoPath('school')),
          });
          expect(response.statusCode).toBe(503);
          expect(response.json()).toMatchObject({ error: { code: 'STORAGE_UNAVAILABLE' } });
          expect(options.queue.add).not.toHaveBeenCalled();
          expect(await readdir(join(root, 'uploads'))).toEqual([]);
        } finally {
          await chmod(target, 0o755);
        }
      },
    );

    it('does not expose scan tasks through the upload status endpoint', async () => {
      const response = await server.inject('/api/v1/photos/upload/task0001');
      expect(response.statusCode).toBe(404);
    });

    it('only looks up trash previews on the dedicated route', async () => {
      const response = await server.inject('/api/v1/photos/photo001/thumbnails/trash');
      expect(response.statusCode).toBe(404);
      expect(options.daos.thumbnail.findTrashPreview).toHaveBeenCalledWith('photo001', 'md');
      await server.inject('/api/v1/photos/photo001/thumbnails/trash?type=lg');
      expect(options.daos.thumbnail.findTrashPreview).toHaveBeenLastCalledWith('photo001', 'lg');
      expect(options.daos.thumbnail.findByPhotoIdAndType).not.toHaveBeenCalled();
    });

    it('rejects thumbnail paths outside shared storage', async () => {
      await mkdir(join(root, 'thumbnails'));
      vi.mocked(options.daos.thumbnail.findByPhotoIdAndType).mockResolvedValue({
        id: 1,
        photoId: 'photo001',
        filePath: '../outside.avif',
        type: 'md',
        size: 1,
        width: 1,
        height: 1,
        format: 'avif',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const response = await server.inject('/api/v1/photos/photo001/thumbnails');
      expect(response.statusCode).toBe(500);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.body).not.toContain('outside.avif');
    });

    it.each(['gif', 'webp'])(
      'separates animated %s from static tiers and serves its media type',
      async (format) => {
        const animation = {
          ...photo.Thumbnail[0],
          id: 2,
          photoId: photo.photoId,
          type: 'an',
          format,
          filePath: `${'a'.repeat(32)}/an-0123456789abcdef.${format}`,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        vi.mocked(database.daos.photo.list).mockResolvedValue([
          { ...photo, Thumbnail: [...photo.Thumbnail, animation] },
        ]);
        const list = photoListDtoSchema.parse((await server.inject('/api/v1/photos')).json());
        const entry = list.groups[0].photos[0];
        expect(entry.thumbnails.map((tier) => tier.type)).toEqual(['sm']);
        expect(entry.animation).toMatchObject({
          type: 'an',
          format,
          version: expect.stringMatching(/^[a-f0-9]{16}$/),
        });
        expect(entry.animation).not.toHaveProperty('filePath');
        await mkdir(join(root, 'thumbnails', 'a'.repeat(32)), { recursive: true });
        await writeFile(join(root, 'thumbnails', animation.filePath), 'animation');
        vi.mocked(options.daos.thumbnail.findByPhotoIdAndType).mockResolvedValue(animation);
        vi.mocked(options.daos.thumbnail.findTrashPreview).mockResolvedValue(animation);
        for (const path of ['thumbnails', 'thumbnails/trash']) {
          const response = await server.inject(`/api/v1/photos/photo001/${path}?type=an`);
          expect(response.statusCode).toBe(200);
          expect(response.headers['content-type']).toBe(`image/${format}`);
          expect(response.body).toBe('animation');
        }
        expect((await server.inject('/api/v1/photos/photo001/thumbnails?type=sm')).statusCode).toBe(
          404,
        );
      },
    );

    it('omits unsupported previews and refuses to validate them even with a wildcard', async () => {
      const unsupported = {
        ...photo.Thumbnail[0],
        id: 1,
        photoId: photo.photoId,
        format: 'png',
        filePath: 'old.png',
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      vi.mocked(database.daos.photo.list).mockResolvedValue([
        { ...photo, Thumbnail: [unsupported] },
      ]);
      const listed = photoListDtoSchema.parse((await server.inject('/api/v1/photos')).json());
      expect(listed.groups[0].photos[0].thumbnails).toEqual([]);
      vi.mocked(options.daos.thumbnail.findByPhotoIdAndType).mockResolvedValue(unsupported);
      await mkdir(join(root, 'thumbnails'));
      await writeFile(join(root, 'thumbnails', unsupported.filePath), 'not an AVIF');
      const response = await server.inject({
        url: '/api/v1/photos/photo001/thumbnails?type=sm',
        headers: { 'if-none-match': '*' },
      });
      expect(response.statusCode).toBe(404);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(response.headers.etag).toBeUndefined();
    });

    it('never treats a replaceable AVIF path as immutable', async () => {
      const type = 'xl';
      const format = 'avif';
      await mkdir(join(root, 'thumbnails'));
      await writeFile(join(root, 'thumbnails', `preview.${format}`), 'encoded preview');
      vi.mocked(options.daos.thumbnail.findByPhotoIdAndType).mockResolvedValue({
        id: 1,
        photoId: 'photo001',
        type,
        format,
        size: 15,
        width: 180,
        height: 120,
        filePath: `preview.${format}`,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const response = await server.inject(
        `/api/v1/photos/photo001/thumbnails?type=${type}&v=0123456789abcdef`,
      );
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe(`image/${format}`);
      expect(response.body).toBe('encoded preview');
      expect(response.headers['cache-control']).toBe('private, no-cache');
      const etag = response.headers.etag;
      expect(etag).toMatch(/^W\//);
      const url = `/api/v1/photos/photo001/thumbnails?type=${type}`;
      const headers = { 'if-none-match': String(etag) };
      expect((await server.inject({ url, headers })).statusCode).toBe(304);
      const path = join(root, 'thumbnails', `preview.${format}`);
      await writeFile(path, 'replacement');
      const replaced = await server.inject({ url, headers });
      expect(replaced.statusCode).toBe(200);
      expect(replaced.headers.etag).not.toBe(etag);
      await rm(path);
      const missing = await server.inject({ url, headers: { 'if-none-match': '*' } });
      expect(missing.statusCode).toBe(404);
      expect(missing.headers['cache-control']).toBe('private, no-store');
    });
  });

  afterEach(async () => {
    await server.close();
    await rm(storageDirectory, { recursive: true, force: true });
  });

  it('does not let an administrator browse or allocate another library’s managed source', async () => {
    const path = photoPath('.dayr-private', 'family-1234abcd');
    await mkdir(path, { recursive: true });
    const browse = (directory: string) =>
      server.inject(`/api/v1/storage/directories?path=${encodeURIComponent(directory)}`);
    expect((await browse(storageDirectory)).json().directories).toEqual([]);
    expect((await browse(path)).statusCode).toBe(400);
    const result = await server.inject({
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sources: [newSource(path)], sourceVersions: [] },
    });
    expect(result.statusCode).toBe(400);
    expect(database.library.configureSources).not.toHaveBeenCalled();
  });

  it('retains the managed source alongside an external root without allowing replacement or pause', async () => {
    const managedPath = photoPath('.dayr-private', 'family-1234abcd');
    const managed = { ...newSource(managedPath), id: 1, revision: 1 };
    vi.spyOn(database, 'membership').mockResolvedValue({
      userId: 1,
      libraryId: 1,
      role: 'OWNER',
      systemAdmin: true,
      managedPath,
    });
    vi.mocked(database.library.sources).mockResolvedValue([source(managedPath)]);
    const url = '/api/v1/content-sources';
    expect((await server.inject(url)).json().sources[0]).toMatchObject({ managed: true });
    const save = (sources: unknown[]) =>
      server.inject({
        method: 'PUT',
        url,
        payload: { sources, sourceVersions: [{ id: 1, revision: 1 }] },
      });
    expect((await save([newSource(photoPath())])).statusCode).toBe(400);
    expect((await save([{ ...managed, enabled: false }])).statusCode).toBe(400);
    expect((await save([managed, newSource(photoPath())])).statusCode).toBe(200);
    expect(database.library.configureSources).toHaveBeenCalledTimes(1);
  });

  it('only exposes eligible upload destinations to non-admin editors', async () => {
    const member = { userId: 3, libraryId: 2, role: 'EDITOR' as const, systemAdmin: false };
    const membership = vi.spyOn(database, 'membership').mockResolvedValue(member);
    const path = photoPath('enabled');
    const ignored = photoPath('enabled', 'ignored');
    const disabled = photoPath('disabled');
    const unrelated = photoPath('other');
    await mkdir(ignored, { recursive: true });
    await mkdir(disabled);
    await mkdir(unrelated);
    vi.mocked(database.library.sources).mockResolvedValue([
      { ...source(path), exclusions: ['ignored'] },
      { ...source(disabled, 2), enabled: false },
      source(`${storageDirectory}-removed`, 3),
    ]);
    const browse = (path: string) =>
      server.inject(`/api/v1/storage/directories?path=${encodeURIComponent(path)}`);
    const create = (path: string) =>
      server.inject({
        method: 'POST',
        url: '/api/v1/storage/directories',
        payload: { path, name: 'trip' },
      });
    expect((await server.inject('/api/v1/storage/roots')).json()).toEqual({ roots: [{ path }] });
    expect((await server.inject('/api/v1/content-sources')).json().sources).toEqual([
      expect.objectContaining({ path, exclusions: [] }),
    ]);
    expect((await browse(path)).json()).toMatchObject({ parent: null, directories: [] });
    for (const invalid of [storageDirectory, ignored, disabled, unrelated]) {
      expect((await browse(invalid)).statusCode).toBe(400);
      expect((await create(invalid)).statusCode).toBe(400);
    }
    expect((await create(path)).statusCode).toBe(201);
    membership.mockResolvedValue({ ...member, role: 'VIEWER' });
    expect((await create(path)).statusCode).toBe(403);
  });

  it('browses configured directories and hides symlinks, files and application data', async () => {
    await mkdir(join(storageDirectory, 'school'));
    await mkdir(photoPath('.dayr-trash'));
    await mkdir(photoPath('school', '.DAYR-TRASH'));
    await mkdir(photoPath('school', '.DAYR-PRIVATE'));
    await mkdir(join(storageDirectory, '.day-r'));
    await writeFile(join(storageDirectory, 'image.jpg'), 'image');
    await symlink('/etc', join(storageDirectory, 'escape'));
    const roots = await server.inject('/api/v1/storage/roots');
    expect(roots.statusCode).toBe(200);
    expect(roots.json()).toEqual({ roots: [{ path: photoPath() }] });
    const rootPath = photoPath();
    const schoolPath = photoPath('school');
    const response = await server.inject(
      `/api/v1/storage/directories?path=${encodeURIComponent(rootPath)}`,
    );
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      path: rootPath,
      parent: null,
      writable: true,
      directories: [{ name: 'school', path: schoolPath }],
    });
    const child = await server.inject(
      `/api/v1/storage/directories?path=${encodeURIComponent(schoolPath)}`,
    );
    expect(child.json()).toEqual({
      path: schoolPath,
      parent: rootPath,
      writable: true,
      directories: [],
    });
    for (const [path, status] of [
      [`${storageDirectory}-other`, 400],
      [photoPath('..', 'etc'), 400],
      [photoPath('escape'), 400],
      [photoPath('.day-r'), 400],
      [photoPath('.dayr-trash'), 400],
      [photoPath('school', '.DAYR-TRASH'), 400],
      [photoPath('school', '.DAYR-PRIVATE'), 400],
      [photoPath('image.jpg'), 400],
      [photoPath('missing'), 404],
    ] as const) {
      const response = await server.inject(
        `/api/v1/storage/directories?path=${encodeURIComponent(path)}`,
      );
      expect(response.statusCode).toBe(status);
    }
  });

  it('creates a single new child only inside an allowed storage directory', async () => {
    const create = (name: string, path = photoPath()) =>
      server.inject({
        method: 'POST',
        url: '/api/v1/storage/directories',
        payload: { path, name },
      });
    for (const name of [
      '..',
      ' ',
      'a/b',
      'a\\b',
      '.day-r',
      '.dayr-trash',
      '.DAYR-PRIVATE',
      'a\0b',
      'x'.repeat(256),
    ]) {
      expect((await create(name)).statusCode).toBe(400);
    }
    await mkdir(photoPath('school'));
    await symlink(photoPath('school'), photoPath('alias'));
    expect((await create('trip', photoPath('alias'))).statusCode).toBe(400);
    expect((await create('trip', photoPath('..'))).statusCode).toBe(400);
    const response = await create(' 旅行 2026 ', photoPath('school'));
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ path: photoPath('school', '旅行 2026') });
    expect(await readdir(photoPath('school'))).toEqual(['旅行 2026']);
    expect((await create('旅行 2026', photoPath('school'))).statusCode).toBe(409);
  });

  it.skipIf(process.getuid?.() === 0)(
    'allows browsing but not creation in read-only directories',
    async () => {
      const path = photoPath('readonly');
      await mkdir(path);
      await chmod(path, 0o555);
      try {
        const browse = await server.inject(
          `/api/v1/storage/directories?path=${encodeURIComponent(path)}`,
        );
        expect(browse.json()).toMatchObject({ writable: false });
        const create = await server.inject({
          method: 'POST',
          url: '/api/v1/storage/directories',
          payload: { path, name: 'trip' },
        });
        expect(create.statusCode).toBe(503);
        expect(await readdir(path)).toEqual([]);
      } finally {
        await chmod(path, 0o755);
      }
    },
  );

  it('rejects a source pointing inside the reserved file recovery tree', async () => {
    const path = photoPath('photos', '.dayr-trash', '2026');
    await mkdir(path, { recursive: true });
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sourceVersions: [], sources: [newSource(path)] },
    });
    expect(response.statusCode).toBe(400);
    expect(database.library.configureSources).not.toHaveBeenCalled();
  });

  it.each([null, 'invalid', [123], ['/etc'], ['other-root'], ['relative'], ['missing-root']])(
    'rejects invalid sources before replacing the list: %j',
    async (photoDirs) => {
      const selected =
        photoDirs === 'other-root'
          ? [`${storageDirectory}-other`]
          : photoDirs === 'missing-root'
            ? [photoPath('missing')]
            : photoDirs;
      const response = await server.inject({
        method: 'PUT',
        url: '/api/v1/content-sources',
        payload: {
          sourceVersions: [],
          sources: Array.isArray(selected)
            ? selected.map((path) => newSource(String(path)))
            : selected,
        },
      });
      expect([400, 404]).toContain(response.statusCode);
      expect(database.library.configureSources).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['root', 'school'],
    ['school', 'root'],
    ['root-trailing', 'school-traversal'],
  ])('rejects overlapping content sources before replacing the list: %j', async (...entries) => {
    await mkdir(join(storageDirectory, 'school'));
    const photoDirs = entries.map((entry) => {
      if (entry === 'root') return photoPath();
      if (entry === 'school') return photoPath('school');
      if (entry === 'root-trailing') return `${photoPath()}/`;
      return photoPath('school', '..', 'school');
    });
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sourceVersions: [], sources: photoDirs.map(newSource) },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'INVALID_REQUEST' } });
    expect(database.library.configureSources).not.toHaveBeenCalled();
  });

  it.each([['.'], ['../sibling'], ['/absolute'], ['temp', 'temp'], ['temp/nested', 'temp']])(
    'rejects invalid or overlapping ignored paths: %j',
    async (...exclusions) => {
      await mkdir(photoPath('temp', 'nested'), { recursive: true });
      const response = await server.inject({
        method: 'PUT',
        url: '/api/v1/content-sources',
        payload: { sourceVersions: [], sources: [{ ...newSource(photoPath()), exclusions }] },
      });
      expect(response.statusCode).toBe(400);
      expect(database.library.configureSources).not.toHaveBeenCalled();
    },
  );

  it('rejects stale source lists instead of erasing concurrent edits', async () => {
    vi.mocked(database.library.sources).mockResolvedValue([source(photoPath())]);
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sources: [], sourceVersions: [] },
    });
    expect(response.statusCode).toBe(409);
    expect(database.library.configureSources).not.toHaveBeenCalled();
  });

  it('accepts sibling source directories without confusing shared name prefixes', async () => {
    await mkdir(join(storageDirectory, 'school'));
    await mkdir(join(storageDirectory, 'school-archive'));
    const photoDirs = [photoPath('school'), photoPath('school-archive')];
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sourceVersions: [], sources: photoDirs.map(newSource) },
    });
    expect(response.statusCode).toBe(200);
    expect(database.library.configureSources).toHaveBeenCalledWith(photoDirs.map(newSource));
  });

  it('allows clearing content sources without changing deployment roots', async () => {
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sourceVersions: [], sources: [] },
    });
    expect(response.statusCode).toBe(200);
    expect(database.library.configureSources).toHaveBeenCalledWith([]);
    expect((await server.inject('/api/v1/storage/roots')).json()).toEqual({
      roots: [{ path: storageDirectory }],
    });
  });

  it('reports source-save cleanup failures without pretending the index transaction rolled back', async () => {
    await mkdir(join(storageDirectory, '.day-r', 'thumbnails', 'blocked.avif'), {
      recursive: true,
    });
    vi.mocked(database.library.pending).mockResolvedValue([
      {
        id: 1,
        kind: 'thumbnail',
        filePath: 'blocked.avif',
        createdAt: new Date(),
      },
    ]);
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sourceVersions: [], sources: [] },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ sources: [], cleanupPending: 1 });
    expect(database.library.configureSources).toHaveBeenCalledOnce();
    expect(database.library.completeDeletion).not.toHaveBeenCalled();
  });

  it('groups imports in the requested zone for both the list and month rail', async () => {
    vi.mocked(database.daos.photo.list).mockResolvedValue([photo]);
    vi.mocked(database.daos.photo.listMonths).mockResolvedValue([{ month: '2026-01', count: 1 }]);
    const query = 'orderBy=createdAt&timeZone=America%2FLos_Angeles';
    const list = await server.inject(`/api/v1/photos?timeline=day&${query}`);
    expect(list.json().groups[0].title).toBe('2026-01-31');
    const rail = await server.inject(`/api/v1/photos/timeline?${query}`);
    expect(database.daos.photo.listMonths).toHaveBeenCalledWith(
      'createdAt',
      undefined,
      'America/Los_Angeles',
    );
    expect(rail.json()).toEqual([{ month: '2026-01', offset: 0 }]);
    expect((await server.inject('/api/v1/photos?timeZone=not-a-zone')).statusCode).toBe(400);
  });

  it('keeps relevance order after pagination and never uses a semantic term as a filename filter', async () => {
    const matches = ['photo003', 'photo002', photo.photoId];
    vi.mocked(database.semantic.rank).mockResolvedValue({
      matches,
      broader: [...matches, 'photo004'],
    });
    vi.mocked(database.daos.photo.list).mockResolvedValue([
      photo,
      { ...photo, photoId: 'photo002' },
    ]);
    const result = await server.inject(
      '/api/v1/photos?mode=semantic&q=dog&skip=1&take=2&timelineFrom=2025-01-01',
    );
    const page = photoListDtoSchema.parse(result.json());
    expect(page.total).toBe(3);
    expect(page.broaderTotal).toBe(4);
    expect(page.groups.map((group) => group.photos.map((p) => p.photoId))).toEqual([
      ['photo002', photo.photoId],
    ]);
    expect(database.semantic.rank).toHaveBeenCalledWith(
      'dog',
      expect.objectContaining({ values: [new Date('2025-01-01')] }),
      undefined,
      undefined,
    );
    await server.inject('/api/v1/photos?mode=semantic&q=dog&place=unknown');
    expect(database.semantic.rank).toHaveBeenLastCalledWith('dog', undefined, [], undefined);
    const expanded = await server.inject('/api/v1/photos?mode=semantic&q=dog&broader=true');
    expect(expanded.json().total).toBe(4);
    expect((await server.inject('/api/v1/photos?q=dog&broader=true')).statusCode).toBe(400);
    expect((await server.inject('/api/v1/photos?mode=semantic')).statusCode).toBe(400);
    expect((await server.inject('/api/v1/photos?place=unknown')).statusCode).toBe(400);
  });

  it('keeps keyword matches with an explicit warning only in hybrid mode when inference is down', async () => {
    vi.mocked(database.semantic.rank).mockRejectedValue(new ServiceUnavailableError('unavailable'));
    vi.mocked(database.daos.photo.count).mockResolvedValue(1);
    vi.mocked(database.daos.photo.list).mockResolvedValue([photo]);
    const response = await server.inject('/api/v1/photos?mode=hybrid&q=dog');
    expect(response.json()).toMatchObject({
      visualUnavailable: true,
      total: 1,
      groups: [{ title: 'metadata', photos: [{ photoId: photo.photoId }] }],
    });
    expect((await server.inject('/api/v1/photos?mode=semantic&q=dog')).statusCode).toBe(503);
  });

  it('uses exact place and date filters without text inference for metadata-only queries', async () => {
    const result = await server.inject(
      '/api/v1/photos?mode=semantic&place=unknown&timelineFrom=2025-01-01',
    );
    expect(result.statusCode).toBe(200);
    const where = { photoId: { in: [] }, AND: { timelineLocal: { gte: new Date('2025-01-01') } } };
    expect(database.daos.photo.list).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(database.daos.photo.count).toHaveBeenCalledWith(where);
    expect(database.semantic.rank).not.toHaveBeenCalled();
  });

  it('restricts shared semantic index changes to library owners', async () => {
    const state = { enabled: false, paused: false, total: 1, indexed: 0, failed: 0, error: null };
    vi.mocked(database.semantic.status).mockResolvedValue(state);
    vi.mocked(database.semantic.configure).mockResolvedValue(state);
    const update = () =>
      server.inject({ method: 'PATCH', url: '/api/v1/semantic', payload: { action: 'reset' } });
    const offline = await server.inject({
      method: 'PATCH',
      url: '/api/v1/semantic',
      payload: { action: 'enable' },
    });
    expect(offline.statusCode).toBe(400);
    expect(offline.json().error.code).toBe('INVALID_SEMANTIC_MODEL');
    expect(database.semantic.configure).not.toHaveBeenCalled();
    expect((await update()).json()).toEqual({ ...state, installed: false, records: 0 });
    vi.spyOn(database, 'membership').mockResolvedValue({
      userId: 1,
      libraryId: 1,
      role: 'EDITOR',
      systemAdmin: true,
    });
    expect((await server.inject('/api/v1/semantic')).json()).toEqual(state);
    expect((await update()).statusCode).toBe(403);
    expect(database.semantic.configure).toHaveBeenCalledTimes(1);
  });

  it('groups photos by camera date across the UTC year boundary and coerces pagination', async () => {
    vi.mocked(database.daos.photo.count).mockResolvedValue(35);
    vi.mocked(database.daos.photo.list).mockResolvedValue([
      photo,
      { ...photo, photoId: 'photo002', timelineLocal: new Date('2025-12-31T15:30:00Z') },
    ]);

    const response = await server.inject('/api/v1/photos?timeline=day&take=10&skip=2');

    expect(response.statusCode).toBe(200);
    const { groups, ...pagination } = photoListDtoSchema.parse(response.json());
    expect(pagination).toEqual({ total: 35, skip: 2, take: 10 });
    expect(groups.map(({ title }) => title)).toEqual(['2026-01-01', '2025-12-31']);
    expect(groups[0].photos[0].timelineAt).toBe('2025-12-31T16:30:00.000Z');
    expect(database.daos.photo.list).toHaveBeenCalledExactlyOnceWith({
      orderBy: [{ timelineLocal: 'desc' }, { photoId: 'desc' }],
      skip: 2,
      take: 10,
    });
  });

  it('does not recount on cursor pages or accept invalid and ranked boundaries', async () => {
    const url = '/api/v1/photos?take=1&cursor=';
    const start = await server.inject(`${url}start`);
    const cursor = encodeURIComponent(start.json().nextCursor);
    const next = await server.inject(`${url}${cursor}&skip=1`);
    expect(next.statusCode).toBe(200);
    expect(next.json()).not.toHaveProperty('total');
    expect(database.daos.photo.count).toHaveBeenCalledTimes(1);
    expect((await server.inject(`${url}after%7Cbad%7Cphoto001`)).statusCode).toBe(400);
    expect((await server.inject(`${url}${cursor}&mode=hybrid&q=dog`)).statusCode).toBe(400);
  });

  it('uses the requested local time zone for monthly additions', async () => {
    const stats = {
      photos: 4,
      addedThisMonth: 2,
      albums: 3,
      inAlbums: 2,
      favorites: 1,
      people: 2,
      namedPeople: 1,
      cameras: [{ make: 'Nikon', model: 'Z 6', count: 2 }],
    };
    vi.mocked(database.daos.photo.libraryStats).mockResolvedValue(stats);
    const url = '/api/v1/photos/library-stats?timeZone=';
    expect((await server.inject(`${url}invalid`)).statusCode).toBe(400);
    expect((await server.inject(`${url}Asia%2FShanghai`)).json()).toEqual(stats);
    expect(database.daos.photo.libraryStats).toHaveBeenCalledExactlyOnceWith('Asia/Shanghai');
  });

  it('validates the local end date for daily photo counts', async () => {
    const days = [{ day: '2024-02-29', count: 3 }];
    vi.mocked(database.daos.photo.activity).mockResolvedValue(days);
    const url = '/api/v1/photos/activity?end=';
    expect((await server.inject(`${url}2025-02-29`)).statusCode).toBe(400);
    expect((await server.inject(`${url}2024-02-29`)).json()).toEqual(days);
    expect(database.daos.photo.activity).toHaveBeenCalledExactlyOnceWith('2024-02-29');
  });

  it('indexes nonempty months in gallery order and returns offsets usable by the photo list', async () => {
    vi.mocked(database.daos.photo.listMonths).mockResolvedValue([
      { month: '2023-02', count: 1 },
      { month: '2026-01', count: 2 },
    ]);

    const response = await server.inject('/api/v1/photos/timeline');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      { month: '2026-01', offset: 0 },
      { month: '2023-02', offset: 2 },
    ]);
    expect(database.daos.photo.listMonths).toHaveBeenCalledExactlyOnceWith(
      'timelineAt',
      undefined,
      undefined,
    );
  });

  it('combines literal photo search with filters for page, count, and timeline', async () => {
    const query = new URLSearchParams({ q: ' IMG_100% ', rating: '5', tagIds: 'tag00001' });
    const where = {
      AND: [
        {
          OR: [
            {
              PhotoFile: {
                some: { OR: [], fileName: { contains: 'IMG\\_100\\%', mode: 'insensitive' } },
              },
            },
            {
              Face: {
                some: {
                  Person: {
                    hidden: false,
                    Index: { enabled: true },
                    normalizedName: { contains: 'img\\_100\\%' },
                  },
                },
              },
            },
            { PhotoTag: { some: { Tag: { normalizedName: { contains: 'img\\_100\\%' } } } } },
          ],
        },
        { OR: [{ Ratings: { some: { userId: 1, rating: 5 } } }] },
        { PhotoTag: { some: { tagId: { in: ['tag00001'] } } } },
      ],
    };
    expect((await server.inject(`/api/v1/photos?${query}`)).statusCode).toBe(200);
    expect((await server.inject(`/api/v1/photos/timeline?${query}`)).statusCode).toBe(200);
    expect(database.daos.photo.list).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(database.daos.photo.count).toHaveBeenCalledWith(where);
    expect(vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1]?.values).toEqual(
      expect.arrayContaining(['%IMG\\_100\\%%', 5, 'tag00001']),
    );
  });

  it('keeps tag details scoped when adding an independent tag filter', async () => {
    const query = '?scopeTagId=tag00001&tagIds=tag00002';
    const where = {
      AND: [
        { PhotoTag: { some: { tagId: 'tag00001' } } },
        { PhotoTag: { some: { tagId: { in: ['tag00002'] } } } },
      ],
    };
    expect((await server.inject(`/api/v1/photos${query}`)).statusCode).toBe(200);
    expect((await server.inject(`/api/v1/photos/timeline${query}`)).statusCode).toBe(200);
    expect(database.daos.photo.count).toHaveBeenCalledWith(where);
    expect(vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1]?.values).toEqual([
      'tag00001',
      'tag00002',
    ]);
  });

  it('matches any selected person or merged alias in both results and timeline', async () => {
    const query = '?personIds=person01&personIds=person02';
    const personId = { in: ['person01', 'person02'] };
    const where = {
      Face: {
        some: {
          Person: {
            hidden: false,
            Index: { enabled: true },
            OR: [{ personId }, { Aliases: { some: { personId } } }],
          },
        },
      },
    };
    expect((await server.inject(`/api/v1/photos${query}`)).statusCode).toBe(200);
    expect((await server.inject(`/api/v1/photos/timeline${query}`)).statusCode).toBe(200);
    expect(database.daos.photo.count).toHaveBeenCalledWith(where);
    expect(vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1]?.values).toEqual(
      expect.arrayContaining(['person01', 'person02']),
    );
  });

  it('returns tag and album shortcuts when no people match and rejects empty searches', async () => {
    const path = '/api/v1/photos/search-suggestions';
    const response = await server.inject(`${path}?q=tra`);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      tags: [{ tagId: 'tag00001', name: 'Travel' }],
      albums: [{ albumId: album.albumId, title: album.title }],
    });
    expect(database.daos.tag.list).toHaveBeenCalledWith(
      { normalizedName: { contains: 'tra' }, PhotoTag: { some: {} } },
      0,
      3,
    );
    expect(database.daos.album.list).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { title: { contains: 'tra', mode: 'insensitive' } },
        take: 3,
      }),
    );
    expect(database.daos.photo.list).not.toHaveBeenCalled();
    expect((await server.inject(`${path}?q=%20`)).statusCode).toBe(400);
  });

  it.each(['', '/albums/album001'])(
    'shares all photo filters across list, total and timeline in %s',
    async (scope) => {
      const filters = new URLSearchParams({
        timelineFrom: '2026-01-01',
        timelineTo: '2026-01-01',
        orientation: 'portrait',
        cameraMake: 'Canon',
        cameraModel: 'EOS',
        isoMin: '100',
        isoMax: '800',
        exposureTimeMin: '1/1000',
        exposureTimeMax: '1/125',
        fNumberMin: '2.8',
        fNumberMax: '8',
      });
      filters.append('orientation', 'landscape');
      filters.append('cameraMake', 'Nikon');
      filters.append('cameraModel', 'Z 6');
      const conditions = [
        {
          timelineLocal: {
            gte: new Date('2026-01-01T00:00:00Z'),
            lte: new Date('2026-01-01T23:59:59Z'),
          },
        },
        { OR: [{ ratio: { gt: 1 } }, { ratio: { lt: 1 } }] },
        { Exif: { is: { cameraMake: { in: ['Canon', 'Nikon'] } } } },
        { Exif: { is: { cameraModel: { in: ['EOS', 'Z 6'] } } } },
        { Exif: { is: { iso: { gte: 100, lte: 800 } } } },
        { Exif: { is: { exposureTime: { gte: 0.001, lte: 0.008 } } } },
        { Exif: { is: { fNumber: { gte: 2.8, lte: 8 } } } },
      ];
      vi.mocked(database.daos.photo.count).mockResolvedValue(27);
      const response = await server.inject(`/api/v1${scope}/photos?${filters}&skip=10`);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ total: 27, skip: 10 });
      const options = {
        where: { AND: conditions },
        skip: 10,
        take: 50,
        orderBy: [{ timelineLocal: 'desc' }, { photoId: 'desc' }],
      };
      expect(
        scope ? database.daos.photo.listByAlbumId : database.daos.photo.list,
      ).toHaveBeenCalledWith(...(scope ? ['album001', options] : [options]));
      const where = {
        AND: scope
          ? [{ AlbumPhoto: { some: { albumId: 'album001' } } }, ...conditions]
          : conditions,
      };
      expect(database.daos.photo.count).toHaveBeenCalledWith(where);
      expect((await server.inject(`/api/v1${scope}/photos/timeline?${filters}`)).statusCode).toBe(
        200,
      );
      expect(vi.mocked(database.daos.photo.listMonths).mock.lastCall?.[1]?.values).toContainEqual(
        new Date('2026-01-01'),
      );
    },
  );

  it('matches single camera values literally and rejects removed or invalid filters', async () => {
    await server.inject('/api/v1/photos?cameraModel=100%25_a%2Cb&orientation=square');
    expect(database.daos.photo.count).toHaveBeenCalledWith({
      AND: [
        { OR: [{ ratio: { equals: 1 } }] },
        { Exif: { is: { cameraModel: { in: ['100%_a,b'] } } } },
      ],
    });
    expect((await server.inject('/api/v1/photos?isoMin=800&isoMax=100')).statusCode).toBe(400);
    expect(
      (await server.inject('/api/v1/albums/album001/photos/timeline?timelineFrom=bad')).statusCode,
    ).toBe(400);
    for (const field of [
      'addedFrom',
      'addedTo',
      'modifiedFrom',
      'modifiedTo',
      'exif',
      'gps',
      'shotTime',
      'filePath',
      'inAlbum',
    ]) {
      for (const path of ['/photos', '/albums/album001/photos/timeline']) {
        expect((await server.inject(`/api/v1${path}?${field}=yes`)).statusCode).toBe(400);
      }
    }
  });

  it.each(['', '/albums/album001'])(
    'lists camera options in the gallery scope %s',
    async (scope) => {
      const response = await server.inject(`/api/v1${scope}/photos/filter-options`);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        iso: [100, 160, 800],
        exposureTime: [0.001, 0.008, 1],
        fNumber: [1.78, 2.8, 8],
        cameras: [
          { make: 'Canon', models: ['EOS'] },
          { make: 'Nikon', models: ['Z 6'] },
        ],
      });
      expect(database.daos.photo.listCameraOptions).toHaveBeenCalledWith(
        scope ? { AlbumPhoto: { some: { albumId: 'album001' } } } : undefined,
      );
      vi.mocked(database.daos.album.findByAlbumId).mockResolvedValue(null);
      expect(
        (await server.inject('/api/v1/albums/missing1/photos/filter-options')).statusCode,
      ).toBe(404);
    },
  );

  it('uses the requested album and date-added sort for the timeline', async () => {
    vi.mocked(database.daos.photo.listMonths).mockResolvedValue([
      { month: '2025-05', count: 1 },
      { month: '2026-02', count: 1 },
    ]);
    const url = '/api/v1/albums/album001/photos/timeline?orderBy=createdAt&order=asc';
    const response = await server.inject(url);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      { month: '2025-05', offset: 0 },
      { month: '2026-02', offset: 1 },
    ]);
    expect(database.daos.photo.listMonths).toHaveBeenCalledExactlyOnceWith(
      'createdAt',
      expect.objectContaining({ values: ['album001'] }),
      undefined,
    );
    const page = await server.inject(
      '/api/v1/albums/album001/photos?orderBy=createdAt&timeline=month&skip=1',
    );
    const group = photoListDtoSchema.parse(page.json()).groups[0];
    expect(group.title).toBe('2026-02');
    expect(group.photos[0].createdAt).toBe('2026-02-01T00:00:00.000Z');
    expect((await server.inject(`${url}&skip=1`)).statusCode).toBe(400);
  });

  it.each([
    ['year', '2026'],
    ['month', '2026-01'],
    ['none', ''],
  ])('supports the %s photo timeline', async (timeline, title) => {
    const response = await server.inject(`/api/v1/photos?timeline=${timeline}&order=asc`);

    expect(response.statusCode).toBe(200);
    expect(photoListDtoSchema.parse(response.json()).groups[0].title).toBe(title);
  });

  it('returns an empty group list for an empty library', async () => {
    vi.mocked(database.daos.photo.list).mockResolvedValue([]);
    vi.mocked(database.daos.photo.count).mockResolvedValue(0);

    const response = await server.inject('/api/v1/photos');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ groups: [], total: 0, skip: 0, take: 50 });
  });

  it('returns photo details without exposing database IDs or filesystem paths', async () => {
    const response = await server.inject('/api/v1/photos/photo001');

    expect(response.statusCode).toBe(200);
    const detail = photoDetailDtoSchema.parse(response.json());
    expect(detail.photoId).toBe('photo001');
    expect(detail).toMatchObject({
      files: [{ name: 'image.jpg', directory: null, sourceNumber: null }],
      fileSize: 4250000,
      width: 6000,
      height: 3000,
    });
    expect(detail.exif).toBeNull();
    expect(detail.thumbnails).toEqual([
      {
        type: 'sm',
        size: 100,
        width: 200,
        height: 100,
        format: 'avif',
        version: expect.stringMatching(/^[a-f0-9]{16}$/),
      },
    ]);
    expect(response.body).not.toContain('/private/');
    expect(response.json()).not.toHaveProperty('id');
    expect(response.json()).not.toHaveProperty('hash');
  });

  it('shows host locations without changing source identifiers or exposing unavailable files', async () => {
    displayRoots[storageDirectory] = '/volume1/family';
    const path = photoPath('trip');
    await mkdir(path);
    vi.mocked(database.library.sources).mockResolvedValue([source(path)]);
    const stored = (await database.daos.photo.findByPhotoId('photo001'))!;
    const file = stored.PhotoFile[0];
    vi.mocked(database.daos.photo.findByPhotoId).mockResolvedValueOnce({
      ...stored,
      PhotoFile: [
        { ...file, filePath: join(path, 'image.jpg') },
        { ...file, id: 2, filePath: photoPath('trip-old', 'hidden.jpg') },
        { ...file, id: 3, filePath: join(path, '.DAYR-PRIVATE', 'other-1234abcd', 'hidden.jpg') },
      ],
    });
    expect((await server.inject('/api/v1/storage/roots')).json().roots).toEqual([
      { path: storageDirectory, displayPath: '/volume1/family' },
    ]);
    expect(
      (await server.inject(`/api/v1/storage/directories?path=${encodeURIComponent(path)}`)).json(),
    ).toMatchObject({ path, displayPath: '/volume1/family/trip' });
    expect((await server.inject('/api/v1/content-sources')).json().sources[0]).toMatchObject({
      path,
      displayPath: '/volume1/family/trip',
    });
    const detail = await server.inject('/api/v1/photos/photo001');
    expect(detail.json().files).toMatchObject([
      { fullPath: '/volume1/family/trip/image.jpg', directory: '/', sourceLabel: 'trip' },
      { fullPath: null, directory: null, sourceLabel: null },
    ]);
    expect(detail.body).not.toContain(storageDirectory);
  });

  it('keeps duplicate names paired with their source-relative directories', async () => {
    const stored = (await database.daos.photo.findByPhotoId('photo001'))!;
    const file = stored.PhotoFile[0];
    vi.mocked(database.library.sources).mockResolvedValue([
      source('/private/photos'),
      source('/private/backup', 2),
    ]);
    vi.mocked(database.daos.photo.findByPhotoId).mockResolvedValueOnce({
      ...stored,
      PhotoFile: [
        file,
        {
          ...file,
          id: 2,
          sourceId: 2,
          relativePath: '2025/image.jpg',
          filePath: '/private/backup/2025/image.jpg',
        },
        { ...file, id: 3, filePath: '/private/photos-old/2025/image.jpg' },
      ],
    });
    const response = await server.inject('/api/v1/photos/photo001');
    expect(photoDetailDtoSchema.parse(response.json()).files).toEqual([
      {
        name: 'image.jpg',
        directory: '/',
        sourceNumber: 1,
        sourceLabel: 'photos',
        fullPath: '/private/photos/image.jpg',
      },
      {
        name: 'image.jpg',
        directory: '/2025',
        sourceNumber: 2,
        sourceLabel: 'backup',
        fullPath: '/private/backup/2025/image.jpg',
      },
      { name: 'image.jpg', directory: null, sourceNumber: null, sourceLabel: null, fullPath: null },
    ]);
    expect(response.body).not.toContain('/private/photos-old');
  });

  it('returns exposure values without exposing extraction bookkeeping', async () => {
    const stored = (await database.daos.photo.findByPhotoId('photo001'))!;
    vi.mocked(database.daos.photo.findByPhotoId).mockResolvedValueOnce({
      ...stored,
      fileSize: null,
      width: null,
      height: null,
      Exif: {
        id: 1,
        photoId: 'photo001',
        shotTime: photo.timelineAt,
        shotOffsetMinutes: 540,
        captureTimeSource: 'exif',
        cameraMake: 'Camera',
        cameraModel: 'Model',
        iso: 100,
        exposureTime: 0.008,
        fNumber: 2.8,
        metadataVersion: 1,
        gpsLatitude: null,
        gpsLongitude: null,
        createdAt: photo.timelineAt,
        updatedAt: photo.timelineAt,
      },
    });
    const response = await server.inject('/api/v1/photos/photo001');
    expect(response.statusCode).toBe(200);
    expect(database.daos.photo.findByPhotoId).toHaveBeenLastCalledWith('photo001', true);
    expect(response.json().timelineLocal).toBe('2026-01-01T01:30:00');
    expect(response.json().exif).toMatchObject({
      exposureTime: 0.008,
      fNumber: 2.8,
      shotOffsetMinutes: 540,
    });
    expect(response.json()).toMatchObject({ fileSize: null, width: null, height: null });
    expect(response.json().exif).not.toHaveProperty('metadataVersion');
  });

  it('includes safe preview metadata in photo lists and album covers', async () => {
    vi.mocked(database.daos.album.listByDate).mockResolvedValue([
      {
        ...album,
        createdDay: photo.timelineLocal,
        coverId: photo.photoId,
        Photo: photo,
        createdAt: photo.timelineAt,
        _count: { AlbumPhoto: 1 },
      },
    ]);
    const photos = await server.inject('/api/v1/photos');
    const albums = await server.inject('/api/v1/albums');
    const listed = photoListDtoSchema.parse(photos.json()).groups[0].photos[0];
    const cover = albumListDtoSchema.parse(albums.json()).groups[0].albums[0].cover;
    expect(cover).toEqual(listed);
    expect(listed.thumbnails).toEqual([
      expect.objectContaining({
        type: 'sm',
        width: 200,
        height: 100,
        format: 'avif',
      }),
    ]);
    expect(photos.body + albums.body).not.toContain('/private/');
    expect(photos.body + albums.body).not.toContain('filePath');
  });

  it('changes cache versions when a rebuild replaces a preview', async () => {
    const before = photoListDtoSchema.parse((await server.inject('/api/v1/photos')).json())
      .groups[0].photos[0].thumbnails[0];
    vi.mocked(database.daos.photo.list).mockResolvedValue([
      {
        ...photo,
        Thumbnail: [
          {
            ...photo.Thumbnail[0],
            format: 'avif',
            width: 180,
            height: 120,
            filePath: 'content-hash/sm-0123456789abcdef.avif',
          },
        ],
      },
    ]);
    const after = photoListDtoSchema.parse((await server.inject('/api/v1/photos')).json()).groups[0]
      .photos[0].thumbnails[0];
    expect(after.version).not.toBe(before.version);
    expect(after).toMatchObject({ type: 'sm', width: 180, height: 120, format: 'avif' });
  });

  it.each([
    { method: 'GET', url: '/api/v1/photos?take=101' },
    { method: 'GET', url: '/api/v1/photos/invalid' },
    { method: 'GET', url: '/api/v1/albums?groupBy=owner' },
    { method: 'POST', url: '/api/v1/albums', payload: { title: ' ' } },
    { method: 'PUT', url: '/api/v1/albums/album001', payload: {} },
    { method: 'POST', url: '/api/v1/albums/album001/photos', payload: { photoIds: [] } },
    { method: 'PUT', url: '/api/v1/content-sources', payload: {} },
    {
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sources: [], sourceVersions: [], theme: 'dark' },
    },
  ] as const)('rejects invalid requests: $method $url', async (options) => {
    const response = await server.inject(options);

    expect(response.statusCode).toBe(400);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('VALIDATION_ERROR');
    expect(database.daos.photo.list).not.toHaveBeenCalled();
    expect(database.daos.album.create).not.toHaveBeenCalled();
    expect(database.daos.album.addPhotos).not.toHaveBeenCalled();
    expect(database.library.configureSources).not.toHaveBeenCalled();
  });

  it('returns 404 for missing resources and unknown routes', async () => {
    vi.mocked(database.daos.photo.findByPhotoId).mockResolvedValue(null);
    vi.mocked(database.daos.album.findByAlbumId).mockResolvedValue(null);
    for (const url of [
      '/api/v1/photos/photo001',
      '/api/v1/albums/album001',
      '/api/v1/albums/album001/photos',
      '/api/v1/unknown',
    ]) {
      const response = await server.inject(url);
      expect(response.statusCode).toBe(404);
      expect(errorResponseSchema.parse(response.json()).error.code).toBe('NOT_FOUND');
    }
    expect(database.daos.photo.listByAlbumId).not.toHaveBeenCalled();
  });

  it('orders pinned albums before paging the album picker', async () => {
    const response = await server.inject('/api/v1/albums?sort=pinned&skip=2&take=1');
    expect(response.statusCode).toBe(200);
    expect(database.daos.album.list).toHaveBeenCalledWith({
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }, { albumId: 'desc' }],
      skip: 2,
      take: 1,
    });
  });

  it('scopes the shortcut row and its total to personal pins', async () => {
    const response = await server.inject('/api/v1/albums?scope=pinned&skip=1&take=2');
    expect(response.statusCode).toBe(200);
    expect(database.daos.album.listByDate).toHaveBeenCalledWith(1, 2, 'pinned');
    expect(database.daos.album.count).toHaveBeenCalledWith({ pinned: true });
  });

  it('maps album counts and library creation years to DTOs', async () => {
    const response = await server.inject('/api/v1/albums?groupBy=year');

    expect(response.statusCode).toBe(200);
    expect(albumListDtoSchema.parse(response.json()).groups).toEqual([
      {
        title: '2026',
        albums: [
          {
            ...album,
            createdAt: '2025-12-31T16:30:00.000Z',
            photosCount: 2,
            cover: null,
          },
        ],
      },
    ]);
  });

  it('groups a cross-year album by its start date and keeps creation time', async () => {
    vi.mocked(database.daos.album.listByDate).mockResolvedValue([
      {
        ...album,
        createdDay: photo.timelineLocal,
        featured: true,
        startDate: new Date('2019-12-31'),
        endDate: new Date('2020-01-02'),
        createdAt: photo.timelineAt,
        _count: { AlbumPhoto: 2 },
        Photo: null,
      },
    ]);
    const response = await server.inject('/api/v1/albums?groupBy=year&skip=10&take=5');
    expect(database.daos.album.listByDate).toHaveBeenCalledWith(10, 5, undefined);
    expect(response.json().groups).toMatchObject([
      {
        title: '2019',
        albums: [
          {
            featured: true,
            startDate: '2019-12-31',
            endDate: '2020-01-02',
            createdAt: photo.timelineAt.toISOString(),
          },
        ],
      },
    ]);
  });

  it('scopes both the album page and total to featured albums', async () => {
    vi.mocked(database.daos.album.listByDate).mockResolvedValue([]);
    vi.mocked(database.daos.album.count).mockResolvedValue(1);
    const response = await server.inject(
      '/api/v1/albums?scope=featured&groupBy=year&skip=1&take=1',
    );
    expect(response.json()).toEqual({ groups: [], total: 1, skip: 1, take: 1 });
    expect(database.daos.album.listByDate).toHaveBeenCalledWith(1, 1, 'featured');
    expect(database.daos.album.count).toHaveBeenCalledWith({ featured: true });
  });

  it('suggests local capture dates without saving them', async () => {
    vi.mocked(database.daos.album.captureRange).mockResolvedValue({
      _min: { timelineLocal: new Date('2022-01-01T00:00:00Z') },
      _max: { timelineLocal: new Date('2022-01-03T23:59:59Z') },
    });
    const response = await server.inject('/api/v1/albums/album001/capture-range');
    expect(response.json()).toEqual({ startDate: '2022-01-01', endDate: '2022-01-03' });
    expect(database.daos.album.update).not.toHaveBeenCalled();
  });

  it('saves a single album date and explicitly clears dates without changing the pin', async () => {
    for (const startDate of ['2020-02-29', null]) {
      const response = await server.inject({
        method: 'PUT',
        url: '/api/v1/albums/album001',
        payload: { featured: true, startDate },
      });
      expect(response.statusCode).toBe(200);
      expect(database.daos.album.update).toHaveBeenLastCalledWith('album001', {
        featured: true,
        startDate: startDate ? new Date(startDate) : null,
        endDate: null,
      });
    }
  });

  it('creates albums with a generated ID and a validated title', async () => {
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/albums',
      payload: { title: '  Travel  ' },
    });

    expect(response.statusCode).toBe(201);
    expect(albumDtoSchema.parse(response.json())).toEqual(album);
    expect(database.daos.album.create).toHaveBeenCalledExactlyOnceWith({
      albumId: expect.stringMatching(/^[A-Za-z0-9_-]{8}$/),
      title: 'Travel',
    });
  });

  it('reads and updates albums using their business ID', async () => {
    const read = await server.inject('/api/v1/albums/album001');
    const updated = await server.inject({
      method: 'PUT',
      url: '/api/v1/albums/album001',
      payload: { pinned: true },
    });
    const deleted = await server.inject({
      method: 'DELETE',
      url: '/api/v1/albums',
      payload: { albumIds: ['album001'] },
    });

    expect(read.statusCode).toBe(200);
    expect(updated.statusCode).toBe(200);
    expect(deleted.statusCode).toBe(200);
    expect(database.daos.album.update).toHaveBeenCalledExactlyOnceWith('album001', {
      pinned: true,
    });
    expect(database.daos.album.deleteByAlbumIds).toHaveBeenCalledExactlyOnceWith(['album001']);
  });

  it('lists only the requested album photos', async () => {
    vi.mocked(database.daos.photo.count).mockResolvedValue(7);
    const response = await server.inject('/api/v1/albums/album001/photos?order=asc');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ total: 7, skip: 0, take: 50 });
    expect(database.daos.photo.count).toHaveBeenCalledExactlyOnceWith({
      AlbumPhoto: { some: { albumId: 'album001' } },
    });
    expect(database.daos.photo.listByAlbumId).toHaveBeenCalledExactlyOnceWith('album001', {
      orderBy: [{ timelineLocal: 'asc' }, { photoId: 'asc' }],
      skip: 0,
      take: 50,
    });
    expect(database.daos.photo.list).not.toHaveBeenCalled();
  });

  it('adds album photos and updates the cover in one transaction', async () => {
    const transaction = vi.spyOn(database, 'transaction');
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/albums/album001/photos',
      payload: { photoIds: ['photo001'] },
    });

    expect(response.statusCode).toBe(200);
    expect(batchResultSchema.parse(response.json())).toEqual({ count: 1 });
    expect(transaction).toHaveBeenCalledOnce();
    expect(database.daos.album.addPhotos).toHaveBeenCalledExactlyOnceWith('album001', ['photo001']);
    expect(database.daos.album.setCover).toHaveBeenCalledExactlyOnceWith('album001', 'photo001');
  });

  it('lists the whole library with only the current page membership for the album picker', async () => {
    vi.mocked(database.daos.photo.list).mockResolvedValue([
      photo,
      { ...photo, photoId: 'photo002' },
    ]);
    const response = await server.inject(
      '/api/v1/albums/album001/photo-picker?timeline=month&skip=10&take=10',
    );
    expect(response.statusCode).toBe(200);
    const result = albumPhotoPickerDtoSchema.parse(response.json());
    expect(database.daos.photo.count).toHaveBeenCalledWith({
      AlbumPhoto: { some: { albumId: 'album001' } },
    });
    expect(result).toMatchObject({
      total: 2,
      skip: 10,
      take: 10,
      memberCount: 2,
      memberPhotoIds: ['photo001'],
      groups: [{ title: '2026-01', photos: [{ photoId: 'photo001' }, { photoId: 'photo002' }] }],
    });
    expect(database.daos.photo.list).toHaveBeenCalledExactlyOnceWith({
      orderBy: [{ timelineLocal: 'desc' }, { photoId: 'desc' }],
      skip: 10,
      take: 10,
    });
    expect(database.daos.photo.count).toHaveBeenCalledWith(undefined);
    expect(database.daos.album.findPhotoIds).toHaveBeenCalledExactlyOnceWith('album001', [
      'photo001',
      'photo002',
    ]);
    expect(database.daos.photo.listByAlbumId).not.toHaveBeenCalled();
    expect(response.body).not.toContain('/private/');
  });

  it.each(['photo003', 'photo002', null])(
    'saves album membership differences in one transaction with cover %s',
    async (coverId) => {
      vi.mocked(database.daos.album.findByAlbumId).mockResolvedValue({ ...album, coverId });
      const transaction = vi.spyOn(database, 'transaction');
      const response = await server.inject({
        method: 'PATCH',
        url: '/api/v1/albums/album001/photos',
        payload: { addPhotoIds: ['photo001'], removePhotoIds: ['photo002'] },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ added: 1, removed: 1 });
      expect(transaction).toHaveBeenCalledOnce();
      expect(database.daos.album.addPhotos).toHaveBeenCalledExactlyOnceWith('album001', [
        'photo001',
      ]);
      expect(database.daos.album.removePhotos).toHaveBeenCalledExactlyOnceWith('album001', [
        'photo002',
      ]);
      expect(vi.mocked(database.daos.album.setCover).mock.calls).toEqual(
        coverId === 'photo002' ? [['album001', null]] : [],
      );
      expect(vi.mocked(database.daos.album.setCoverIfEmpty).mock.calls).toEqual(
        coverId === null ? [['album001', 'photo001']] : [],
      );
      expect(database.daos.photo.deleteByPhotoIds).not.toHaveBeenCalled();
    },
  );

  it.each([
    { addPhotoIds: ['photo001'], removePhotoIds: [], added: 1, removed: 0 },
    { addPhotoIds: [], removePhotoIds: ['photo002'], added: 0, removed: 1 },
  ])('supports one-sided album membership edits: %j', async ({ added, removed, ...payload }) => {
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/albums/album001/photos',
      payload,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ added, removed });
    expect(database.daos.album.addPhotos).toHaveBeenCalledTimes(added);
    expect(database.daos.album.removePhotos).toHaveBeenCalledTimes(removed);
  });

  it('reports a failed membership transaction instead of partial success', async () => {
    vi.mocked(database.daos.album.removePhotos).mockRejectedValue(
      new Error('Private database error'),
    );
    const response = await server.inject({
      method: 'PATCH',
      url: '/api/v1/albums/album001/photos',
      payload: { addPhotoIds: ['photo001'], removePhotoIds: ['photo002'] },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: 'INTERNAL_SERVER_ERROR' } });
    expect(response.body).not.toContain('Private database error');
    expect(database.daos.album.setCoverIfEmpty).not.toHaveBeenCalled();
  });

  it('rejects unknown albums and invalid membership differences before writing', async () => {
    const invalid = await server.inject({
      method: 'PATCH',
      url: '/api/v1/albums/album001/photos',
      payload: { addPhotoIds: ['photo001'], removePhotoIds: ['photo001'] },
    });
    expect(invalid.statusCode).toBe(400);
    vi.mocked(database.daos.album.findByAlbumId).mockResolvedValue(null);
    const picker = await server.inject('/api/v1/albums/album001/photo-picker');
    const save = await server.inject({
      method: 'PATCH',
      url: '/api/v1/albums/album001/photos',
      payload: { addPhotoIds: ['photo001'], removePhotoIds: [] },
    });
    expect(picker.statusCode).toBe(404);
    expect(save.statusCode).toBe(404);
    expect(database.daos.album.findPhotoIds).not.toHaveBeenCalled();
    expect(database.daos.album.addPhotos).not.toHaveBeenCalled();
    expect(database.daos.album.removePhotos).not.toHaveBeenCalled();
  });

  it('does not report success when the transactional cover update fails', async () => {
    vi.mocked(database.daos.album.setCover).mockRejectedValue(new Error('Private database error'));
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/albums/album001/photos',
      payload: { photoIds: ['photo001'] },
    });

    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('Private database error');
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('INTERNAL_SERVER_ERROR');
  });

  it('clears the cover when removing its album membership', async () => {
    vi.mocked(database.daos.album.findByAlbumId).mockResolvedValue({
      ...album,
      coverId: 'photo001',
    });
    const transaction = vi.spyOn(database, 'transaction');
    const response = await server.inject({
      method: 'DELETE',
      url: '/api/v1/albums/album001/photos',
      payload: { photoIds: ['photo001'] },
    });

    expect(response.statusCode).toBe(200);
    expect(transaction).toHaveBeenCalledOnce();
    expect(database.daos.album.removePhotos).toHaveBeenCalledExactlyOnceWith('album001', [
      'photo001',
    ]);
    expect(database.daos.album.setCover).toHaveBeenCalledExactlyOnceWith('album001', null);
    expect(database.daos.photo.deleteByPhotoIds).not.toHaveBeenCalled();
  });

  it('supports explicitly clearing an album cover', async () => {
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/albums/album001/cover',
      payload: { photoId: null },
    });

    expect(response.statusCode).toBe(200);
    expect(database.daos.album.setCover).toHaveBeenCalledExactlyOnceWith('album001', null);
  });

  it('returns the Photos menu trash count without loading photo details', async () => {
    vi.mocked(database.deletion.trashCount).mockResolvedValue({ count: 3 });
    const response = await server.inject('/api/v1/trash/photos/count');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ count: 3 });
    expect(database.deletion.list).not.toHaveBeenCalled();
  });

  it('moves photos to trash without destroying album cover choices or photo data', async () => {
    const response = await server.inject({
      method: 'DELETE',
      url: '/api/v1/photos',
      payload: { photoIds: ['photo001'] },
    });

    expect(response.statusCode).toBe(200);
    expect(database.deletion.trash).toHaveBeenCalledExactlyOnceWith(['photo001']);
    expect(database.daos.album.clearCoversByPhotoIds).not.toHaveBeenCalled();
    expect(database.daos.photo.deleteByPhotoIds).not.toHaveBeenCalled();
  });

  it('rejects client paths and reserves disk deletion for administrator owners', async () => {
    database.membership = async () => ({
      userId: 1,
      libraryId: 1,
      role: 'OWNER',
      systemAdmin: false,
    });
    const purge = (extra: object) =>
      server.inject({
        method: 'POST',
        url: '/api/v1/trash/photos/purge',
        payload: { photoIds: ['photo001'], snapshot: 'a'.repeat(64), ...extra },
      });
    expect((await purge({ path: '/photos/a.jpg' })).statusCode).toBe(400);
    expect((await purge({ deleteFileIds: [] })).statusCode).toBe(400);
    expect((await purge({})).statusCode).toBe(403);
    expect(database.deletion.purge).not.toHaveBeenCalled();
  });

  it.each([
    { photosCount: 1234, albumsCount: 125 },
    { photosCount: 0, albumsCount: 0 },
  ])('returns full totals in paginated list responses: %j', async (totals) => {
    vi.mocked(database.daos.photo.count).mockResolvedValue(totals.photosCount);
    vi.mocked(database.daos.album.count).mockResolvedValue(totals.albumsCount);
    vi.mocked(database.daos.photo.list).mockResolvedValue([]);
    vi.mocked(database.daos.album.listByDate).mockResolvedValue([]);

    const photos = await server.inject('/api/v1/photos?skip=2000&take=1');
    const albums = await server.inject('/api/v1/albums?skip=2000&take=1');

    expect(photos.statusCode).toBe(200);
    expect(albums.statusCode).toBe(200);
    expect(photoListDtoSchema.parse(photos.json())).toEqual({
      groups: [],
      total: totals.photosCount,
      skip: 2000,
      take: 1,
    });
    expect(albumListDtoSchema.parse(albums.json())).toEqual({
      groups: [],
      total: totals.albumsCount,
      skip: 2000,
      take: 1,
    });
  });

  it.each(['/photos', '/albums'])(
    'returns an explicit error when counts cannot be read: %s',
    async (path) => {
      vi.mocked(database.daos.photo.count).mockRejectedValue(new Error('Database unavailable'));
      vi.mocked(database.daos.album.count).mockRejectedValue(new Error('Database unavailable'));

      const response = await server.inject(`/api/v1${path}`);

      expect(response.statusCode).toBe(500);
      expect(errorResponseSchema.parse(response.json()).error.code).toBe('INTERNAL_SERVER_ERROR');
    },
  );

  it('returns canonical sources without the legacy settings envelope', async () => {
    const update = await server.inject({
      method: 'PUT',
      url: '/api/v1/content-sources',
      payload: { sources: [newSource(photoPath())], sourceVersions: [] },
    });
    expect(update.statusCode).toBe(200);
    const publicSource = { ...newSource(photoPath()), id: 1, revision: 1, lastScannedAt: null };
    expect(update.json()).toEqual({
      sources: [publicSource],
      cleanupPending: 0,
    });
    const read = await server.inject('/api/v1/content-sources');
    expect(read.statusCode).toBe(200);
    expect(read.json()).toEqual({ sources: [publicSource] });
  });

  it('no longer exposes generic settings', async () => {
    expect((await server.inject('/api/v1/settings')).statusCode).toBe(404);
    expect(
      (await server.inject({ method: 'PUT', url: '/api/v1/settings', payload: { theme: 'dark' } }))
        .statusCode,
    ).toBe(404);
  });

  it('validates outgoing DTOs instead of returning invalid database data', async () => {
    vi.mocked(database.daos.photo.list).mockResolvedValue([{ ...photo, ratio: 0 }]);

    const response = await server.inject('/api/v1/photos');

    expect(response.statusCode).toBe(500);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('INTERNAL_SERVER_ERROR');
  });

  it.each([
    ['P2025', 404, 'NOT_FOUND'],
    ['P2003', 409, 'CONFLICT'],
    ['P2002', 409, 'CONFLICT'],
  ] as const)('maps Prisma %s errors to HTTP %i', async (code, status, errorCode) => {
    vi.mocked(database.daos.album.update).mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Internal database detail', {
        code,
        clientVersion: '7.10.1',
      }),
    );
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/albums/album001',
      payload: { pinned: true },
    });

    expect(response.statusCode).toBe(status);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe(errorCode);
    expect(response.body).not.toContain('Internal database detail');
  });

  it('serves a real HTTP health request without connecting to a database', async () => {
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const response = await fetch(`${address}/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(database.daos.photo.list).not.toHaveBeenCalled();
  });
});
