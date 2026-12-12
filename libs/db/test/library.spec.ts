import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createLibrary, pruneOrphanPhotos, PrismaClient, type Prisma } from '../src/index.js';

const client = new PrismaClient({
  adapter: new PrismaMariaDb({ host: 'localhost', user: 'unused', database: 'unused' }),
});
const date = new Date('2026-12-11T00:00:00Z');
const photo = {
  id: 1,
  photoId: 'photo001',
  hash: '0'.repeat(32),
  ratio: 1,
  blurHash: '',
  rating: null,
  birthTime: date,
  modifiedTime: date,
  createdAt: date,
  updatedAt: date,
  Thumbnail: [{ filePath: 'hash/sm.avif' }],
};

afterEach(() => vi.restoreAllMocks());
afterAll(() => client.$disconnect());

function transaction() {
  vi.spyOn(client, '$transaction').mockImplementation(
    async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) => work(client),
  );
}

describe('library index cleanup', () => {
  it('queues preview paths, clears covers and removes only photos with no file references', async () => {
    vi.spyOn(client.photo, 'findMany').mockResolvedValueOnce([photo]).mockResolvedValue([]);
    const clear = vi.spyOn(client.album, 'updateMany').mockResolvedValue({ count: 1 });
    const remove = vi.spyOn(client.photo, 'deleteMany').mockResolvedValue({ count: 1 });
    const result = await pruneOrphanPhotos(client, ['photo001']);
    expect(result).toEqual({ removed: 1, thumbnails: ['hash/sm.avif'] });
    expect(clear).toHaveBeenCalledWith({
      where: { coverId: { in: ['photo001'] } },
      data: { coverId: null },
    });
    expect(remove).toHaveBeenCalledWith({
      where: { photoId: { in: ['photo001'] }, PhotoFile: { none: {} } },
    });
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(remove.mock.invocationCallOrder[0]);
  });

  it('preserves indexed descendants when a parent source replaces a child', async () => {
    transaction();
    vi.spyOn(client.setting, 'findUnique').mockResolvedValue({
      id: 1,
      key: 'photoDirs',
      value: '["/photos/child"]',
      createdAt: date,
      updatedAt: date,
    });
    vi.spyOn(client.setting, 'upsert').mockResolvedValue({
      id: 1,
      key: 'photoDirs',
      value: '["/photos"]',
      createdAt: date,
      updatedAt: date,
    });
    vi.spyOn(client.photoFile, 'findMany').mockResolvedValue([
      {
        id: 1,
        photoId: 'photo001',
        filePath: '/mounted/child/photo.jpg',
        createdAt: date,
        updatedAt: date,
      },
    ]);
    const remove = vi.spyOn(client.photoFile, 'deleteMany').mockResolvedValue({ count: 0 });
    vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);
    await createLibrary(client).configureSources(
      [{ path: '/photos', runtimePath: '/mounted' }],
      { photoDirs: '["/photos"]' },
      (path) => path.replace('/photos', '/mounted'),
    );
    expect(remove).not.toHaveBeenCalled();
  });

  it('detaches removed-source paths but does not erase references in another source', async () => {
    transaction();
    vi.spyOn(client.setting, 'findUnique').mockResolvedValue({
      id: 1,
      key: 'photoDirs',
      value: '["/a","/b"]',
      createdAt: date,
      updatedAt: date,
    });
    vi.spyOn(client.setting, 'upsert').mockResolvedValue({
      id: 1,
      key: 'photoDirs',
      value: '["/b"]',
      createdAt: date,
      updatedAt: date,
    });
    vi.spyOn(client.photoFile, 'findMany').mockResolvedValue([
      {
        id: 10,
        photoId: 'photo001',
        filePath: '/a/photo.jpg',
        createdAt: date,
        updatedAt: date,
      },
    ]);
    const remove = vi.spyOn(client.photoFile, 'deleteMany').mockResolvedValue({ count: 1 });
    vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);
    const library = createLibrary(client);
    await library.configureSources(
      [{ path: '/b', runtimePath: '/b' }],
      { photoDirs: '["/b"]' },
      (path) => path,
    );
    expect(remove).toHaveBeenCalledExactlyOnceWith({ where: { id: { in: [10] } } });
    expect(await library.pending()).toEqual([]);
  });

  it('refuses writes after a source is removed, without introducing persistent source state', async () => {
    vi.spyOn(client.setting, 'findUnique').mockResolvedValue({
      id: 1,
      key: 'photoDirs',
      value: '[]',
      createdAt: date,
      updatedAt: date,
    });
    await expect(createLibrary(client).assertSources(['/a'])).rejects.toThrow(
      'Content source changed',
    );
  });

  it('does not reclaim indexed previews when the source-update transaction fails', async () => {
    transaction();
    vi.spyOn(client.setting, 'findUnique').mockResolvedValue({
      id: 1,
      key: 'photoDirs',
      value: '["/a"]',
      createdAt: date,
      updatedAt: date,
    });
    vi.spyOn(client.photoFile, 'findMany').mockResolvedValue([]);
    vi.spyOn(client.photo, 'findMany').mockResolvedValueOnce([photo]).mockResolvedValue([]);
    vi.spyOn(client.album, 'updateMany').mockResolvedValue({ count: 1 });
    vi.spyOn(client.photo, 'deleteMany').mockResolvedValue({ count: 1 });
    vi.spyOn(client.setting, 'upsert').mockRejectedValue(new Error('Settings write failed'));
    const library = createLibrary(client);
    await expect(library.configureSources([], { photoDirs: '[]' }, (path) => path)).rejects.toThrow(
      'Settings write failed',
    );
    expect(await library.pending()).toEqual([]);
  });
});
