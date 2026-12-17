import { randomBytes } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { z } from 'zod';

import {
  fileScope,
  libraryId,
  readSources,
  SourceChangedError,
  withLibrary,
  type Prisma,
  type PrismaClient,
} from '@day-r/db';
import { resolveStorageDirectory, type StorageConfig } from '@day-r/queue';

import type { FaceProfile } from './face-engine-models.ts';
import type { DetectedFace } from './face-engine.ts';
import { FaceGroups } from './face-groups.ts';
import { hashFile, type WorkerLogger } from './image.ts';

const id = () => randomBytes(6).toString('base64url');
const points = z.array(z.number()).length(10);
const modelName = z.enum(['standard', 'light', 'buffalo_m']);

async function loadGroups(db: PrismaClient, model: FaceProfile, visible: Prisma.PhotoWhereInput) {
  const groups = new FaceGroups(model);
  let cursor = '';
  for (;;) {
    const page = await db.faceEmbedding.findMany({
      where: {
        model,
        faceId: { gt: cursor },
        Face: {
          Person: { indexId: libraryId() },
          quality: { gte: groups.referenceQuality },
          Photo: visible,
        },
      },
      select: { faceId: true, vector: true, Face: { select: { personId: true, quality: true } } },
      orderBy: { faceId: 'asc' },
      take: 1000,
    });
    for (const { Face, vector, faceId } of page) {
      groups.add(Face.personId, {
        quality: Face.quality,
        vector: new Float32Array(Uint8Array.from(vector).buffer),
      });
      cursor = faceId;
    }
    if (page.length < 1000) return groups;
  }
}

async function sourceFile(config: StorageConfig, files: { filePath: string }[], hash: string) {
  const errors = [];
  for (const { filePath } of files) {
    try {
      const directory = await resolveStorageDirectory(config, dirname(filePath));
      const path = join(directory, basename(filePath));
      if (!(await lstat(path)).isFile() || (await hashFile(path)) !== hash)
        throw new Error('Source changed since indexing');
      return path;
    } catch (error) {
      errors.push(error);
    }
  }
  throw new AggregateError(errors, 'No readable copy of the indexed photo');
}

