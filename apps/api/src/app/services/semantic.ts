import { setImmediate } from 'node:timers/promises';

import {
  activeSemanticTasks,
  libraryId,
  newSemanticTask,
  pendingSemanticPhotos,
  SEMANTIC_MODEL,
  visiblePhotos,
  type Prisma,
  type PrismaClient,
} from '@day-r/db';
import { semanticStatusSchema, type SemanticAction } from '@day-r/dto';

import { BadRequestError, ServiceUnavailableError } from '../http-errors.ts';
import { semanticMatches } from './semantic-relevance.ts';

export function similarity(query: Float32Array, packed: Uint8Array) {
  if (packed.byteLength !== 1028 || query.length !== 1024)
    throw new Error('Invalid CLIP dimensions');
  const scale = new DataView(packed.buffer, packed.byteOffset, 4).getFloat32(0, true);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Invalid CLIP scale');
  const values = new Int8Array(packed.buffer, packed.byteOffset + 4, 1024);
  let sum = 0;
  for (let i = 0; i < 1024; i++) sum += values[i] * query[i];
  return sum * scale;
}

export function createSemanticService(
  db: PrismaClient,
  encode: (q: string) => Promise<Float32Array>,
) {
  // One bounded cache, never an authority for membership, filtering or visibility.
  let cache = { id: 0, revision: -1, rows: new Map<number, Uint8Array>() };
  let idle: NodeJS.Timeout | undefined;
  async function status() {
    const state = await db.semanticIndex.findUnique({ where: { id: libraryId() } });
    const visible = await visiblePhotos(db);
    const where = { model: SEMANTIC_MODEL, Photo: visible };
    const [total, indexed, failed] = await Promise.all([
      db.photo.count({ where: visible }),
      db.photoEmbedding.count({ where: { ...where, vector: { not: null } } }),
      db.photoEmbedding.count({ where: { ...where, vector: null } }),
    ]);
    return semanticStatusSchema.parse({
      downloadBytes: state?.downloadBytes ?? undefined,
      enabled: state?.enabled ?? false,
      paused: state?.paused ?? false,
      error: state?.error ?? null,
      total,
      indexed,
      failed,
    });
  }

  async function configure(action: SemanticAction) {
    const id = libraryId();
    await db.$transaction(async (tx) => {
      const enabled = action === 'enable';
      const downloadBytes = action === 'download' ? 0 : null;
      if (action === 'pause' || action === 'resume' || action === 'retry') {
        const updated = await tx.semanticIndex.updateMany({
          where: { id, enabled: true },
          data: {
            revision: { increment: 1 },
            paused: action === 'pause',
            ...(action !== 'pause' && { error: null }),
          },
        });
        if (!updated.count) throw new BadRequestError('Enable semantic search first');
      } else {
        await tx.semanticIndex.upsert({
          where: { id },
          create: { id, enabled, downloadBytes },
          update: {
            enabled,
            downloadBytes,
            paused: false,
            revision: { increment: 1 },
            error: null,
          },
        });
      }
      if (action === 'retry' || action === 'reset') {
        await tx.photoEmbedding.deleteMany({
          where: { Photo: { libraryId: id }, ...(action === 'retry' && { vector: null }) },
        });
      }
      await tx.queueTask.updateMany({
        where: activeSemanticTasks(),
        data: { status: 'cancelled', updatedAt: new Date() },
      });
      if (
        action === 'download' ||
        (['enable', 'resume', 'retry'].includes(action) &&
          (await tx.photo.findFirst({
            where: await pendingSemanticPhotos(tx),
            select: { id: true },
          })))
      ) {
        await tx.queueTask.create({ data: newSemanticTask(action === 'download') });
      }
    });
    if (cache.id === id) cache.rows.clear();
    return status();
  }

  async function rank(q: string, filter: Prisma.PhotoWhereInput | undefined, locations?: string[]) {
    const id = libraryId();
    const state = await db.semanticIndex.findUnique({ where: { id } });
    if (!state?.enabled || state.error)
      throw new ServiceUnavailableError('Semantic search unavailable');
    if (cache.id !== id || cache.revision !== state.revision) {
      cache = { id, revision: state.revision, rows: new Map() };
    }
    const { rows } = cache;
    clearTimeout(idle);
    idle = setTimeout(() => rows.clear(), 5 * 60_000).unref();
    const places = locations && new Set(locations);
    if (places?.size === 0) return semanticMatches([]);
    const query = await encode(q).catch((cause: unknown) => {
      throw new ServiceUnavailableError('Semantic encoder unavailable', { cause });
    });
    const visible = await visiblePhotos(db);
    const candidates = await db.photo.findMany({
      where: {
        ...visible,
        AND: filter,
        Embedding: { is: { model: SEMANTIC_MODEL, vector: { not: null } } },
      },
      select: { id: true, photoId: true },
    });
    const best: { photoId: string; score: number }[] = [];
    for (let offset = 0; offset < candidates.length; offset += 1000) {
      const batch = candidates
        .slice(offset, offset + 1000)
        .filter((p) => !places || places.has(p.photoId));
      const missing = batch.filter((p) => !rows.has(p.id));
      const loaded = new Map<string, Uint8Array>();
      if (missing.length) {
        const vectors = await db.photoEmbedding.findMany({
          where: {
            model: SEMANTIC_MODEL,
            Photo: { libraryId: id },
            photoId: { in: missing.map((p) => p.photoId) },
          },
          select: { photoId: true, vector: true },
        });
        for (const { photoId, vector } of vectors) if (vector) loaded.set(photoId, vector);
      }
      for (const photo of batch) {
        const vector = rows.get(photo.id) ?? loaded.get(photo.photoId);
        if (!vector) continue;
        best.push({ photoId: photo.photoId, score: similarity(query, vector) });
        if (rows.size < 100000) rows.set(photo.id, vector);
      }
      best.sort(
        (a, b) => b.score - a.score || (a.photoId < b.photoId ? -1 : a.photoId > b.photoId ? 1 : 0),
      );
      if (best.length > 200) best.length = 200;
      await setImmediate();
    }
    const valid = await db.semanticIndex.findFirst({
      where: { id, revision: state.revision, enabled: true, error: null },
    });
    if (!valid) throw new ServiceUnavailableError('Semantic index changed; retry search');
    return semanticMatches(best);
  }
  function recordCount() {
    return db.photoEmbedding.count({ where: { Photo: { libraryId: libraryId() } } });
  }
  return { status, configure, rank, recordCount };
}
