import {
  activeSemanticTasks,
  clipVector,
  deleteFailedEmbeddings,
  libraryId,
  newSemanticTask,
  pendingSemanticPhotos,
  SEMANTIC_MODEL,
  visiblePhotoSql,
  Prisma,
  type PrismaClient,
} from '@day-r/db';
import { semanticStatusSchema, type SemanticAction } from '@day-r/dto';

import { BadRequestError, ServiceUnavailableError } from '../http-errors.ts';
import { semanticMatches } from './semantic-relevance.ts';

export function createSemanticService(
  db: PrismaClient,
  encode: (q: string) => Promise<Float32Array>,
) {
  async function status() {
    const state = await db.semanticIndex.findUnique({ where: { id: libraryId() } });
    const [counts] = await db.$queryRaw<{ total: number; indexed: number; failed: number }[]>`
      SELECT count(*)::int AS total, count(e.vector)::int AS indexed,
             count(*) FILTER (WHERE e."photoId" IS NOT NULL AND e.vector IS NULL)::int AS failed
      FROM "Photo" p LEFT JOIN "PhotoEmbedding" e
        ON e."photoId"=p."photoId" AND e.model=${SEMANTIC_MODEL}
      WHERE ${visiblePhotoSql()}`;
    return semanticStatusSchema.parse({
      downloadBytes: state?.downloadBytes ?? undefined,
      enabled: state?.enabled ?? false,
      paused: state?.paused ?? false,
      error: state?.error ?? null,
      ...counts,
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
      if (action === 'retry') await deleteFailedEmbeddings(tx);
      if (action === 'reset') {
        await tx.photoEmbedding.deleteMany({ where: { Photo: { libraryId: id } } });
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
    return status();
  }

  async function rank(q: string, filter?: Prisma.Sql, locations?: string[], exclude?: Prisma.Sql) {
    const id = libraryId();
    const state = await db.semanticIndex.findUnique({ where: { id } });
    if (!state?.enabled || state.error)
      throw new ServiceUnavailableError('Semantic search unavailable');
    if (locations?.length === 0) return semanticMatches([]);
    const query = await encode(q).catch((cause: unknown) => {
      throw new ServiceUnavailableError('Semantic encoder unavailable', { cause });
    });
    const candidates = Prisma.sql`
      SELECT e."photoId", e.vector <=> ${clipVector(query)} AS distance
      FROM "PhotoEmbedding" e JOIN "Photo" p ON p."photoId"=e."photoId"
      WHERE e.model=${SEMANTIC_MODEL} AND e.vector IS NOT NULL AND ${visiblePhotoSql()}
        ${filter ? Prisma.sql`AND (${filter})` : Prisma.empty}
        ${locations ? Prisma.sql`AND p."photoId" = ANY(${locations}::text[])` : Prisma.empty}
        ${exclude ? Prisma.sql`AND NOT (${exclude})` : Prisma.empty}`;
    type Match = { photoId: string; score: number };
    // Materialize filtered distances before sorting to force exact search. Only
    // an unmodified distance ORDER BY can use the approximate HNSW index.
    const exact = (client: Prisma.TransactionClient) => client.$queryRaw<Match[]>`
      WITH eligible AS MATERIALIZED (${candidates})
      SELECT "photoId", 1 - distance AS score FROM eligible
      ORDER BY distance, "photoId" LIMIT 200`;
    const best =
      filter || locations
        ? await exact(db)
        : await db.$transaction(async (tx) => {
            await tx.$executeRaw`SET LOCAL hnsw.ef_search = 400`;
            await tx.$executeRaw`SET LOCAL hnsw.iterative_scan = strict_order`;
            const rows = await tx.$queryRaw<Match[]>`
        WITH nearest AS MATERIALIZED (${candidates} ORDER BY distance LIMIT 400)
        SELECT "photoId", 1 - distance AS score FROM nearest
        ORDER BY distance, "photoId" LIMIT 200`;
            return rows.length < 200 ? exact(tx) : rows;
          });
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
