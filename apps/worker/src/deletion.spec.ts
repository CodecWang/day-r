import { createHash, randomUUID } from 'node:crypto';
import {
  link,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLibrary, libraryId, type PrismaClient } from '@day-r/db';
import { PRIVATE_MARKER, PRIVATE_MARKER_CONTENT } from '@day-r/queue';

import { startDeletions } from './deletion.ts';

vi.mock(import('node:fs/promises'), async (original) => {
  const fs = await original();
  return { ...fs, rename: vi.fn<typeof rename>(fs.rename) };
});

let root: string;
beforeEach(async () => {
  root = join(await realpath(process.cwd()), `.deletion-test-${randomUUID()}`);
  await mkdir(root);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(rename).mockReset();
  await rm(root, { recursive: true, force: true });
});

async function setup(managed = false) {
  const directory = managed ? join(root, '.dayr-private', 'photos-1234abcd') : join(root, 'photos');
  await mkdir(join(directory, 'album'), { recursive: true });
  if (managed) await writeFile(join(dirname(directory), PRIVATE_MARKER), PRIVATE_MARKER_CONTENT);
  async function indexed(id: number, relativePath: string) {
    const filePath = join(directory, relativePath);
    await writeFile(filePath, 'photo');
    const stat = await lstat(filePath, { bigint: true });
    return {
      id,
      sourceId: 3,
      relativePath,
      filePath,
      indexedSize: stat.size,
      indexedMtimeNs: stat.mtimeNs,
    };
  }
  const target = await indexed(9, 'album/original.jpg');
  const copy = await indexed(10, 'copy.jpg');
  const job = {
    ...target,
    id: 1,
    taskId: String(randomUUID()),
    createdAt: new Date('2026-07-01T23:59:59Z'),
    fileId: target.id,
    photoId: 'photo001',
    libraryId: 2,
    userId: 1,
    revision: 4,
    hash: createHash('md5').update('photo').digest('hex'),
    purge: true,
    status: 'pending',
  };
  const trash = join(directory, '.dayr-trash');
  const movedPath = join(trash, '2026-07-01', job.taskId, String(job.id), job.relativePath);
  const source = {
    id: 3,
    path: directory,
    libraryId: 2,
    enabled: true,
    revision: 4,
    Exclusions: [] as { relativePath: string }[],
  };
  const owner = {
    role: 'OWNER',
    User: { systemAdmin: !managed },
    Library: { managedPath: managed ? directory : null },
  };
  const photo = { photoId: job.photoId, trashedAt: new Date() as Date | null };
  const commit = vi.fn<() => Promise<void>>();
  const db = {
    $transaction: async <T>(work: (tx: unknown) => Promise<T>) => {
      const result = await work(db);
      await commit();
      return result;
    },
    $queryRaw: vi.fn<() => Promise<(typeof photo)[]>>().mockResolvedValue([photo]),
    libraryMember: { findUnique: async () => owner },
    contentSource: {
      findMany: vi.fn<() => Promise<(typeof source)[]>>().mockResolvedValue([source]),
    },
    album: { updateMany: vi.fn<() => void>() },
    photo: {
      delete: vi.fn<() => Promise<{ Thumbnail: { filePath: string }[] }>>().mockResolvedValue({
        Thumbnail: [{ filePath: 'removed.jpg' }, { filePath: 'shared.jpg' }],
      }),
    },
    thumbnail: {
      count: async ({ where }: { where: { filePath: string } }) =>
        where.filePath === 'shared.jpg' ? 1 : 0,
    },
    photoFile: {
      findMany: async () => [target, copy],
      delete: vi.fn<() => void>(),
      count: vi.fn<() => Promise<number>>().mockResolvedValue(1),
    },
    fileDeletion: {
      findMany: vi.fn<() => Promise<{ id: number }[]>>().mockResolvedValue([{ id: job.id }]),
      findUnique: async () => job,
      update: vi.fn<() => Promise<void>>(),
      updateMany: vi.fn<() => void>(),
    },
  };
  const storage = { storageDirs: [root], appDataRoot: join(root, 'data') };
  const previews = join(storage.appDataRoot, 'thumbnails');
  await mkdir(previews, { recursive: true });
  const library = createLibrary(db as unknown as PrismaClient);
  const remember = vi.spyOn(library, 'rememberThumbnails');
  async function run() {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let locked = false;
    library.exclusive = async (work) => {
      if (locked) return work();
      locked = true;
      try {
        return await work();
      } finally {
        locked = false;
        finish();
      }
    };
    const worker = startDeletions(
      db as unknown as PrismaClient,
      library,
      storage,
      vi.fn<(error: unknown) => void>(),
    );
    await done;
    await worker.close();
  }
  return {
    run,
    db,
    storage,
    source,
    owner,
    job,
    copy,
    target,
    trash,
    movedPath,
    photo,
    commit,
    library,
    remember,
    previews,
  };
}

