import { randomBytes } from 'node:crypto';

import { Prisma } from '../../generated/prisma/client.js';
import { libraryId } from './scope.js';
import { visiblePhotos } from './visibility.js';

export const SEMANTIC_MODEL = 'cn-clip-rn50-sm-f16-v1';

export function clipVector(vector: Float32Array) {
  const norm = Math.hypot(...vector);
  if (vector.length !== 1024 || !Number.isFinite(norm) || Math.abs(norm - 1) > 0.001)
    throw new Error('Expected a normalized 1024-dimensional CLIP vector');
  const literal = `[${vector.join(',')}]`;
  return Prisma.sql`${literal}::halfvec(1024)`;
}

export async function writeEmbeddings(
  tx: Prisma.TransactionClient,
  rows: { photoId: string; vector: Float32Array | null }[],
) {
  if (!rows.length) return;
  const values = rows.map(
    ({ photoId, vector }) =>
      Prisma.sql`(${photoId}, ${SEMANTIC_MODEL}, ${vector ? clipVector(vector) : Prisma.sql`NULL::halfvec(1024)`})`,
  );
  await tx.$executeRaw`INSERT INTO "PhotoEmbedding" ("photoId", model, vector) VALUES ${Prisma.join(values)}`;
}

export function deleteFailedEmbeddings(tx: Prisma.TransactionClient) {
  return tx.$executeRaw`DELETE FROM "PhotoEmbedding" e USING "Photo" p
    WHERE e."photoId" = p."photoId" AND p."libraryId" = ${libraryId()} AND e.vector IS NULL`;
}

export async function pendingSemanticPhotos(client: Prisma.TransactionClient) {
  return {
    ...(await visiblePhotos(client)),
    OR: [{ Embedding: null }, { Embedding: { is: { model: { not: SEMANTIC_MODEL } } } }],
  };
}

export function activeSemanticTasks() {
  return {
    libraryId: libraryId(),
    type: 'semantic-index',
    status: { in: ['pending', 'running'] },
  };
}

export function newSemanticTask(download: boolean) {
  return {
    libraryId: libraryId(),
    type: 'semantic-index',
    taskId: randomBytes(6).toString('base64url'),
    phase: download ? 'downloading' : 'indexing',
  };
}
