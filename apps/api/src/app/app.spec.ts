import { Prisma } from '@day-r/db';
import {
  albumDtoSchema,
  albumListDtoSchema,
  batchResultSchema,
  errorResponseSchema,
  photoDetailDtoSchema,
  photoListDtoSchema,
  settingsDtoSchema,
} from '@day-r/dto';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './app.ts';
import type { ApiDaos, Database } from './database.ts';
import { chmod, mkdtemp, mkdir, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IngestionOptions } from './services/ingestion.ts';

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
      count: vi.fn<ApiDaos['album']['count']>().mockResolvedValue(1),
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
      setCoverIfEmpty: vi.fn<ApiDaos['album']['setCoverIfEmpty']>().mockResolvedValue({ count: 1 }),
      addPhotos: vi.fn<ApiDaos['album']['addPhotos']>().mockResolvedValue({ count: 1 }),
      removePhotos: vi.fn<ApiDaos['album']['removePhotos']>().mockResolvedValue({ count: 1 }),
    },
    photo: {
      count: vi.fn<ApiDaos['photo']['count']>().mockResolvedValue(2),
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
  let storageDirectory: string;

  beforeEach(async () => {
    database = createTestDatabase();
    storageDirectory = await realpath(await mkdtemp(join(tmpdir(), 'day-r-storage-api-')));
    server = Fastify();
    await server.register(app, {
      database,
      storage: {
        data: { path: '/nas/.day-r', mountPath: join(storageDirectory, '.day-r') },
        roots: [{ path: '/photos', mountPath: storageDirectory }],
      },
    });
  });

  describe('ingestion API failures', () => {
    let server: FastifyInstance;
    let root: string;
    let database: Database;
    let options: IngestionOptions;
    const task = {
      id: 1,
      taskId: 'task0001',
      type: 'scan',
      status: 'pending',
      total: 0,
      processed: 0,
      success: 0,
      failed: 0,
      skipped: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    beforeEach(async () => {
      root = await mkdtemp(join(tmpdir(), 'day-r-upload-unit-'));
      database = createTestDatabase();
      options = {
        queue: {
          add: vi
            .fn<IngestionOptions['queue']['add']>()
            .mockRejectedValue(new Error('Redis unavailable')),
          ready: vi.fn<IngestionOptions['queue']['ready']>().mockResolvedValue(undefined),
          close: vi.fn<IngestionOptions['queue']['close']>().mockResolvedValue(undefined),
        },
        daos: {
          queueTask: {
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
          data: { path: '/nas/.day-r', mountPath: root },
          roots: [{ path: '/photos', mountPath: storageDirectory }],
        },
      });
    });

    afterEach(async () => {
      await server.close();
      await rm(root, { recursive: true, force: true });
    });

    function multipart(files: number, albumIds?: string, targetDir: string | null = '/photos') {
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

    it('rejects missing scan configuration instead of returning empty success', async () => {
      const response = await server.inject({ method: 'POST', url: '/api/v1/photos/scan' });
      expect(response.statusCode).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
      expect(options.daos.queueTask.create).not.toHaveBeenCalled();
    });

    it('persists enqueue failure and returns 503 when Redis is unavailable', async () => {
      vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
        key: 'photoDirs',
        value: JSON.stringify(['/photos']),
      });
      const response = await server.inject({ method: 'POST', url: '/api/v1/photos/scan' });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ error: { code: 'QUEUE_UNAVAILABLE' } });
      expect(options.daos.queueTask.update).toHaveBeenCalledWith(
        expect.stringMatching(/^[A-Za-z0-9_-]{8}$/),
        { status: 'failed' },
      );
      expect(options.queue.add).toHaveBeenCalledWith(
        expect.objectContaining({ photoDirs: ['/photos'] }),
      );
    });

    it('revalidates stored scan directories before creating or enqueuing a task', async () => {
      vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
        key: 'photoDirs',
        value: JSON.stringify(['/photos-other']),
      });
      const response = await server.inject({ method: 'POST', url: '/api/v1/photos/scan' });
      expect(response.statusCode).toBe(400);
      expect(options.queue.add).not.toHaveBeenCalled();
      expect(options.daos.queueTask.create).not.toHaveBeenCalled();
    });

    it('scans only a selected configured source even when another source is unavailable', async () => {
      vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
        key: 'photoDirs',
        value: JSON.stringify(['/photos', '/photos/missing']),
      });
      vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/scan',
        payload: { photoDirs: ['/photos'] },
      });
      expect(response.statusCode).toBe(202);
      expect(options.queue.add).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'scan',
          photoDirs: ['/photos'],
        }),
      );
    });

    it('continues scanning legacy overlapping sources while settings are being cleaned up', async () => {
      await mkdir(join(storageDirectory, 'school'));
      vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
        key: 'photoDirs',
        value: JSON.stringify(['/photos', '/photos/school']),
      });
      vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
      const response = await server.inject({ method: 'POST', url: '/api/v1/photos/scan' });
      expect(response.statusCode).toBe(202);
      expect(options.queue.add).toHaveBeenCalledWith(
        expect.objectContaining({
          photoDirs: ['/photos', '/photos/school'],
        }),
      );
    });

    it.each([
      { photoDirs: [] },
      { photoDirs: ['/photos/school'] },
      { photoDirs: ['/outside'] },
      { photoDirs: 'invalid' },
      { extra: true },
    ])('rejects invalid or unconfigured scan selections: %j', async (payload) => {
      await mkdir(join(storageDirectory, 'school'));
      vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
        key: 'photoDirs',
        value: JSON.stringify(['/photos']),
      });
      const response = await server.inject({
        method: 'POST',
        url: '/api/v1/photos/scan',
        payload,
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

    it('retains task-owned staging after an ambiguous enqueue failure without using client filenames', async () => {
      vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
        key: 'photoDirs',
        value: JSON.stringify(['/photos']),
      });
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
      expect(options.daos.queueTask.update).toHaveBeenCalledWith(directory, { status: 'failed' });
    });

    it.each([1, 10])(
      'queues %i files with an explicit host upload target inside a content source',
      async (files) => {
        await mkdir(join(storageDirectory, 'school'));
        vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
          key: 'photoDirs',
          value: JSON.stringify(['/photos/school']),
        });
        vi.mocked(options.queue.add).mockResolvedValue({ jobId: 'task0001' });
        const response = await server.inject({
          method: 'POST',
          url: '/api/v1/photos/upload',
          headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
          payload: multipart(files, '[]', '/photos/school'),
        });
        expect(response.statusCode).toBe(202);
        expect(options.queue.add).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'upload',
            targetDir: '/photos/school',
            albumIds: [],
          }),
        );
        expect(vi.mocked(options.queue.add).mock.calls[0][0]).toHaveProperty('files.length', files);
      },
    );

    it.each([
      null,
      'relative',
      '/outside',
      '/photos',
      '/photos/school-other',
      '/photos/school/missing',
    ])(
      'rejects missing or unselected upload targets and removes staging: %s',
      async (targetDir) => {
        await mkdir(join(storageDirectory, 'school'));
        vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
          key: 'photoDirs',
          value: JSON.stringify(['/photos/school']),
        });
        const response = await server.inject({
          method: 'POST',
          url: '/api/v1/photos/upload',
          headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
          payload: multipart(1, '[]', targetDir),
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
        vi.mocked(database.daos.setting.findByKey).mockResolvedValue({
          key: 'photoDirs',
          value: JSON.stringify(['/photos/school']),
        });
        try {
          const response = await server.inject({
            method: 'POST',
            url: '/api/v1/photos/upload',
            headers: { 'content-type': 'multipart/form-data; boundary=test-boundary' },
            payload: multipart(1, '[]', '/photos/school'),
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

    it('rejects thumbnail paths outside shared storage', async () => {
      await mkdir(join(root, 'thumbnails'));
      vi.mocked(options.daos.thumbnail.findByPhotoIdAndType).mockResolvedValue({
        id: 1,
        photoId: 'photo001',
        filePath: '../outside.webp',
        type: 'md',
        size: 1,
        width: 1,
        height: 1,
        format: 'webp',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const response = await server.inject('/api/v1/photos/photo001/thumbnails');
      expect(response.statusCode).toBe(500);
      expect(response.body).not.toContain('outside.webp');
    });
  });

  afterEach(async () => {
    await server.close();
    await rm(storageDirectory, { recursive: true, force: true });
  });

  it('browses only host-visible directories and hides symlinks, files and application data', async () => {
    await mkdir(join(storageDirectory, 'school'));
    await mkdir(join(storageDirectory, '.day-r'));
    await writeFile(join(storageDirectory, 'image.jpg'), 'image');
    await symlink('/etc', join(storageDirectory, 'escape'));
    const roots = await server.inject('/api/v1/storage/roots');
    expect(roots.statusCode).toBe(200);
    expect(roots.json()).toEqual({ roots: [{ path: '/photos' }] });
    const response = await server.inject('/api/v1/storage/directories?path=%2Fphotos');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      path: '/photos',
      parent: null,
      directories: [{ name: 'school', path: '/photos/school' }],
    });
    const child = await server.inject('/api/v1/storage/directories?path=%2Fphotos%2Fschool');
    expect(child.json()).toEqual({ path: '/photos/school', parent: '/photos', directories: [] });
    for (const [path, status] of [
      ['/photos-other', 400],
      ['/photos/../etc', 400],
      ['/photos/escape', 400],
      ['/photos/.day-r', 400],
      ['/photos/image.jpg', 400],
      ['/photos/missing', 404],
    ] as const) {
      const response = await server.inject(
        `/api/v1/storage/directories?path=${encodeURIComponent(path)}`,
      );
      expect(response.statusCode).toBe(status);
    }
  });

  it.each([null, 'invalid', [123], ['/etc'], ['/photos-other'], ['relative'], ['/photos/missing']])(
    'rejects invalid photoDirs without partially saving settings: %j',
    async (photoDirs) => {
      const response = await server.inject({
        method: 'PUT',
        url: '/api/v1/settings',
        payload: { theme: 'dark', photoDirs },
      });
      expect([400, 404]).toContain(response.statusCode);
      expect(database.daos.setting.setValue).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['/photos', '/photos/school'],
    ['/photos/school', '/photos'],
    ['/photos/', '/photos/school/../school'],
  ])('rejects overlapping content sources before saving any settings: %j', async (...photoDirs) => {
    await mkdir(join(storageDirectory, 'school'));
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      payload: { theme: 'dark', photoDirs },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'INVALID_REQUEST' } });
    expect(database.daos.setting.setValue).not.toHaveBeenCalled();
  });

  it('accepts sibling source directories without confusing shared name prefixes', async () => {
    await mkdir(join(storageDirectory, 'school'));
    await mkdir(join(storageDirectory, 'school-archive'));
    const photoDirs = ['/photos/school', '/photos/school-archive'];
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      payload: { photoDirs },
    });
    expect(response.statusCode).toBe(200);
    expect(database.daos.setting.setValue).toHaveBeenCalledWith(
      'photoDirs',
      JSON.stringify(photoDirs),
    );
  });

  it('allows clearing content sources without changing deployment roots', async () => {
    const response = await server.inject({
      method: 'PUT',
      url: '/api/v1/settings',
      payload: { photoDirs: [] },
    });
    expect(response.statusCode).toBe(200);
    expect(database.daos.setting.setValue).toHaveBeenCalledWith('photoDirs', '[]');
    expect((await server.inject('/api/v1/storage/roots')).json()).toEqual({
      roots: [{ path: '/photos' }],
    });
  });

  it('groups photos by Shanghai date across the UTC year boundary and coerces pagination', async () => {
    vi.mocked(database.daos.photo.count).mockResolvedValue(35);
    vi.mocked(database.daos.photo.list).mockResolvedValue([
      photo,
      { ...photo, photoId: 'photo002', birthTime: new Date('2025-12-31T15:30:00Z') },
    ]);

    const response = await server.inject('/api/v1/photos?timeline=day&take=10&skip=2');

    expect(response.statusCode).toBe(200);
    const { groups, ...pagination } = photoListDtoSchema.parse(response.json());
    expect(pagination).toEqual({ total: 35, skip: 2, take: 10 });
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
    expect(albumListDtoSchema.parse(response.json()).groups).toEqual([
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
    vi.mocked(database.daos.photo.count).mockResolvedValue(7);
    const response = await server.inject('/api/v1/albums/album001/photos?order=asc');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ total: 7, skip: 0, take: 50 });
    expect(database.daos.photo.count).toHaveBeenCalledExactlyOnceWith({
      AlbumPhoto: { some: { albumId: 'album001' } },
    });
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

  it.each([
    { photosCount: 1234, albumsCount: 125 },
    { photosCount: 0, albumsCount: 0 },
  ])('returns full totals in paginated list responses: %j', async (totals) => {
    vi.mocked(database.daos.photo.count).mockResolvedValue(totals.photosCount);
    vi.mocked(database.daos.album.count).mockResolvedValue(totals.albumsCount);
    vi.mocked(database.daos.photo.list).mockResolvedValue([]);
    vi.mocked(database.daos.album.list).mockResolvedValue([]);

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
