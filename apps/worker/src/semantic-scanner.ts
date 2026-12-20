import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import {
  activeSemanticTasks,
  newSemanticTask,
  pendingSemanticPhotos,
  SEMANTIC_MODEL,
  withLibrary,
  type PrismaClient,
  type Prisma,
} from '@day-r/db';
import { containsPath, getAppDataPaths, resolveWithin, semanticFiles } from '@day-r/queue';

import type { WorkerLogger } from './image.ts';
import {
  createSemanticEngine,
  installSemanticModel,
  verifySemanticModel,
} from './semantic-engine.ts';

const modelBytes = Object.values(semanticFiles).reduce((total, [bytes]) => total + bytes, 0);
const batchSize = 32;

export function createSemanticScanner(
  db: PrismaClient,
  root: string,
  logger: WorkerLogger,
  stopping: () => boolean,
  publish?: () => Promise<void>,
) {
  const models = join(root, 'models');
  const { thumbnails } = getAppDataPaths(root);
  const verified = new Map<number, number>();
  return (id: number) =>
    withLibrary(id, async () => {
      const state = await db.semanticIndex.findUnique({ where: { id } });
      if (!state || (!state.enabled && state.downloadBytes === null) || state.paused || state.error)
        return;
      const where = { id, revision: state.revision };
      const ingesting = () =>
        db.queueTask.findFirst({
          where: { libraryId: id, type: { in: ['scan', 'upload'] }, status: 'running' },
          select: { id: true },
        });
      async function currentRevision(tx: Prisma.TransactionClient) {
        const [lock] = await tx.$queryRaw<
          { revision: number }[]
        >`SELECT revision FROM "SemanticIndex" WHERE id=${id} FOR UPDATE`;
        return lock?.revision === where.revision;
      }
      if (stopping() || (await ingesting())) return;
      let engine: Awaited<ReturnType<typeof createSemanticEngine>> | undefined;
      let error: 'index' | 'model' | 'download' = 'index';
      let lastEvent = 0;
      let notify = false;
      try {
        const downloading = state.downloadBytes !== null;
        const pending = await pendingSemanticPhotos(db);
        const remaining = await db.photo.count({ where: pending });
        if (!downloading && !remaining && verified.get(id) !== state.revision) {
          // Recheck local files on restart even if every photo already has an embedding.
          error = 'model';
          await verifySemanticModel(models);
          verified.set(id, state.revision);
          error = 'index';
        }
        const task = await db.$transaction(async (tx) => {
          if (!(await currentRevision(tx))) return;
          const active = await tx.queueTask.findFirst({ where: activeSemanticTasks() });
          if (!active && !downloading && !remaining) return;
          const data = {
            status: 'running',
            phase: downloading ? 'downloading' : 'indexing',
            total: downloading ? modelBytes : (active?.processed ?? 0) + remaining,
            updatedAt: new Date(),
          };
          return active
            ? tx.queueTask.update({ where: { libraryId: id, id: active.id }, data })
            : tx.queueTask.create({ data: { ...newSemanticTask(downloading), ...data } });
        });
        if (!task) return;
        notify = true;
        const taskWhere = { libraryId: id, id: task.id };
        await publish?.();
        if (downloading) {
          error = 'download';
          await installSemanticModel(models, async (downloadBytes) => {
            if (stopping()) throw new Error('Worker stopping');
            await db.$transaction(async (tx) => {
              const updated = await tx.semanticIndex.updateMany({ where, data: { downloadBytes } });
              if (!updated.count) throw new Error('Model download cancelled');
              await tx.queueTask.update({
                where: taskWhere,
                data: { processed: downloadBytes, updatedAt: new Date() },
              });
            });
            await publish?.();
          });
          error = 'model';
          const installed = await db.$transaction(async (tx) => {
            const updated = await tx.semanticIndex.updateMany({
              where,
              data: { enabled: true, downloadBytes: null },
            });
            if (!updated.count) return false;
            await tx.queueTask.update({
              where: taskWhere,
              data: { phase: 'indexing', processed: 0, total: remaining, updatedAt: new Date() },
            });
            return true;
          });
          if (!installed) return;
          task.processed = 0;
          verified.set(id, state.revision);
          await publish?.();
        } else if (verified.get(id) !== state.revision) {
          error = 'model';
          await verifySemanticModel(models);
          verified.set(id, state.revision);
        }
        error = 'index';
        let cursor = 0;
        while (remaining && !stopping()) {
          // Yield between bounded batches; reconciliation resumes the same task.
          if (await ingesting()) return;
          const photos = await db.photo.findMany({
            where: {
              ...pending,
              id: { gt: cursor },
            },
            orderBy: { id: 'asc' },
            take: batchSize,
            select: {
              id: true,
              photoId: true,
              Thumbnail: {
                where: { type: 'sm', format: 'avif' },
                select: { filePath: true },
                take: 1,
              },
            },
          });
          if (!photos.length) break;
          error = 'model';
          engine ??= await createSemanticEngine(models, 'image');
          error = 'index';
          const previews = await realpath(thumbnails);
          const rows: Prisma.PhotoEmbeddingCreateManyInput[] = [];
          for (const photo of photos) {
            if (stopping()) return;
            cursor = photo.id;
            let vector: Uint8Array<ArrayBuffer> | null = null;
            try {
              const file = photo.Thumbnail[0]?.filePath;
              if (!file) throw new Error('Missing small preview');
              const path = await realpath(resolveWithin(previews, file));
              if (!containsPath(previews, path))
                throw new Error('Preview outside thumbnail directory');
              vector = await engine.image(path);
            } catch (cause) {
              logger.warn(cause, `Semantic indexing failed for ${photo.photoId}`);
            }
            rows.push({ photoId: photo.photoId, model: SEMANTIC_MODEL, vector });
          }
          const committed = await db.$transaction(async (tx) => {
            // Serialize with pause/reset; never resurrect a cleared index.
            if (!(await currentRevision(tx))) return false;
            const current = await tx.photo.findMany({
              where: { ...pending, photoId: { in: rows.map((row) => row.photoId) } },
              select: { photoId: true },
            });
            const ids = current.map((photo) => photo.photoId);
            await tx.photoEmbedding.deleteMany({
              where: { photoId: { in: ids }, model: { not: SEMANTIC_MODEL } },
            });
            const data = rows.filter((row) => ids.includes(row.photoId));
            if (!data.length) return true;
            await tx.photoEmbedding.createMany({ data });
            const failed = data.filter((row) => !row.vector);
            task.processed += data.length;
            task.success += data.length - failed.length;
            task.failed += failed.length;
            await tx.queueTask.update({
              where: taskWhere,
              data: {
                processed: task.processed,
                success: task.success,
                failed: task.failed,
                ...(failed.length &&
                  task.failed === failed.length && {
                    errorCode: 'semanticPreview',
                    errorItem: failed[0].photoId,
                  }),
                updatedAt: new Date(),
              },
            });
            return true;
          });
          if (!committed) return;
          if (photos.length < batchSize) break;
          if (Date.now() - lastEvent >= 750) {
            lastEvent = Date.now();
            await publish?.();
          }
        }
        if (stopping()) return;
        const status = !task.failed ? 'completed' : task.success ? 'partial' : 'failed';
        await db.queueTask.updateMany({
          where: { ...taskWhere, status: 'running' },
          data: { status, total: task.processed, updatedAt: new Date() },
        });
      } catch (cause) {
        if (stopping()) return;
        const updated = await db.$transaction(async (tx) => {
          const result = await tx.semanticIndex.updateMany({
            where,
            data: { error, downloadBytes: null },
          });
          if (!result.count) return false;
          const codes = {
            download: 'semanticDownload',
            model: 'semanticModel',
            index: 'semanticIndex',
          };
          const data = {
            status: 'failed',
            errorCode: codes[error],
            errorItem: null,
            updatedAt: new Date(),
          };
          const failed = await tx.queueTask.updateMany({ where: activeSemanticTasks(), data });
          if (!failed.count)
            await tx.queueTask.create({
              data: { ...newSemanticTask(error === 'download'), ...data },
            });
          return true;
        });
        if (!updated) return;
        notify = true;
        throw cause;
      } finally {
        if (notify) await publish?.();
        await engine?.release();
      }
    });
}