export function createFaceScanner(
  db: PrismaClient,
  config: StorageConfig,
  logger: WorkerLogger,
  stopping: () => boolean,
  publish?: () => Promise<void>,
) {
  return (indexId: number) => withLibrary(indexId, () => scan(indexId));

  async function scan(indexId: number) {
    const scope = { libraryId: indexId };
    const state = await db.faceIndex.findUnique({ where: { id: indexId } });
    if (!state || state.error || (!state.enabled && !state.uninstall)) return;
    const where = { id: indexId, revision: state.revision };
    const model = modelName.parse(state.model);
    const sources = (await readSources(db)).filter((source) => source.enabled);
    const files = fileScope(sources);
    const visible = { ...scope, trashedAt: null, PhotoFile: { some: files } };
    const versions = sources.map(({ id, revision }) => ({ id, revision }));
    async function checkSources(client: Prisma.TransactionClient) {
      const count = await client.contentSource.count({
        where: { ...scope, enabled: true, OR: versions },
      });
      if (count !== versions.length) throw new SourceChangedError('Content source changed');
    }
    const pending = { ...visible, FaceScan: { none: { model } } };
    const switching = state.active !== null && state.active !== model;
    const backlog = switching
      ? {
          ...visible,
          FaceScan: { none: { model }, some: { model: state.active ?? model, failed: false } },
        }
      : pending;
    const type = 'face-recognition';
    let installed = false;
    let taskId: string | undefined;
    let lastEvent = 0;
    try {
      if (state.uninstall) {
        const { uninstallFaceModels } = await import('./face-engine.ts');
        const shared = await db.faceIndex.findFirst({
          where: {
            id: { not: indexId },
            OR: [{ enabled: true }, { standard: true }, { light: true }, { buffalo_m: true }],
          },
          select: { id: true },
        });
        if (!shared) await uninstallFaceModels(config.appDataRoot);
        await db.faceIndex.updateMany({
          where,
          data: {
            uninstall: false,
            busy: false,
            standard: false,
            light: false,
            buffalo_m: false,
          },
        });
        return;
      }
      const task = await db.$transaction(async (tx) => {
        const lock = await tx.$queryRaw<
          { revision: number }[]
        >`SELECT revision FROM FaceIndex WHERE id=${indexId} FOR UPDATE`;
        if (lock[0]?.revision !== state.revision) return;
        const current = await tx.queueTask.findFirst({
          where: { ...scope, type, status: { in: ['pending', 'running'] } },
          orderBy: { id: 'asc' },
        });
        // Polling resumes explicit work; changing visibility alone must not enqueue it.
        if (!current && !state.busy) return;
        const remaining = await tx.photo.count({ where: backlog });
        const total = (current?.processed ?? 0) + remaining;
        const data = { status: 'running', total, updatedAt: new Date() };
        if (!remaining && !state.busy && current) {
          await tx.queueTask.update({
            where: { ...scope, id: current.id },
            data: { ...data, status: 'completed' },
          });
          return;
        }
        return current
          ? tx.queueTask.update({ where: { ...scope, id: current.id }, data })
          : tx.queueTask.create({ data: { ...scope, ...data, type, taskId: id() } });
      });
      if (!task) return;
      taskId = task.taskId;
      await publish?.();
      const { openFaceEngine } = await import('./face-engine.ts');
      const engine = await openFaceEngine(config.appDataRoot, model, state.download);
      installed = true;
      try {
        const started = await db.faceIndex.updateMany({
          where,
          data: {
            [model]: true,
            download: false,
            busy: true,
            active: state.active ?? model,
          },
        });
        if (!started.count) return;
        // Finish re-embedding existing faces before classifying newly imported photos.
        let groups: FaceGroups | undefined;
        let cursor = 0;
        while (!stopping() && task.processed < task.total) {
          const photos = await db.photo.findMany({
            where: { ...backlog, id: { gt: cursor } },
            orderBy: { id: 'asc' },
            take: Math.min(32, task.total - task.processed),
            select: {
              id: true,
              photoId: true,
              hash: true,
              PhotoFile: { where: files, select: { filePath: true } },
              Face: { where: { Person: { indexId } }, orderBy: { faceId: 'asc' } },
            },
          });
          if (!photos.length) break;
          for (const photo of photos) {
            if (stopping()) return;
            await checkSources(db);
            cursor = photo.id;
            const photoId = photo.photoId;
            const existing = photo.Face.map((face) => ({
              ...face,
              landmarks: points.parse(face.landmarks),
            }));
            let faces: DetectedFace[] | undefined;
            if (switching && !existing.length) {
              // Only the two YuNet profiles can switch without a reset.
              faces = [];
            } else {
              try {
                const path = await sourceFile(config, photo.PhotoFile, photo.hash);
                faces = await engine.detect(path, existing.length ? existing : undefined);
              } catch (error) {
                logger.warn(error, `Face analysis failed for ${photoId}`);
              }
            }
            if (faces?.length && !existing.length) groups ??= await loadGroups(db, model, visible);
            const index = groups;
            const detected = faces;
            const current = await db.$transaction(async (tx) => {
              // Serialize with manual edits, disable and clear; discard stale inference results.
              const lock = await tx.$queryRaw<
                { revision: number }[]
              >`SELECT revision FROM FaceIndex WHERE id=${indexId} FOR UPDATE`;
              if (lock[0]?.revision !== state.revision) return false;
              await checkSources(tx);
              if (
                !(await tx.photo.findUnique({
                  where: { id: photo.id, hash: photo.hash, ...visible },
                  select: { id: true },
                }))
              )
                return true;
              const occupied = new Set<string>();
              for (const [i, { vector, ...box }] of (detected ?? []).entries()) {
                const faceId = existing[i]?.faceId ?? id();
                if (!existing[i]) {
                  const sample = { vector, quality: box.quality };
                  const match = index?.match(sample, occupied);
                  const personId = match ?? id();
                  if (!match) await tx.person.create({ data: { indexId, personId } });
                  await tx.face.create({ data: { ...box, faceId, personId, photoId } });
                  occupied.add(personId);
                  index?.add(personId, sample);
                }
                const bytes = new Uint8Array(Float32Array.from(vector).buffer);
                await tx.faceEmbedding.upsert({
                  where: {
                    faceId_model: { faceId, model },
                    Face: { Person: { indexId }, Photo: scope },
                  },
                  create: { faceId, model, vector: bytes },
                  update: { vector: bytes },
                });
              }
              await tx.faceScan.create({
                data: {
                  photoId,
                  model,
                  failed: !detected,
                  empty: detected?.length === 0,
                },
              });
              task.processed++;
              if (!detected) task.failed++;
              else if (!detected.length) task.skipped++;
              else task.success++;
              await tx.queueTask.update({
                where: { ...scope, id: task.id },
                data: {
                  processed: task.processed,
                  failed: task.failed,
                  ...(!detected && task.failed === 1 && { errorCode: 'faces', errorItem: photoId }),
                  success: task.success,
                  skipped: task.skipped,
                  updatedAt: new Date(),
                },
              });
              return true;
            });
            if (!current) return;
            if (Date.now() - lastEvent >= 750) {
              lastEvent = Date.now();
              await publish?.();
            }
          }
        }
        if (stopping()) return;
        await db.$transaction(
          async (tx) => {
            await checkSources(tx);
            const failed =
              switching &&
              (await tx.faceScan.findFirst({ where: { model, failed: true, Photo: visible } }));
            const more =
              switching && !!(await tx.photo.findFirst({ where: pending, select: { id: true } }));
            const updated = await tx.faceIndex.updateMany({
              where,
              data: failed
                ? {
                    busy: false,
                    download: false,
                    error: 'Some photos could not be re-indexed. Check sources and retry.',
                  }
                : { busy: more, active: model },
            });
            if (!updated.count) return;
            const status =
              failed || (task.failed && task.failed === task.processed)
                ? 'failed'
                : task.failed
                  ? 'partial'
                  : 'completed';
            await tx.queueTask.update({
              where: { ...scope, id: task.id },
              data: { status, total: task.processed, updatedAt: new Date() },
            });
            if (failed) {
              await tx.queueTask.updateMany({
                where: { ...scope, type, status: 'pending' },
                data: { status: 'cancelled', updatedAt: new Date() },
              });
              return;
            }
            await tx.faceEmbedding.deleteMany({
              where: { model: { not: model }, Face: { Person: { indexId }, Photo: visible } },
            });
            await tx.faceScan.deleteMany({ where: { model: { not: model }, Photo: visible } });
          },
          { timeout: 60000 },
        );
      } finally {
        await engine.close();
      }
    } catch (error) {
      if (error instanceof SourceChangedError && taskId) {
        await db.$transaction([
          db.faceIndex.updateMany({ where, data: { busy: false } }),
          db.queueTask.updateMany({
            where: { ...scope, taskId, status: 'running' },
            data: { status: 'cancelled', updatedAt: new Date() },
          }),
        ]);
        return;
      }
      await db.$transaction(async (tx) => {
        const updated = await tx.faceIndex.updateMany({
          where,
          data: {
            busy: false,
            download: false,
            ...(!installed && !state.uninstall && { [model]: false }),
            error: error instanceof Error ? error.message.slice(0, 300) : 'Face indexing failed',
          },
        });
        if (updated.count)
          await tx.queueTask.updateMany({
            where: { ...scope, type, status: { in: ['running', 'pending'] } },
            data: {
              status: 'failed',
              errorCode: 'faceEngine',
              errorItem: null,
              updatedAt: new Date(),
            },
          });
      });
      throw error;
    } finally {
      if (taskId || state.busy) await publish?.();
    }
  }
}
