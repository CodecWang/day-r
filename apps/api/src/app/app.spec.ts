import { Prisma } from '@day-r/db';
import {
  albumDtoSchema,
  albumGroupsDtoSchema,
  batchResultSchema,
  errorResponseSchema,
  photoDetailDtoSchema,
  photoGroupsDtoSchema,
  settingsDtoSchema,
} from '@day-r/dto';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './app.ts';
import type { ApiDaos, Database } from './database.ts';

const album = { albumId: 'album001', title: 'Travel', coverId: null, pinned: false };
const photo = {
  photoId: 'photo001',
  ratio: 1.5,
  blurHash: 'blurhash',
  birthTime: new Date('2025-12-31T16:30:00Z'),
};

function createTestDatabase() {
  const daos: ApiDaos = {
    album: {
      findByAlbumId: vi.fn<ApiDaos['album']['findByAlbumId']>().mockResolvedValue(album),
      list: vi.fn<ApiDaos['album']['list']>().mockResolvedValue([
        {
          ...album,
          createdAt: photo.birthTime,
          _count: { AlbumPhoto: 2 },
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
      addPhotos: vi.fn<ApiDaos['album']['addPhotos']>().mockResolvedValue({ count: 1 }),
      removePhotos: vi.fn<ApiDaos['album']['removePhotos']>().mockResolvedValue({ count: 1 }),
    },
    photo: {
      findByHash: vi.fn<ApiDaos['photo']['findByHash']>(),
      findByPhotoId: vi.fn<ApiDaos['photo']['findByPhotoId']>().mockResolvedValue({
        ...photo,
        id: 1,
        hash: '0123456789abcdef0123456789abcdef',
        modifiedTime: photo.birthTime,
        createdAt: photo.birthTime,
        updatedAt: photo.birthTime,
        Exif: null,
        Thumbnail: [
          {
            id: 1,
            photoId: photo.photoId,
            filePath: '/private/thumbnails/image.webp',
            type: 'sm',
            size: 100,
            width: 200,
            height: 100,
            format: 'webp',
            createdAt: photo.birthTime,
            updatedAt: photo.birthTime,
          },
        ],
        PhotoFile: [
          {
            id: 1,
            photoId: photo.photoId,
            filePath: '/private/photos/image.jpg',
            createdAt: photo.birthTime,
            updatedAt: photo.birthTime,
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
    setting: {
      list: vi.fn<ApiDaos['setting']['list']>().mockResolvedValue([]),
      findByKey: vi.fn<ApiDaos['setting']['findByKey']>(),
      setValue: vi.fn<ApiDaos['setting']['setValue']>(),
    },
  };
  const database: Database = {
    daos,
    async transaction(work) {
      return work(daos);
    },
  };
  return database;
}

describe('API', () => {
  let server: FastifyInstance;
  let database: Database;

  beforeEach(async () => {
    database = createTestDatabase();
    server = Fastify();
    await server.register(app, { database });
  });

  afterEach(async () => {
    await server.close();
  });

  it('groups photos by Shanghai date across the UTC year boundary and coerces pagination', async () => {
    vi.mocked(database.daos.photo.list).mockResolvedValue([
      photo,
      { ...photo, photoId: 'photo002', birthTime: new Date('2025-12-31T15:30:00Z') },
    ]);

    const response = await server.inject('/api/v1/photos?timeline=day&take=10&skip=2');

    expect(response.statusCode).toBe(200);
    const groups = photoGroupsDtoSchema.parse(response.json());
    expect(groups.map(({ title }) => title)).toEqual(['2026-01-01', '2025-12-31']);
    expect(groups[0].photos[0].birthTime).toBe('2025-12-31T16:30:00.000Z');
    expect(database.daos.photo.list).toHaveBeenCalledExactlyOnceWith({
      orderBy: { birthTime: 'desc' },
      skip: 2,
      take: 10,
    });
  });

  it.each([
    ['year', '2026'],
    ['month', '2026-01'],
    ['none', ''],
  ])('supports the %s photo timeline', async (timeline, title) => {
    const response = await server.inject(`/api/v1/photos?timeline=${timeline}&order=asc`);

    expect(response.statusCode).toBe(200);
    expect(photoGroupsDtoSchema.parse(response.json())[0].title).toBe(title);
  });

  it('returns an empty group list for an empty library', async () => {
    vi.mocked(database.daos.photo.list).mockResolvedValue([]);

    const response = await server.inject('/api/v1/photos');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([]);
  });

  it('returns photo details without exposing database IDs or filesystem paths', async () => {
    const response = await server.inject('/api/v1/photos/photo001');

    expect(response.statusCode).toBe(200);
    const detail = photoDetailDtoSchema.parse(response.json());
    expect(detail.photoId).toBe('photo001');
    expect(detail.exif).toBeNull();
    expect(detail.thumbnails).toEqual([
      {
        type: 'sm',
        size: 100,
        width: 200,
        height: 100,
        format: 'webp',
      },
    ]);
    expect(response.body).not.toContain('/private/');
    expect(response.json()).not.toHaveProperty('id');
    expect(response.json()).not.toHaveProperty('hash');
  });

  it.each([
    { method: 'GET', url: '/api/v1/photos?take=101' },
    { method: 'GET', url: '/api/v1/photos/invalid' },
    { method: 'GET', url: '/api/v1/albums?groupBy=owner' },
    { method: 'POST', url: '/api/v1/albums', payload: { title: ' ' } },
    { method: 'PUT', url: '/api/v1/albums/album001', payload: {} },
    { method: 'POST', url: '/api/v1/albums/album001/photos', payload: { photoIds: [] } },
    { method: 'PUT', url: '/api/v1/settings', payload: {} },
  ] as const)('rejects invalid requests: $method $url', async (options) => {
    const response = await server.inject(options);

    expect(response.statusCode).toBe(400);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('VALIDATION_ERROR');
    expect(database.daos.photo.list).not.toHaveBeenCalled();
    expect(database.daos.album.create).not.toHaveBeenCalled();
    expect(database.daos.album.addPhotos).not.toHaveBeenCalled();
    expect(database.daos.setting.setValue).not.toHaveBeenCalled();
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

  it('maps album counts and Shanghai year groups to DTOs', async () => {
    const response = await server.inject('/api/v1/albums?groupBy=year');

    expect(response.statusCode).toBe(200);
    expect(albumGroupsDtoSchema.parse(response.json())).toEqual([
      {
        title: '2026',
        albums: [
          {
            ...album,
            createdAt: '2025-12-31T16:30:00.000Z',
            photosCount: 2,
          },
        ],
      },
    ]);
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
    const response = await server.inject('/api/v1/albums/album001/photos?order=asc');

    expect(response.statusCode).toBe(200);
    expect(database.daos.photo.listByAlbumId).toHaveBeenCalledExactlyOnceWith('album001', {
      orderBy: { birthTime: 'asc' },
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

  it('clears album cover references before deleting photos in the same transaction', async () => {
    const transaction = vi.spyOn(database, 'transaction');
    const response = await server.inject({
      method: 'DELETE',
      url: '/api/v1/photos',
      payload: { photoIds: ['photo001'] },
    });

    expect(response.statusCode).toBe(200);
    expect(transaction).toHaveBeenCalledOnce();
    expect(database.daos.album.clearCoversByPhotoIds).toHaveBeenCalledExactlyOnceWith(['photo001']);
    expect(database.daos.photo.deleteByPhotoIds).toHaveBeenCalledExactlyOnceWith(['photo001']);
    expect(
      vi.mocked(database.daos.album.clearCoversByPhotoIds).mock.invocationCallOrder[0],
    ).toBeLessThan(vi.mocked(database.daos.photo.deleteByPhotoIds).mock.invocationCallOrder[0]);
  });

  it('reads JSON settings and saves a batch atomically', async () => {
    vi.mocked(database.daos.setting.list).mockResolvedValue([
      {
        id: 1,
        key: 'photoDirs',
        value: '["/photos"]',
        createdAt: photo.birthTime,
        updatedAt: photo.birthTime,
      },
    ]);
    const transaction = vi.spyOn(database, 'transaction');
    const read = await server.inject('/api/v1/settings');
    const update = await server.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      payload: { photoDirs: ['/photos'], optional: null },
    });

    expect(read.statusCode).toBe(200);
    expect(settingsDtoSchema.parse(read.json())).toEqual({ photoDirs: ['/photos'] });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toEqual({ photoDirs: ['/photos'], optional: null });
    expect(transaction).toHaveBeenCalledOnce();
    expect(database.daos.setting.setValue).toHaveBeenCalledWith('photoDirs', '["/photos"]');
    expect(database.daos.setting.setValue).toHaveBeenCalledWith('optional', 'null');
  });

  it('fails explicitly for corrupted stored settings', async () => {
    vi.mocked(database.daos.setting.list).mockResolvedValue([
      {
        id: 1,
        key: 'broken',
        value: 'not JSON',
        createdAt: photo.birthTime,
        updatedAt: photo.birthTime,
      },
    ]);

    const response = await server.inject('/api/v1/settings');

    expect(response.statusCode).toBe(500);
    expect(errorResponseSchema.parse(response.json()).error.code).toBe('INTERNAL_SERVER_ERROR');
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
