import { afterAll, afterEach, aroundEach, describe, expect, it, vi } from 'vitest';

import {
  createLibrary,
  pruneOrphanPhotos,
  createPrismaClient,
  withLibrary,
  type Prisma,
} from '../src/index.js';

const client = createPrismaClient('postgresql://unused@localhost/unused');
const date = new Date('2026-12-11T00:00:00Z');
const photo = {
  id: 1,
  photoId: 'photo001',
  hash: '0'.repeat(32),
  ratio: 1,
  blurHash: '',
  libraryId: 1,
  trashedAt: null,
  trashedById: null,
  previewVersion: 0,
  previewRequestedAt: null,
  width: null,
  height: null,
  fileSize: null,
  timelineAt: date,
  timelineLocal: date,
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

function stored(path: string, id = 1) {
  return {
    id,
    libraryId: 1,
    path,
    enabled: true,
    revision: 1,
    lastScannedAt: null,
    lastScannedRevision: null,
    createdAt: date,
    updatedAt: date,
    Exclusions: [],
  };
}

describe('library index cleanup', () => {
  aroundEach((run) => withLibrary(1, run));
  it('allows an external root above another library’s managed source but not a normal source', async () => {
    transaction();
    const managedPath = '/photos/.dayr-private/family-1234abcd';
    const other = { ...stored(managedPath, 2), Library: { managedPath } };
    const input = { path: '/photos', enabled: true, exclusions: [] };
    const rows = vi
      .spyOn(client.contentSource, 'findMany')
      .mockResolvedValueOnce([other])
      .mockResolvedValue([]);
    const create = vi.spyOn(client.contentSource, 'create').mockResolvedValue(stored('/photos'));
    const library = createLibrary(client);
    await library.configureSources([input]);
    const normal = { ...other, path: '/photos/trip' };
    rows.mockResolvedValueOnce([normal]);
    await expect(library.configureSources([input])).rejects.toThrow('overlaps');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('does not replace the managed source when its parent becomes a source', async () => {
    transaction();
    const managedPath = '/photos/.dayr-private/family-1234abcd';
    const managed = { ...stored(managedPath), Library: { managedPath } };
    vi.spyOn(client.contentSource, 'findMany')
      .mockResolvedValueOnce([])
      .mockResolvedValue([managed]);
    await expect(
      createLibrary(client).configureSources([{ path: '/photos', enabled: true, exclusions: [] }]),
    ).rejects.toThrow('Managed storage');
  });

  it('queues preview paths, clears covers and removes only photos with no file references', async () => {
    vi.spyOn(client.photo, 'findMany').mockResolvedValueOnce([photo]).mockResolvedValue([]);
    const clear = vi.spyOn(client.album, 'updateMany').mockResolvedValue({ count: 1 });
    const remove = vi.spyOn(client.photo, 'deleteMany').mockResolvedValue({ count: 1 });
    const result = await pruneOrphanPhotos(client, ['photo001']);
    expect(result).toEqual({ removed: 1, thumbnails: ['hash/sm.avif'] });
    expect(clear).toHaveBeenCalledWith({
      where: { libraryId: 1, coverId: { in: ['photo001'] } },
      data: { coverId: null },
    });
    expect(remove).toHaveBeenCalledWith({
      where: {
        libraryId: 1,
        trashedAt: null,
        photoId: { in: ['photo001'] },
        PhotoFile: { none: {} },
      },
    });
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(remove.mock.invocationCallOrder[0]);
  });

  it('preserves indexed descendants when a parent source replaces a child', async () => {
    transaction();
    const child = stored('/photos/child');
    const parent = stored('/photos', 2);
    vi.spyOn(client.contentSource, 'findMany')
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([child])
      .mockResolvedValue([child, parent]);
    vi.spyOn(client.contentSource, 'create').mockResolvedValue(parent);
    const move = vi.spyOn(client, '$executeRaw').mockResolvedValue(1);
    const remove = vi.spyOn(client.contentSource, 'deleteMany').mockResolvedValue({ count: 1 });
    vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);
    await createLibrary(client).configureSources([
      { path: parent.path, enabled: true, exclusions: [] },
    ]);
    expect(move).toHaveBeenCalledWith(expect.anything(), 2, 'child/', '', 1, '', '');
    expect(move.mock.invocationCallOrder[0]).toBeLessThan(remove.mock.invocationCallOrder[0]);
  });

  it('detaches removed-source paths but does not erase references in another source', async () => {
    transaction();
    const kept = stored('/b', 2);
    vi.spyOn(client.contentSource, 'findMany')
      .mockResolvedValueOnce([])
      .mockResolvedValue([stored('/a'), kept]);
    const remove = vi.spyOn(client.contentSource, 'deleteMany').mockResolvedValue({ count: 1 });
    vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);
    const library = createLibrary(client);
    await library.configureSources([{ ...kept, exclusions: [] }]);
    expect(remove).toHaveBeenCalledExactlyOnceWith({ where: { id: { in: [1] } } });
    expect(await library.pending()).toEqual([]);
  });

  it('refuses writes after a source is removed', async () => {
    vi.spyOn(client.contentSource, 'findMany').mockResolvedValue([]);
    await expect(
      createLibrary(client).assertSources(['/a'], [{ id: 1, revision: 1 }]),
    ).rejects.toThrow('Content source changed');
  });

  it('records each successfully reconciled revision with a shared scan timestamp', async () => {
    transaction();
    const first = stored('/a');
    const second = { ...stored('/b', 2), revision: 3 };
    vi.spyOn(client.contentSource, 'findMany').mockResolvedValue([first, second]);
    vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);
    const update = vi.spyOn(client.contentSource, 'update').mockResolvedValue(first);
    await createLibrary(client).reconcile(['/a', '/b'], [], [first, second]);
    const scanned = update.mock.calls[0][0].data.lastScannedAt;
    expect(scanned).toBeInstanceOf(Date);
    expect(update.mock.calls.map(([args]) => args.data)).toEqual([
      { lastScannedAt: scanned, lastScannedRevision: 1 },
      { lastScannedAt: scanned, lastScannedRevision: 3 },
    ]);
  });

  it('refuses stale reconciliation after a change or removal and re-addition', async () => {
    vi.spyOn(client.contentSource, 'findMany').mockResolvedValue([stored('/a')]);
    const library = createLibrary(client);
    for (const version of [
      { id: 1, revision: 2 },
      { id: 2, revision: 1 },
    ]) {
      await expect(library.reconcile(['/a'], ['/a/a.jpg'], [version])).rejects.toThrow(
        'Content source changed',
      );
    }
  });

  it('does not prune files or photos when disabling or excluding directories', async () => {
    transaction();
    const row = stored('/a');
    vi.spyOn(client.contentSource, 'findMany').mockResolvedValueOnce([]).mockResolvedValue([row]);
    const change = vi.spyOn(client.contentSource, 'update').mockResolvedValue(row);
    const remove = vi.spyOn(client.contentSource, 'deleteMany');
    const prune = vi.spyOn(client.photo, 'findMany');
    await createLibrary(client).configureSources([
      { ...row, enabled: false, exclusions: ['temp'] },
    ]);
    expect(change).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ revision: { increment: 1 }, enabled: false }),
      }),
    );
    expect(remove).not.toHaveBeenCalled();
    expect(prune).not.toHaveBeenCalled();
  });

  it('does not reclaim indexed previews when the source-update transaction fails', async () => {
    transaction();
    vi.spyOn(client.contentSource, 'findMany').mockResolvedValue([stored('/a')]);
    vi.spyOn(client.contentSource, 'deleteMany').mockResolvedValue({ count: 1 });
    vi.spyOn(client.photo, 'findMany').mockResolvedValueOnce([photo]).mockResolvedValue([]);
    vi.spyOn(client.album, 'updateMany').mockResolvedValue({ count: 1 });
    vi.spyOn(client.photo, 'deleteMany').mockRejectedValue(new Error('Photo deletion failed'));
    const library = createLibrary(client);
    await expect(library.configureSources([])).rejects.toThrow('Photo deletion failed');
    expect(await library.pending()).toEqual([]);
  });
});