describe('disk deletion outbox', () => {
  it('allows a non-admin owner to purge only their exact managed source under a shared mount', async () => {
    const { run, db, source, movedPath } = await setup(true);
    db.contentSource.findMany.mockResolvedValue([
      source,
      { ...source, id: 4, libraryId: 4, path: root },
    ]);
    await run();
    expect(await readFile(movedPath, 'utf8')).toBe('photo');
  });

  it('rechecks the managed source assignment before moving a file', async () => {
    const { run, owner, job } = await setup(true);
    owner.Library.managedPath = join(root, '.dayr-private', 'other-1234abcd');
    await run();
    expect(await readFile(job.filePath, 'utf8')).toBe('photo');
    expect(rename).not.toHaveBeenCalled();
  });

  it('detaches only the moved path and preserves metadata while references remain', async () => {
    const { run, job, db, movedPath, remember } = await setup();
    const original = await lstat(job.filePath);
    await run();
    await expect(lstat(job.filePath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await lstat(movedPath)).toMatchObject({ ino: original.ino, dev: original.dev });
    expect(await readFile(movedPath, 'utf8')).toBe('photo');
    expect(db.photoFile.delete).toHaveBeenCalledExactlyOnceWith({ where: { id: job.fileId } });
    expect(rename).toHaveBeenCalledBefore(db.photoFile.delete);
    expect(db.photoFile.count).toHaveBeenCalledWith({ where: { photoId: job.photoId } });
    expect(db.album.updateMany).not.toHaveBeenCalled();
    expect(db.photo.delete).not.toHaveBeenCalled();
    expect(remember).not.toHaveBeenCalled();
    expect(db.fileDeletion.update).toHaveBeenCalledWith({
      where: { id: job.id },
      data: { status: 'moved', movedPath, error: null },
    });
  });

  it('clears covers and cleans only unreferenced thumbnails after the final move commits', async () => {
    const { run, job, db, previews, commit, remember, library } = await setup();
    db.photoFile.count.mockResolvedValue(0);
    for (const file of ['removed.jpg', 'shared.jpg', 'other.jpg'])
      await writeFile(join(previews, file), 'preview');
    const pending = library.pending;
    library.pending = async () => {
      expect(libraryId()).toBe(job.libraryId);
      return pending();
    };
    await run();
    expect(db.photoFile.delete).toHaveBeenCalledBefore(db.album.updateMany);
    expect(db.album.updateMany).toHaveBeenCalledWith({
      where: { libraryId: job.libraryId, coverId: job.photoId },
      data: { coverId: null },
    });
    expect(db.album.updateMany).toHaveBeenCalledBefore(db.photo.delete);
    expect(commit).toHaveBeenCalledBefore(remember);
    await expect(lstat(join(previews, 'removed.jpg'))).rejects.toMatchObject({ code: 'ENOENT' });
    for (const file of ['shared.jpg', 'other.jpg'])
      expect(await readFile(join(previews, file), 'utf8')).toBe('preview');
  });

  it('deletes only the selected index row after verifying a separate copy', async () => {
    const { run, job, db, copy, movedPath, photo } = await setup();
    job.purge = false;
    photo.trashedAt = null;
    await run();
    await expect(lstat(job.filePath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(copy.filePath, 'utf8')).toBe('photo');
    expect(await readFile(movedPath, 'utf8')).toBe('photo');
    expect(db.photo.delete).not.toHaveBeenCalled();
    expect(db.photoFile.delete).toHaveBeenCalledExactlyOnceWith({ where: { id: job.fileId } });
  });

  it('reconciles a verified move if the transaction failed to commit', async () => {
    const { run, db, job, movedPath, commit, remember } = await setup();
    db.photoFile.count.mockResolvedValue(0);
    commit.mockRejectedValueOnce(new Error('commit failed'));
    await run();
    expect(remember).not.toHaveBeenCalled();
    expect(db.fileDeletion.updateMany).not.toHaveBeenCalled();
    expect(await readFile(movedPath, 'utf8')).toBe('photo');
    db.fileDeletion.update.mockClear();
    await run();
    expect(remember).toHaveBeenCalledOnce();
    expect(rename).toHaveBeenCalledOnce();
    expect(db.fileDeletion.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: job.id },
      data: { status: 'moved', movedPath, error: null },
    });
    expect(db.fileDeletion.updateMany).not.toHaveBeenCalled();
  });

  it('does not reconcile a changed file at the expected destination', async () => {
    const { run, db, job, movedPath } = await setup();
    await mkdir(dirname(movedPath), { recursive: true });
    await rename(job.filePath, movedPath);
    job.hash = '0'.repeat(32);
    await run();
    expect(db.fileDeletion.updateMany).toHaveBeenCalledOnce();
    expect(db.photoFile.delete).not.toHaveBeenCalled();
  });

  it('never overwrites a destination that appears during verification', async () => {
    const { run, db, job, movedPath } = await setup();
    db.fileDeletion.update.mockImplementation(() => writeFile(movedPath, 'existing'));
    await run();
    expect(await readFile(job.filePath, 'utf8')).toBe('photo');
    expect(await readFile(movedPath, 'utf8')).toBe('existing');
    expect(db.fileDeletion.updateMany).toHaveBeenCalledOnce();
  });

  it.each<[string, (fixture: Awaited<ReturnType<typeof setup>>) => unknown]>([
    ['lost admin', ({ owner }) => (owner.User.systemAdmin = false)],
    ['lost ownership', ({ owner }) => (owner.role = 'EDITOR')],
    ['paused source', ({ source }) => (source.enabled = false)],
    ['changed source', ({ source }) => source.revision++],
    [
      'excluded path',
      ({ source, job }) => source.Exclusions.push({ relativePath: job.relativePath }),
    ],
    ['noncanonical path', ({ job }) => (job.relativePath = `../photos/${job.relativePath}`)],
    ['protected data', ({ storage, source }) => (storage.appDataRoot = source.path)],
    [
      'overlapping library',
      ({ db, source }) =>
        db.contentSource.findMany.mockResolvedValue([
          source,
          { ...source, id: 4, libraryId: 4, path: root },
        ]),
    ],
    ['missing photo or changed hash', ({ db }) => db.$queryRaw.mockResolvedValue([])],
    ['restored photo', ({ photo }) => (photo.trashedAt = null)],
    ['changed path', ({ target, copy }) => (target.filePath = copy.filePath)],
    ['invalid task id', ({ job }) => (job.taskId = '../escape')],
    ['redirected trash', ({ trash }) => symlink(root, trash)],
    [
      'redirected date',
      async ({ trash }) => {
        await mkdir(trash);
        await symlink(root, join(trash, '2026-07-01'));
      },
    ],
    ['existing job directory', ({ movedPath }) => mkdir(dirname(movedPath), { recursive: true })],
    [
      'cross-device move',
      () => vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error(), { code: 'EXDEV' })),
    ],
    [
      'expired transaction',
      ({ db }) =>
        db.fileDeletion.update.mockImplementation(async () => {
          vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 60_001);
        }),
    ],
    ['new reference', ({ target }) => (target.id = 100)],
    ['changed stamp', ({ job }) => job.indexedMtimeNs++],
    ['wrong content', ({ job }) => (job.hash = '0'.repeat(32))],
    ['hardlink', ({ job }) => link(job.filePath, join(root, 'linked.jpg'))],
    [
      'symlink directory',
      async ({ source }) => {
        await rename(source.path, join(root, 'other'));
        await symlink(join(root, 'other'), source.path);
      },
    ],
    [
      'trashed photo',
      ({ job }) => {
        job.purge = false;
      },
    ],
    [
      'unavailable remaining copy',
      async ({ job, copy, photo }) => {
        job.purge = false;
        photo.trashedAt = null;
        await rm(copy.filePath);
      },
    ],
    [
      'replacement after verification',
      ({ job, db }) =>
        db.fileDeletion.update.mockImplementation(async () => {
          await rename(job.filePath, join(root, 'moved.jpg'));
          await writeFile(job.filePath, 'photo');
        }),
    ],
  ])('fails closed on %s', async (_reason, change) => {
    const fixture = await setup();
    await change(fixture);
    await fixture.run();
    expect(await readFile(fixture.job.filePath, 'utf8')).toBe('photo');
    expect(fixture.db.photoFile.delete).not.toHaveBeenCalled();
    expect(fixture.db.album.updateMany).not.toHaveBeenCalled();
    expect(fixture.db.photo.delete).not.toHaveBeenCalled();
    expect(fixture.db.fileDeletion.updateMany).toHaveBeenCalledWith({
      where: { id: fixture.job.id, status: 'pending' },
      data: { status: 'failed', error: expect.any(String) },
    });
  });

  it.each(['failed', 'deleted', 'moved'])('does not retry an already %s job', async (status) => {
    const { run, db, job } = await setup();
    job.status = status;
    await run();
    expect(await readFile(job.filePath, 'utf8')).toBe('photo');
    expect(db.fileDeletion.updateMany).not.toHaveBeenCalled();
  });

  it('never overlaps polls and waits for a pending query on shutdown', async () => {
    const { db, storage, library } = await setup();
    vi.useFakeTimers();
    let release!: () => void;
    db.fileDeletion.findMany.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve([{ id: 1 }]);
      }),
    );
    const worker = startDeletions(
      db as unknown as PrismaClient,
      library,
      storage,
      vi.fn<(error: unknown) => void>(),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    const stopped = vi.fn<() => void>();
    const closing = worker.close().then(stopped);
    await vi.advanceTimersByTimeAsync(1);
    expect(stopped).not.toHaveBeenCalled();
    release();
    await closing;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.fileDeletion.findMany).toHaveBeenCalledOnce();
    expect(db.fileDeletion.update).not.toHaveBeenCalled();
  });
});
