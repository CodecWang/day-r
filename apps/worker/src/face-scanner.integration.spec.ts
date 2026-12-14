import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { expect, it, vi } from 'vitest';

import { PrismaClient } from '@day-r/db';

import { createFaceScanner } from './face-scanner.ts';
import { hashFile, type WorkerLogger } from './image.ts';
import { createWorkerRepository } from './repository.ts';

vi.mock('./face-engine.ts', () => ({
  openFaceEngine: async () => ({ detect: async () => [], close: async () => {} }),
}));

const url = process.env['WORKER_PEOPLE_TEST_DATABASE_URL'];
it.skipIf(!url)(
  'tracks a separate face task per ingestion, not per idle poll or metadata update',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('/worker_people_test')) {
      throw new Error('Use a disposable worker_people_test database');
    }
    const db = new PrismaClient({ adapter: new PrismaMariaDb(url) });
    const repository = createWorkerRepository(db);
    const root = await mkdtemp(join(process.cwd(), '.face-task-'));
    const path = join(root, 'sample.jpg');
    const logger = { warn: vi.fn<WorkerLogger['warn']>(), error: vi.fn<WorkerLogger['error']>() };
    const scan = createFaceScanner(
      db,
      { appDataRoot: join(root, 'data'), storageDirs: [root] },
      logger,
      () => false,
    );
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
            birthTime: new Date(),
            modifiedTime: new Date(),
            PhotoFile: { create: { filePath: path } },
          },
        });
        await ingest('scan0002', 'scan');
        expect(await tasks()).toMatchObject([{ status: 'pending' }]);
        await scan();
        await ingest('upload01', 'upload');
        await scan();
        await scan();
        expect(await tasks()).toMatchObject([
          { status: 'completed', total: 1, processed: 1, skipped: 1 },
          { status: 'completed', total: 0, processed: 0 },
        ]);
        await db.faceScan.deleteMany();
        await rm(path);
        await scan();
        expect(logger.warn).toHaveBeenCalledWith(
          expect.any(AggregateError),
          'Face analysis failed for photo001',
        );
        expect((await tasks()).at(-1)).toMatchObject({ status: 'failed', processed: 1, failed: 1 });
      } finally {
        await db.photo.deleteMany({ where: { photoId: 'photo001' } });
        await db.faceIndex.deleteMany();
        await db.queueTask.deleteMany();
      }
    } finally {
      await db.$disconnect();
      await rm(root, { recursive: true, force: true });
    }
  },
);
