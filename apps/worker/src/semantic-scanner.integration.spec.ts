import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { expect, it, vi } from 'vitest';

import { createPrismaClient, deleteFailedEmbeddings, SEMANTIC_MODEL, withLibrary } from '@day-r/db';

import type { WorkerLogger } from './image.ts';
import { createSemanticScanner } from './semantic-scanner.ts';

const image = vi.hoisted(() => vi.fn<(path: string) => Promise<Float32Array>>());
const install = vi.hoisted(() =>
  vi.fn<(root: string, progress: (bytes: number) => Promise<void>) => Promise<void>>(),
);
vi.mock('./semantic-engine.ts', () => ({
  installSemanticModel: install,
  verifySemanticModel: async () => {},
  createSemanticEngine: async () => ({ image, release: async () => {} }),
}));

const url = process.env['SEMANTIC_TEST_DATABASE_URL'];
it.skipIf(!url)(
  'discards in-flight results after reset and persists only new visible previews',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('/semantic_test')) {
      throw new Error('Use a disposable semantic_test database');
    }
    const db = createPrismaClient(url);
    const root = await mkdtemp(join(process.cwd(), 'semantic-worker-'));
    const { id } = await db.library.create({ data: { name: 'Scanner test' } });
    const scope = { libraryId: id, type: 'semantic-index' };
    const history = () => db.queueTask.findMany({ where: scope, orderBy: { id: 'asc' } });
    const publish = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const scan = createSemanticScanner(
      db,
      root,
      {
        warn: vi.fn<WorkerLogger['warn']>(),
        error: vi.fn<WorkerLogger['error']>(),
      },
      () => false,
      publish,
    );
    try {
      await mkdir(join(root, 'thumbnails'));
      await writeFile(join(root, 'thumbnails', 'sm.avif'), 'mock');
      await db.semanticIndex.create({ data: { id, downloadBytes: 0 } });
      install.mockRejectedValueOnce(new Error('Network unavailable'));
      await expect(scan(id)).rejects.toThrow('Network unavailable');
      expect(await db.semanticIndex.findUnique({ where: { id } })).toMatchObject({
        enabled: false,
        downloadBytes: null,
        error: 'download',
      });
      await scan(id);
      expect(install).toHaveBeenCalledTimes(1);
      expect(await history()).toMatchObject([{ status: 'failed', errorCode: 'semanticDownload' }]);
      await db.semanticIndex.update({
        where: { id },
        data: { error: null, downloadBytes: 0, revision: { increment: 1 } },
      });
      install.mockImplementationOnce(async (_, progress) => {
        await progress(1024);
        expect((await history()).at(-1)).toMatchObject({
          status: 'running',
          phase: 'downloading',
          processed: 1024,
        });
        await db.semanticIndex.update({
          where: { id },
          data: { downloadBytes: null, revision: { increment: 1 } },
        });
        await db.queueTask.updateMany({
          where: { ...scope, status: 'running' },
          data: { status: 'cancelled' },
        });
      });
      await scan(id);
      expect(await db.semanticIndex.findUnique({ where: { id } })).toMatchObject({
        enabled: false,
      });
      await db.semanticIndex.update({
        where: { id },
        data: { downloadBytes: 0, revision: { increment: 1 } },
      });
      await scan(id);
      expect(await db.semanticIndex.findUnique({ where: { id } })).toMatchObject({
        enabled: true,
        downloadBytes: null,
      });
      expect((await history()).at(-1)).toMatchObject({ status: 'completed', processed: 0 });
      const { id: sourceId } = await db.contentSource.create({
        data: { libraryId: id, path: root },
      });
      for (const photoId of ['scan0001', 'scan0002', 'scan0003']) {
        await db.photo.create({
          data: {
            libraryId: id,
            photoId,
            hash: photoId.padEnd(32, '0'),
            ratio: 1,
            blurHash: '',
            modifiedTime: new Date(),
            timelineAt: new Date(),
            timelineLocal: new Date(),
            trashedAt: photoId === 'scan0003' ? new Date() : null,
            PhotoFile: {
              create: {
                sourceId,
                fileName: photoId,
                filePath: join(root, photoId),
                relativePath: photoId,
              },
            },
            Thumbnail: {
              create: {
                type: 'sm',
                filePath: photoId === 'scan0002' ? 'missing.avif' : 'sm.avif',
                size: 4,
                width: 1,
                height: 1,
                format: 'avif',
              },
            },
          },
        });
      }
      const where = { Photo: { libraryId: id } };
      await db.queueTask.create({
        data: { libraryId: id, taskId: 'busy0001', type: 'scan', status: 'running' },
      });
      await scan(id);
      expect(await history()).toHaveLength(3);
      await db.queueTask.delete({ where: { taskId: 'busy0001', libraryId: id } });
      const vector = new Float32Array(1024).fill(1 / 32);
      image.mockResolvedValue(vector).mockImplementationOnce(async () => {
        await db.semanticIndex.update({
          where: { id },
          data: { enabled: false, revision: { increment: 1 } },
        });
        return vector;
      });
      await scan(id);
      expect(await db.photoEmbedding.count({ where })).toBe(0);
      const interrupted = (await history()).at(-1);
      expect(interrupted).toMatchObject({ status: 'running', total: 2, processed: 0 });
      await db.semanticIndex.update({
        where: { id },
        data: { enabled: true, revision: { increment: 1 } },
      });
      await scan(id);
      publish.mockClear();
      await scan(id);
      expect(publish).not.toHaveBeenCalled();
      expect(await history()).toHaveLength(4);
      expect((await history()).at(-1)).toMatchObject({
        taskId: interrupted?.taskId,
        status: 'partial',
        total: 2,
        processed: 2,
        success: 1,
        failed: 1,
        errorCode: 'semanticPreview',
        errorItem: 'scan0002',
      });
      expect(image).toHaveBeenCalledTimes(2);
      expect(await db.photoEmbedding.count({ where: { ...where, model: SEMANTIC_MODEL } })).toBe(2);
      expect(
        await db.$queryRaw`SELECT "photoId" FROM "PhotoEmbedding"
        WHERE "photoId" IN ('scan0001','scan0002') AND vector IS NULL`,
      ).toEqual([{ photoId: 'scan0002' }]);
      await db.photo.update({
        where: { photoId: 'scan0003', libraryId: id },
        data: { trashedAt: null },
      });
      await scan(id);
      expect((await history()).at(-1)).toMatchObject({
        status: 'completed',
        processed: 1,
        total: 1,
        success: 1,
      });
      expect(image).toHaveBeenCalledTimes(3);
      await withLibrary(id, () => deleteFailedEmbeddings(db));
      await scan(id);
      expect((await history()).at(-1)).toMatchObject({
        status: 'failed',
        total: 1,
        failed: 1,
        errorItem: 'scan0002',
      });
    } finally {
      await db.queueTask.deleteMany({ where: { libraryId: id } });
      await db.photo.deleteMany({ where: { libraryId: id } });
      await db.contentSource.deleteMany({ where: { libraryId: id } });
      await db.semanticIndex.deleteMany({ where: { id } });
      await db.library.delete({ where: { id } });
      await db.$disconnect();
      await rm(root, { recursive: true });
    }
  },
);
