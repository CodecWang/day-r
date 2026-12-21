import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import { libraryId, type PrismaClient } from '@day-r/db';

import { dedupMedia, dedupOptions } from './dedup-media.ts';
import type { WorkerLogger } from './image.ts';
import type { WorkerRepository } from './repository.ts';

let root: string;
beforeEach(async () => {
  root = join(await realpath(process.cwd()), `.dedup-test-${randomUUID()}`);
  await mkdir(root);
});
afterEach(async () => {
  vi.resetAllMocks();
  await rm(root, { recursive: true, force: true });
});

async function setup() {
  const path = join(root, 'photos');
  const data = join(root, 'data');
  await mkdir(path);
  const filePath = join(path, 'original.jpg');
  const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: 'red' } })
    .jpeg()
    .toBuffer();
  await writeFile(filePath, bytes);
  const stat = await lstat(filePath, { bigint: true });
  const source = { id: 5, path, enabled: true, revision: 3, exclusions: [] as string[] };
  const copy = {
    id: 12,
    sourceId: source.id,
    filePath,
    relativePath: 'original.jpg',
    indexedSize: stat.size,
    indexedMtimeNs: stat.mtimeNs,
  };
  const hash = createHash('md5').update(bytes).digest('hex');
  const assetId = createHash('sha256').update(bytes).digest('hex');
  const photo = { id: 17, libraryId: 2, photoId: 'photo017', hash };
  const db = {
    photo: { findMany: vi.fn<() => Promise<(typeof photo)[]>>().mockResolvedValue([photo]) },
    photoFile: {
      findMany: vi.fn<() => Promise<(typeof copy)[]>>().mockResolvedValue([copy]),
      findFirst: vi.fn<() => Promise<{ id: number } | null>>().mockResolvedValue({ id: copy.id }),
    },
  };
  let locked = false;
  const publish = vi.fn<WorkerRepository['library']['rememberPreviews']>(async () => {
    expect(locked).toBe(true);
  });
  const repo = {
    library: {
      withAssetLock: vi.fn<WorkerRepository['library']['withAssetLock']>(async (_id, work) =>
        work(),
      ),
      rememberPreviews: publish,
      sources: vi.fn<() => Promise<(typeof source)[]>>(async () => {
        expect(libraryId()).toBe(photo.libraryId);
        return [source];
      }),
      assertSources: vi.fn<() => Promise<(typeof source)[]>>().mockResolvedValue([source]),
      exclusive: vi.fn<WorkerRepository['library']['exclusive']>(async (run) => {
        locked = true;
        try {
          return await run();
        } finally {
          locked = false;
        }
      }),
      pending: vi.fn<WorkerRepository['library']['pending']>().mockResolvedValue([]),
      referenced: vi.fn<WorkerRepository['library']['referenced']>().mockResolvedValue(false),
      completeDeletion: vi.fn<WorkerRepository['library']['completeDeletion']>(),
    },
    findAsset: vi.fn<WorkerRepository['findAsset']>().mockResolvedValue(null),
    savePreviews: vi.fn<WorkerRepository['savePreviews']>(async () => {
      expect(locked).toBe(true);
      expect(publish).toHaveBeenCalledOnce();
      return true;
    }),
  };
  const logger = { warn: vi.fn<WorkerLogger['warn']>(), error: vi.fn<WorkerLogger['error']>() };
  const run = (...args: string[]) =>
    dedupMedia(
      db as unknown as PrismaClient,
      repo as unknown as WorkerRepository,
      { appDataRoot: data, storageDirs: [path] },
      dedupOptions(args),
      logger,
    );
  return { photo, db, repo, copy, source, run, logger, data, publish, assetId };
}

it('defaults to a read-only, cursor-bounded pass over active, unlinked photos', async () => {
  const { run, db, repo } = await setup();
  expect(await run('--after', '9', '--limit', '1')).toMatchObject({
    verified: 1,
    after: 17,
    done: false,
  });
  expect(db.photo.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { assetId: null, trashedAt: null, id: { gt: 9 } },
      orderBy: { id: 'asc' },
      take: 1,
    }),
  );
  expect(repo.library.withAssetLock).not.toHaveBeenCalled();
  expect(repo.library.exclusive).not.toHaveBeenCalled();
  expect(() => dedupOptions(['--apply=false'])).toThrow(/--apply/);
  expect(() => dedupOptions(['--limit', '1001'])).toThrow(ZodError);
});

