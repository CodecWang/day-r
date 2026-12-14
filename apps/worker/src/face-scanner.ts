import { randomBytes } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { z } from 'zod';

import type { PrismaClient } from '@day-r/db';
import { resolveStorageDirectory, type StorageConfig } from '@day-r/queue';

import type { DetectedFace } from './face-engine.ts';
import { FaceGroups } from './face-groups.ts';
import { hashFile, type WorkerLogger } from './image.ts';

const id = () => randomBytes(6).toString('base64url');
const points = z.array(z.number()).length(10);
const modelName = z.enum(['standard', 'light']);

async function loadGroups(db: PrismaClient, model: string) {
  const groups = new FaceGroups();
  let cursor = '';
  for (;;) {
    const page = await db.faceEmbedding.findMany({
      where: { model, faceId: { gt: cursor }, Face: { quality: { gte: 0.9 } } },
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
) {
  return async () => {
    const state = await db.faceIndex.findUnique({ where: { id: 1 } });
    if (!state || state.error || (!state.enabled && !state.uninstall)) return;
    const where = { id: 1, revision: state.revision };
    const model = modelName.parse(state.model);
    const pending = { FaceScan: { none: { model } } };
    const switching = state.active !== null && state.active !== model;
    const backlog = switching
      ? { FaceScan: { none: { model }, some: { model: state.active ?? model, failed: false } } }
      : pending;
    const type = 'face-recognition';
    let installed = false;
    try {
      if (state.uninstall) {
        const { uninstallFaceModels } = await import('./face-engine.ts');
        await uninstallFaceModels(config.appDataRoot);
        await db.faceIndex.updateMany({
          where,
          data: {
            uninstall: false,
            busy: false,
            standard: false,
            light: false,
          },
        });
        return;
      }
      const task = await db.$transaction(async (tx) => {
        const lock = await tx.$queryRaw<
          { revision: number }[]
        >`SELECT revision FROM FaceIndex WHERE id=1 FOR UPDATE`;
        if (lock[0]?.revision !== state.revision) return;
        const current = await tx.queueTask.findFirst({
          where: { type, status: { in: ['pending', 'running'] } },
          orderBy: { id: 'asc' },
        });
        if (!current && !state.busy) {
          const importing = await tx.queueTask.findFirst({
            where: { type: { in: ['scan', 'upload'] }, status: 'running' },
          });
          if (importing || !(await tx.photo.findFirst({ where: pending, select: { id: true } })))
            return;
        }
        const remaining = await tx.photo.count({ where: backlog });
        const total = (current?.processed ?? 0) + remaining;
        const data = { status: 'running', total, updatedAt: new Date() };
        if (!remaining && !state.busy && current) {
          await tx.queueTask.update({
            where: { id: current.id },
            data: { ...data, status: 'completed' },
          });
          return;
        }
        return current
          ? tx.queueTask.update({ where: { id: current.id }, data })
          : tx.queueTask.create({ data: { ...data, type, taskId: id() } });
      });
      if (!task) return;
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
              PhotoFile: { select: { filePath: true } },
              Face: { orderBy: { faceId: 'asc' } },
            },
          });
          if (!photos.length) break;
          for (const photo of photos) {
            if (stopping()) return;
            cursor = photo.id;
            const photoId = photo.photoId;
            const existing = photo.Face.map((face) => ({
              ...face,
              landmarks: points.parse(face.landmarks),
            }));
            let faces: DetectedFace[] | undefined;
            if (switching && !existing.length) {
              // Both profiles use the same detector, including its negative results.
              faces = [];
            } else {
              try {
                const path = await sourceFile(config, photo.PhotoFile, photo.hash);
                faces = await engine.detect(path, existing.length ? existing : undefined);
              } catch (error) {
                logger.warn(error, `Face analysis failed for ${photoId}`);
              }
            }
            if (faces?.length && !existing.length) groups ??= await loadGroups(db, model);
            const index = groups;
            const detected = faces;
            const current = await db.$transaction(async (tx) => {
              // Serialize with manual edits, disable and clear; discard stale inference results.
              const lock = await tx.$queryRaw<
                { revision: number }[]
              >`SELECT revision FROM FaceIndex WHERE id=1 FOR UPDATE`;
              if (lock[0]?.revision !== state.revision) return false;
              if (
                !(await tx.photo.findUnique({
                  where: { id: photo.id, hash: photo.hash },
                  select: { id: true },
                }))
              )
                return true;
              const occupied = new Set<string>();
              for (const [i, { vector, ...box }] of (detected ?? []).entries()) {
                const faceId = existing[i]?.faceId ?? id();
                if (!existing[i]) {
                  const match = box.quality >= 0.9 ? index?.match(vector, occupied) : undefined;
                  const personId = match ?? id();
                  if (!match) await tx.person.create({ data: { personId } });
                  await tx.face.create({ data: { ...box, faceId, personId, photoId } });
                  occupied.add(personId);
                  if (box.quality >= 0.9) index?.add(personId, { vector, quality: box.quality });
                }
                await tx.faceEmbedding.create({
                  data: {
                    faceId,
                    model,
                    vector: new Uint8Array(Float32Array.from(vector).buffer),
                  },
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
                where: { id: task.id },
                data: {
                  processed: task.processed,
                  failed: task.failed,
                  success: task.success,
                  skipped: task.skipped,
                  updatedAt: new Date(),
                },
              });
              return true;
            });
            if (!current) return;
          }
        }
        if (stopping()) return;
        await db.$transaction(
          async (tx) => {
            const failed =
              switching && (await tx.faceScan.findFirst({ where: { model, failed: true } }));
            const updated = await tx.faceIndex.updateMany({
              where,
              data: failed
                ? {
                    busy: false,
                    download: false,
                    error: 'Some photos could not be re-indexed. Check sources and retry.',
                  }
                : { busy: false, active: model },
            });
            if (!updated.count) return;
            const status =
              failed || (task.failed && task.failed === task.processed)
                ? 'failed'
                : task.failed
                  ? 'partial'
                  : 'completed';
            await tx.queueTask.update({
              where: { id: task.id },
              data: { status, total: task.processed, updatedAt: new Date() },
            });
            if (failed) {
              await tx.queueTask.updateMany({
                where: { type, status: 'pending' },
                data: { status: 'cancelled', updatedAt: new Date() },
              });
              return;
            }
            await tx.faceEmbedding.deleteMany({ where: { model: { not: model } } });
            await tx.faceScan.deleteMany({ where: { model: { not: model } } });
          },
          { timeout: 60000 },
        );
      } finally {
        await engine.close();
      }
    } catch (error) {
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
            where: { type, status: { in: ['running', 'pending'] } },
            data: { status: 'failed', updatedAt: new Date() },
          });
      });
      throw error;
    }
  };
}
