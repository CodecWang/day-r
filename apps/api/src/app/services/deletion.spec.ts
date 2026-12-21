import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, expect, it, vi } from 'vitest';

import { withMember, type Library, type PrismaClient } from '@day-r/db';
import { PRIVATE_DIRECTORY, PRIVATE_MARKER, PRIVATE_MARKER_CONTENT } from '@day-r/queue';

import { NotFoundError } from '../http-errors.ts';
import { createDeletionService } from './deletion.ts';

const root = resolve(`.deletion-${randomUUID()}`);
const managedPath = join(root, PRIVATE_DIRECTORY, 'owner-aabbccdd');
const external = join(root, 'external');
const owner = { role: 'OWNER', libraryId: 2, userId: 3, systemAdmin: false, managedPath } as const;
const photoId = 'photo001';
const photo = { photoId, hash: 'hash', trashedAt: new Date() };

afterEach(() => rm(root, { recursive: true, force: true }));

it('counts retained preview references by library but indexed files once per installation path', async () => {
  const index = new DatabaseSync(':memory:');
  try {
    index.exec(`
      CREATE TABLE Photo (photoId TEXT, libraryId INTEGER);
      CREATE TABLE Thumbnail (photoId TEXT, filePath TEXT, size INTEGER);
      INSERT INTO Photo VALUES ('a', 2), ('b', 3), ('c', 3);
    `);
    const originals = { files: 2, bytes: 100, duplicates: 1, redundant: 50, movable: 0 };
    const db = {
      $queryRaw: async (sql: TemplateStringsArray, id: number) =>
        sql.join('').includes('"Thumbnail"') ? index.prepare(sql.join('?')).all(id) : [originals],
    };
    const service = createDeletionService(
      db as unknown as PrismaClient,
      { sources: async () => [] } as unknown as Library,
      { appDataRoot: root, storageDirs: [root] },
    );
    const summary = () =>
      withMember({ ...owner, systemAdmin: true }, () => service.storageSummary());
    expect((await summary()).previews).toEqual({
      libraryLogicalBytes: 0,
      installationLogicalBytes: 0,
      installationIndexedBytes: 0,
      installationSavedBytes: 0,
    });
    index.exec(`
      INSERT INTO Thumbnail VALUES
        ('a', 'shared', 10), ('a', 'small', 3), ('b', 'shared', 10), ('c', 'other', 10);
    `);
    expect(await summary()).toEqual({
      files: 2,
      bytes: 100,
      duplicateFiles: 1,
      duplicateBytes: 50,
      movableBytes: 0,
      previews: {
        libraryLogicalBytes: 13,
        installationLogicalBytes: 33,
        installationIndexedBytes: 23,
        installationSavedBytes: 10,
      },
    });
  } finally {
    index.close();
  }
});

async function setup() {
  await mkdir(managedPath, { recursive: true });
  await writeFile(join(dirname(managedPath), PRIVATE_MARKER), PRIVATE_MARKER_CONTENT);
  await mkdir(external);
  const relativePath = 'photo.jpg';
  await writeFile(join(managedPath, relativePath), 'original');
  const stat = await lstat(join(managedPath, relativePath), { bigint: true });
  const files = [managedPath, external].map((path, index) => ({
    id: index + 1,
    filePath: join(path, relativePath),
    relativePath,
    photoId,
    Photo: photo,
    sourceId: index + 1,
    Source: { libraryId: 2, path, revision: 1, enabled: true, Exclusions: [] },
    indexedSize: stat.size,
    indexedMtimeNs: stat.mtimeNs,
    missingSince: null,
  }));
  const jobs = files.map((file) => ({
    ...file,
    taskId: 'task',
    status: 'failed',
    error: null,
    purge: true,
    createdAt: new Date(),
    hash: photo.hash,
    fileId: file.id,
    revision: 1,
  }));
  const createMany = vi.fn<() => Promise<{ count: number }>>().mockResolvedValue({ count: 1 });
  const deleteMany = vi.fn<() => void>();
  const findMany = vi.fn<() => Promise<typeof files>>().mockResolvedValue(files);
  const db = {
    $queryRaw: async () => [photo],
    $transaction: (fn: (tx: unknown) => unknown) => fn(db),
    photoFile: { findMany, deleteMany },
    fileDeletion: { findFirst: async () => null, findMany: async () => jobs, createMany },
    contentSource: { findMany: async () => [] },
  };
  const library = { exclusive: (fn: () => unknown) => fn() };
  const service = createDeletionService(db as unknown as PrismaClient, library as Library, {
    appDataRoot: join(root, 'data'),
    storageDirs: [root],
  });
  return { service, createMany, deleteMany, files, findMany, jobs };
}

it.each(['selected', 'all'])(
  'purges only managed files (%s), even if an external copy is missing',
  async (mode) => {
    const { service, createMany, deleteMany } = await setup();
    const ids = mode === 'all' ? undefined : [photoId];
    await withMember(owner, async () => {
      const plan = await service.purgePreview(ids);
      expect(plan).toMatchObject({ eligible: 1, skipped: 1, restricted: true, orphaned: 0 });
      await service.purge(plan, async () => 0, ids);
      expect(deleteMany).not.toHaveBeenCalled();
      expect(createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({ fileId: 1 })] });
    });
  },
);

it('hides external paths, rejects mixed jobs atomically and allows the managed copy', async () => {
  const { service, createMany, files, findMany, jobs } = await setup();
  const request = {
    photoIds: [photoId],
    deleteFileIds: [1, 2],
    sourceVersions: [{ id: 1, revision: 1 }],
  };
  await withMember(owner, async () => {
    expect(await service.preview([photoId])).toMatchObject({
      retainedCopy: true,
      files: [{ id: 1, path: '/photo.jpg' }],
    });
    expect(await service.history()).toMatchObject({
      items: [{ files: [{ id: 1, path: '/photo.jpg' }] }],
    });
    await expect(service.moveCopies(request)).rejects.toThrow(NotFoundError);
    await expect(service.retry('task', [1, 2])).rejects.toThrow(NotFoundError);
    jobs[1].purge = false;
    await expect(service.retry('task', [1, 2])).rejects.toThrow(NotFoundError);
    expect(createMany).not.toHaveBeenCalled();
    findMany.mockResolvedValueOnce([files[0]]).mockResolvedValueOnce([files[1]]);
    await service.moveCopies({ ...request, deleteFileIds: [1] });
    jobs.pop();
    files.pop();
    await service.retry('task', [1]);
    expect(createMany).toHaveBeenCalledTimes(2);
  });
});

it('requires both the exact source and contained path, not just a managed library', async () => {
  const { service, files } = await setup();
  const admin = { ...owner, systemAdmin: true };
  expect((await withMember(admin, () => service.preview([photoId]))).files).toHaveLength(2);
  files[0].Source.path = root;
  files[1].Source.path = managedPath;
  expect((await withMember(owner, () => service.preview([photoId]))).files).toEqual([]);
  expect(await withMember(owner, () => service.purgePreview())).toMatchObject({
    eligible: 0,
    skipped: 2,
    orphaned: 0,
  });
});
