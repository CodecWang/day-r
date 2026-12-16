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
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PrismaClient } from '@day-r/db';

import { startDeletions } from './deletion.ts';

let root: string;
beforeEach(async () => {
  root = join(await realpath(process.cwd()), `.deletion-test-${randomUUID()}`);
  await mkdir(root);
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(root, { recursive: true, force: true });
});

async function setup() {
  const directory = join(root, 'photos');
  await mkdir(directory);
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
  const target = await indexed(9, 'original.jpg');
  const copy = await indexed(10, 'copy.jpg');
  const job = {
    ...target,
    id: 1,
    fileId: target.id,
    photoId: 'photo001',
    libraryId: 2,
    userId: 1,
    revision: 4,
    hash: createHash('md5').update('photo').digest('hex'),
    purge: true,
    status: 'pending',
  };
  const source = {
    id: 3,
    path: directory,
    libraryId: 2,
    enabled: true,
    revision: 4,
    allowFileDeletion: true,
    Exclusions: [] as { relativePath: string }[],
  };
  const owner = { role: 'OWNER', User: { systemAdmin: true } };
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<void>) => work(db),
    $queryRaw: vi
      .fn<() => Promise<{ photoId: string }[]>>()
      .mockResolvedValue([{ photoId: job.photoId }]),
    libraryMember: { findUnique: async () => owner },
    contentSource: {
      findMany: vi.fn<() => Promise<(typeof source)[]>>().mockResolvedValue([source]),
    },
    photoExclusion: {
      findUnique: vi
        .fn<() => Promise<{ hash: string } | null>>()
        .mockResolvedValue({ hash: job.hash }),
    },
    photo: { findUnique: async () => null },
    photoFile: {
      findUnique: vi.fn<() => Promise<{ id: number } | null>>().mockResolvedValue(null),
      findMany: async () => [target, copy],
      delete: vi.fn<() => void>(),
    },
    fileDeletion: {
      findMany: vi.fn<() => Promise<{ id: number }[]>>().mockResolvedValue([{ id: job.id }]),
      findUnique: async () => job,
      update: vi.fn<() => Promise<void>>(),
      updateMany: vi.fn<() => void>(),
    },
  };
  const storage = { storageDirs: [root], appDataRoot: join(root, 'data') };
  async function run() {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const worker = startDeletions(
      db as unknown as PrismaClient,
      {
        exclusive: (work) => work().finally(finish),
      },
      storage,
      vi.fn<(error: unknown) => void>(),
    );
    await done;
    await worker.close();
  }
  return { run, db, storage, source, owner, job, copy };
}

describe('disk deletion outbox', () => {
  it('purges only an excluded unreferenced original and records the outcome', async () => {
    const { run, job, db } = await setup();
    await run();
    await expect(lstat(job.filePath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(db.photoFile.delete).not.toHaveBeenCalled();
    expect(db.fileDeletion.update).toHaveBeenCalledWith({
      where: { id: job.id },
      data: { status: 'deleted', error: null },
    });
  });

  it('deletes only the selected index row after verifying a separate copy', async () => {
    const { run, job, db, copy } = await setup();
    job.purge = false;
    await run();
    await expect(lstat(job.filePath)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(copy.filePath, 'utf8')).toBe('photo');
    expect(db.photoFile.delete).toHaveBeenCalledExactlyOnceWith({ where: { id: job.fileId } });
  });

  it.each<[string, (fixture: Awaited<ReturnType<typeof setup>>) => unknown]>([
    ['lost admin', ({ owner }) => (owner.User.systemAdmin = false)],
    ['lost ownership', ({ owner }) => (owner.role = 'EDITOR')],
    ['revoked source', ({ source }) => (source.allowFileDeletion = false)],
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
    ['revoked exclusion', ({ db }) => db.photoExclusion.findUnique.mockResolvedValue(null)],
    ['new reference', ({ db }) => db.photoFile.findUnique.mockResolvedValue({ id: 100 })],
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
      ({ job, db }) => {
        job.purge = false;
        db.$queryRaw.mockResolvedValue([]);
      },
    ],
    [
      'unavailable remaining copy',
      async ({ job, copy }) => {
        job.purge = false;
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
    expect(fixture.db.fileDeletion.updateMany).toHaveBeenCalledWith({
      where: { id: fixture.job.id, status: 'pending' },
      data: { status: 'failed', error: expect.any(String) },
    });
  });

  it('does not retry a failure already processed by another worker', async () => {
    const { run, db, job } = await setup();
    job.status = 'failed';
    await run();
    expect(await readFile(job.filePath, 'utf8')).toBe('photo');
    expect(db.fileDeletion.updateMany).not.toHaveBeenCalled();
  });

  it('never overlaps polls and waits for a pending query on shutdown', async () => {
    const { db, storage } = await setup();
    vi.useFakeTimers();
    let release!: () => void;
    db.fileDeletion.findMany.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve([{ id: 1 }]);
      }),
    );
    const worker = startDeletions(
      db as unknown as PrismaClient,
      { exclusive: (work) => work() },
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