it('tries another copy, verifies both digests and cleans only unreferenced legacy previews', async () => {
  const { run, db, photo, repo, copy, data, assetId } = await setup();
  db.photoFile.findMany.mockResolvedValueOnce([
    { ...copy, id: 10, filePath: join(root, 'photos', 'lost'), relativePath: 'lost' },
    copy,
  ]);
  const directory = createHash('md5').update(`2:${photo.hash}`).digest('hex');
  const previews = join(data, 'thumbnails');
  await mkdir(join(previews, directory), { recursive: true });
  const obsolete = `${directory}/sm-0123456789abcdef.avif`;
  const shared = `${directory}/md-0123456789abcdef.avif`;
  const unrelated = `${directory}/other.jpg`;
  const files = [shared, obsolete, unrelated];
  for (const file of files) await writeFile(join(previews, file), 'preview');
  repo.library.pending.mockResolvedValue(
    files.map((filePath, id) => ({ id, filePath, kind: 'thumbnail', createdAt: new Date() })),
  );
  repo.library.referenced.mockResolvedValueOnce(true);
  expect(await run('--apply')).toMatchObject({ updated: 1, failed: 0, cleanupFailed: 0 });
  expect(repo.library.withAssetLock).toHaveBeenCalledWith(assetId, expect.any(Function));
  expect(repo.findAsset).toHaveBeenCalledWith(assetId);
  expect(repo.savePreviews).toHaveBeenCalledWith(
    photo.photoId,
    expect.objectContaining({ assetId, hash: photo.hash }),
  );
  expect(db.photoFile.findFirst).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        ...copy,
        missingSince: null,
        Photo: { ...photo, assetId: null, trashedAt: null },
      }),
    }),
  );
  await expect(lstat(join(previews, obsolete))).rejects.toMatchObject({ code: 'ENOENT' });
  for (const file of [shared, unrelated])
    expect((await lstat(join(previews, file))).isFile()).toBe(true);
  db.photo.findMany.mockResolvedValueOnce([]);
  expect(await run('--apply')).toMatchObject({ updated: 0, done: true });
  expect(repo.savePreviews).toHaveBeenCalledOnce();
});

it.each(['excluded', 'changed', 'symlink', 'mismatched path', 'stale stamp'])(
  'rejects %s originals',
  async (reason) => {
    const { run, source, photo, copy, logger, repo } = await setup();
    if (reason === 'excluded') source.exclusions.push(copy.relativePath);
    if (reason === 'changed') photo.hash = '0'.repeat(32);
    if (reason === 'mismatched path') copy.relativePath = 'elsewhere.jpg';
    if (reason === 'stale stamp') copy.indexedSize++;
    if (reason === 'symlink') {
      await rename(copy.filePath, join(root, 'outside'));
      await symlink(join(root, 'outside'), copy.filePath);
    }
    expect(await run('--apply')).toMatchObject({ skipped: 1, updated: 0 });
    expect(logger.warn).toHaveBeenCalled();
    expect(repo.library.withAssetLock).not.toHaveBeenCalled();
  },
);

it.each(['row', 'file', 'source'])(
  'rechecks the %s under the lock before publishing',
  async (target) => {
    const { run, db, copy, publish, repo } = await setup();
    repo.library.exclusive.mockImplementationOnce(async (work) => {
      if (target === 'file') await writeFile(copy.filePath, 'other');
      else if (target === 'source') {
        await rename(join(root, 'photos'), join(root, 'old'));
        await mkdir(join(root, 'photos'));
        await rename(join(root, 'old', copy.relativePath), copy.filePath);
      } else db.photoFile.findFirst.mockResolvedValueOnce(null);
      return work();
    });
    expect(await run('--apply')).toMatchObject({ skipped: 1, updated: 0 });
    expect(repo.library.exclusive).toHaveBeenCalledOnce();
    expect(publish).not.toHaveBeenCalled();
    expect(repo.savePreviews).not.toHaveBeenCalled();
  },
);
