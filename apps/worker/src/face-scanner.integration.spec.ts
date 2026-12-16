import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { aroundEach, expect, it, vi } from 'vitest';

import { PrismaClient, withLibrary } from '@day-r/db';

import { createFaceScanner } from './face-scanner.ts';
import { hashFile, type WorkerLogger } from './image.ts';
import { createWorkerRepository } from './repository.ts';

const detect = vi.hoisted(() => vi.fn<() => Promise<[]>>(async () => []));
aroundEach((run) => withLibrary(1, run));
const uninstall = vi.hoisted(() => vi.fn<() => Promise<void>>());
vi.mock('./face-engine.ts', () => ({
  openFaceEngine: async () => ({ detect, close: async () => {} }),
  uninstallFaceModels: uninstall,
}));

it('retains shared model files when another library still uses them', async () => {
  const updateMany = vi.fn<PrismaClient['faceIndex']['updateMany']>();
  const findFirst = vi
    .fn<() => Promise<{ id: number } | null>>()
    .mockResolvedValueOnce({ id: 1 })
    .mockResolvedValueOnce(null);
  const db = {
    contentSource: { findMany: async () => [] },
    faceIndex: {
      findUnique: async () => ({ model: 'standard', uninstall: true, revision: 3 }),
      findFirst,
      updateMany,
    },
  };
  const scan = createFaceScanner(
    db as unknown as PrismaClient,
    { appDataRoot: '/data', storageDirs: ['/photos'] },
    { warn: vi.fn<WorkerLogger['warn']>(), error: vi.fn<WorkerLogger['error']>() },
    () => false,
  );
  await scan(2);
  expect(uninstall).not.toHaveBeenCalled();
  expect(updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: 2, revision: 3 },
    }),
  );
  await scan(1);
  expect(uninstall).toHaveBeenCalledOnce();
});

const url = process.env['WORKER_PEOPLE_TEST_DATABASE_URL'];
it.skipIf(!url)(
  'only schedules recognition for visible photos missing a model result',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('/worker_people_test')) {
      throw new Error('Use a disposable worker_people_test database');
    }
    const db = new PrismaClient({ adapter: new PrismaMariaDb(url) });
    const repository = createWorkerRepository(db);
    const root = await mkdtemp(join(process.cwd(), '.face-task-'));
    const path = join(root, 'sample.jpg');
    const logger = { warn: vi.fn<WorkerLogger['warn']>(), error: vi.fn<WorkerLogger['error']>() };
    const scanLibrary = createFaceScanner(
      db,
      { appDataRoot: join(root, 'data'), storageDirs: [root] },
      logger,
      () => false,
    );
    const scan = () => scanLibrary(1);
    const tasks = () =>
      db.queueTask.findMany({ where: { type: 'face-recognition' }, orderBy: { id: 'asc' } });
    async function ingest(taskId: string, type: string) {
      await db.queueTask.create({ data: { taskId, type, status: 'running' } });
      await repository.updateTask(taskId, { status: 'completed' });
      await repository.updateTask(taskId, { status: 'completed' });
    }
    try {
      expect(await db.queueTask.count()).toBe(0);
      expect(await db.faceIndex.count()).toBe(0);
      expect(await db.photo.count()).toBe(0);
      await db.library.upsert({
        where: { id: 1 },
        create: { id: 1, name: 'Test library' },
        update: {},
      });
      const other = await db.library.create({ data: { name: 'Other library' } });
      const source = await db.contentSource.create({
        data: { path: root, Exclusions: { create: { relativePath: 'temp' } } },
      });
      try {
        await ingest('scan0001', 'scan');
        expect(await tasks()).toHaveLength(0);
        await db.faceIndex.create({ data: { id: 1, enabled: true } });
        await ingest('meta0001', 'metadata-refresh');
        expect(await tasks()).toHaveLength(0);
        await writeFile(path, 'sample');
        await db.photo.create({
          data: {
            photoId: 'photo001',
            hash: await hashFile(path),
            ratio: 1,
            blurHash: '',
            timelineAt: new Date(),
            timelineLocal: new Date(),
            modifiedTime: new Date(),
            PhotoFile: {
              create: [
                {
                  sourceId: source.id,
                  filePath: path,
                  fileName: 'sample.jpg',
                  relativePath: 'sample.jpg',
                },
                {
                  sourceId: source.id,
                  filePath: join(root, 'temp', 'other.jpg'),
                  fileName: 'other.jpg',
                  relativePath: 'temp/other.jpg',
                },
              ],
            },
          },
        });
        await db.contentSource.update({
          where: { id: source.id },
          data: { enabled: false, revision: { increment: 1 } },
        });
        await ingest('hidden01', 'scan');
        await scan();
        expect(await tasks()).toHaveLength(0);
        await db.contentSource.update({
          where: { id: source.id },
          data: { enabled: true, revision: { increment: 1 } },
        });
        const where = { photoId: 'photo001' };
        await db.photo.update({ where, data: { trashedAt: new Date() } });
        await ingest('trash001', 'scan');
        await scan();
        expect(await tasks()).toHaveLength(0);
        expect(await repository.metadataCandidates([source.id])).toEqual([]);
        expect(await repository.previewCandidates([source.id], true)).toEqual([]);
        expect(await repository.photoState(await hashFile(path))).toBe('trashed');
        await db.photo.update({ where, data: { trashedAt: null } });
        expect(await repository.metadataCandidates([source.id])).toMatchObject([
          { PhotoFile: [{ filePath: path }] },
        ]);
        await ingest('scan0002', 'scan');
        expect((await tasks()).at(-1)).toMatchObject({ status: 'pending' });
        await db.faceIndex.create({ data: { id: other.id, enabled: true } });
        await withLibrary(other.id, async () => {
          expect(await repository.findTask('scan0002', 'scan')).toBeNull();
          expect(await repository.photoState(await hashFile(path))).toBe('new');
          expect(await repository.filesWithin(source.id)).toEqual([]);
          expect(await repository.metadataCandidates([source.id])).toEqual([]);
        });
        await scanLibrary(other.id);
        expect((await tasks()).at(-1)).toMatchObject({ status: 'pending', libraryId: 1 });
        expect(detect).not.toHaveBeenCalled();
        await scan();
        await ingest('upload01', 'upload');
        await scan();
        await scan();
        expect(await tasks()).toMatchObject([
          { status: 'completed', total: 1, processed: 1, skipped: 1 },
        ]);
        await db.faceScan.deleteMany();
        detect.mockImplementationOnce(async () => {
          await db.contentSource.update({
            where: { id: source.id },
            data: { revision: { increment: 1 } },
          });
          return [];
        });
        await ingest('scan0004', 'scan');
        await scan();
        await scan();
        expect((await tasks()).at(-1)).toMatchObject({ status: 'cancelled', processed: 0 });
        expect(await db.faceScan.count()).toBe(0);
        await rm(path);
        await ingest('scan0003', 'scan');
        await scan();
        expect(logger.warn).toHaveBeenCalledWith(
          expect.any(AggregateError),
          'Face analysis failed for photo001',
        );
        expect((await tasks()).at(-1)).toMatchObject({ status: 'failed', processed: 1, failed: 1 });
      } finally {
        await db.photo.deleteMany({ where: { photoId: 'photo001' } });
        await db.contentSource.delete({ where: { id: source.id } });
        await db.faceIndex.deleteMany();
        await db.queueTask.deleteMany();
        await db.library.delete({ where: { id: other.id } });
      }
    } finally {
      await db.$disconnect();
      await rm(root, { recursive: true, force: true });
    }
  },
);
