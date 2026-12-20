import { expect, it } from 'vitest';

import {
  clipVector,
  createPrismaClient,
  Prisma,
  resolveMembership,
  withLibrary,
  withMember,
  writeEmbeddings,
} from '@day-r/db';
import { photoListQuerySchema, photoTimelineQuerySchema } from '@day-r/dto';

import { createDatabase } from '../database.ts';
import { createPhotoService } from './photo.ts';
import { semanticMatches } from './semantic-relevance.ts';
import { createSemanticService } from './semantic.ts';

function vector(score: number) {
  const result = new Float32Array(1024);
  result[0] = score;
  result[1] = Math.sqrt(1 - score * score);
  return result;
}

const query = vector(1);
it('rejects malformed embeddings before writing or ranking', () => {
  for (const invalid of [new Float32Array(1024), new Float32Array([1]), vector(NaN)])
    expect(() => clipVector(invalid)).toThrow('normalized');
});

const url = process.env['SEMANTIC_TEST_DATABASE_URL'];
it('rejects weak best matches and keeps optional results bounded', () => {
  const rows = (scores: number[]) => scores.map((score, i) => ({ score, photoId: String(i) }));
  expect(semanticMatches(rows([0.49, 0.48, 0.42]))).toEqual({ matches: [], broader: ['0', '1'] });
  expect(semanticMatches(rows([0.46]))).toEqual({ matches: [], broader: [] });
  expect(semanticMatches(rows([0.57, 0.515, 0.5, 0.45]))).toEqual({
    matches: ['0', '1'],
    broader: ['0', '1', '2'],
  });
  expect(semanticMatches(rows([0.68, 0.53, 0.51])).matches).toEqual(['0', '1']);
});

it.skipIf(!url)(
  'applies scope before top K, rechecks visibility and isolates index changes',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('/semantic_test')) {
      throw new Error('Use a disposable semantic_test database');
    }
    const db = createPrismaClient(url);
    const service = createSemanticService(db, async () => query);
    const library = await db.library.create({
      data: { name: 'Semantic test', Members: { create: { userId: 1, role: 'OWNER' } } },
    });
    const libraryId = library.id;
    try {
      const member = await resolveMembership(db, { libraryId, userId: 1 });
      await withMember(member, async () => {
        const { id: sourceId } = await db.contentSource.create({
          data: { libraryId, path: '/semantic-test' },
        });
        const photos = Array.from({ length: 202 }, (_, i) => ({
          photoId: `sem${String(i).padStart(5, '0')}`,
          libraryId,
          hash: String(i).padStart(32, '0'),
          ratio: i === 200 ? 2 : 1,
          blurHash: '',
          modifiedTime: new Date(),
          timelineAt: new Date(),
          timelineLocal: new Date('2026-02-01T00:30:00Z'),
          createdAt: new Date('2026-02-01T00:30:00Z'),
        }));
        await db.photo.createMany({ data: photos });
        await db.photoFile.createMany({
          data: photos.map(({ photoId }) => ({
            photoId,
            sourceId,
            relativePath: photoId,
            fileName: photoId,
            filePath: `/semantic-test/${photoId}`,
          })),
        });
        await writeEmbeddings(
          db,
          photos.map(({ photoId }, i) => ({
            photoId,
            vector: i === 201 ? null : vector(i === 200 ? 0.53 : 0.56),
          })),
        );
        expect(await service.configure('enable')).toMatchObject({ indexed: 201, failed: 1 });
        expect((await service.rank('dog', undefined)).matches).toEqual(
          photos.slice(0, 200).map((p) => p.photoId),
        );
        const database = createDatabase(
          db,
          async () => null,
          { appDataRoot: '/data', storageDirs: ['/semantic-test'] },
          async () => query,
        );
        const search = createPhotoService(database);
        const gallery = photoListQuerySchema.parse({ take: 3, cursor: 'start', order: 'asc' });
        const first = await search.list(gallery);
        expect(first.total).toBe(202);
        const nextPage = await search.list({ ...gallery, skip: 3, cursor: first.nextCursor! });
        expect(nextPage.total).toBeUndefined();
        expect(nextPage.groups[0].photos.map((p) => p.photoId)).toEqual([
          'sem00003',
          'sem00004',
          'sem00005',
        ]);
        const previous = await search.list({ ...gallery, cursor: nextPage.previousCursor! });
        expect(previous.groups).toEqual(first.groups);
        expect(previous.previousCursor).toBeNull();
        const rail = { timeZone: 'America/Los_Angeles', orientation: 'landscape' };
        expect(await search.timeline(photoTimelineQuerySchema.parse(rail))).toEqual([
          { month: '2026-02', offset: 0 },
        ]);
        for (const timeZone of [rail.timeZone, '-01:00']) {
          expect(
            await search.timeline(
              photoTimelineQuerySchema.parse({ ...rail, timeZone, orderBy: 'createdAt' }),
            ),
          ).toEqual([{ month: '2026-01', offset: 0 }]);
        }
        const request = photoListQuerySchema.parse({
          mode: 'hybrid',
          q: 'sem0000',
          take: 3,
          skip: 9,
        });
        const page = await search.list(request);
        expect(page.total).toBe(201);
        expect(
          page.groups.map((group) => [group.title, group.photos.map((p) => p.photoId)]),
        ).toEqual([
          ['metadata', ['sem00000']],
          ['visual', ['sem00010', 'sem00011']],
        ]);
        const next = await search.list({ ...request, skip: 12 });
        expect(next.groups[0].photos.map((p) => p.photoId)).toEqual([
          'sem00012',
          'sem00013',
          'sem00014',
        ]);
        const onlyText = await search.list({ ...request, q: 'sem00201', skip: 0 });
        expect(onlyText.groups[0].photos[0].photoId).toBe('sem00201');
        expect(onlyText.total).toBe(201);
        const last = photos[200].photoId;
        expect(
          (
            await search.list(
              photoListQuerySchema.parse({
                mode: 'semantic',
                q: 'dog',
                orientation: 'landscape',
                timelineFrom: '2026-02-01',
                timelineTo: '2026-02-01',
              }),
            )
          ).groups[0].photos.map((p) => p.photoId),
        ).toEqual([last]);
        expect((await service.rank('dog', Prisma.sql`p.ratio > 1`)).matches).toEqual([last]);
        expect((await service.rank('dog', undefined, [last])).matches).toEqual([last]);
        await db.photo.update({ where: { photoId: last }, data: { trashedAt: new Date() } });
        expect((await service.rank('dog', undefined, [last])).matches).toEqual([]);
        await db.contentSource.update({ where: { id: sourceId }, data: { enabled: false } });
        expect((await service.rank('dog', undefined)).matches).toEqual([]);
        expect(
          (await search.list({ ...gallery, skip: 3, cursor: first.nextCursor! })).groups,
        ).toEqual([]);
        await withLibrary(1, () =>
          service.status().then((status) => expect(status.indexed).toBe(0)),
        );
        await service.configure('retry');
        expect(await db.photoEmbedding.count({ where: { Photo: { libraryId } } })).toBe(201);
        const tasks = () =>
          db.queueTask.findMany({
            where: { libraryId, type: 'semantic-index' },
            orderBy: { id: 'asc' },
          });
        expect(await tasks()).toHaveLength(0);
        await db.contentSource.update({ where: { id: sourceId }, data: { enabled: true } });
        await service.configure('retry');
        expect(await tasks()).toMatchObject([{ status: 'pending', phase: 'indexing' }]);
        await service.configure('pause');
        expect(await tasks()).toMatchObject([{ status: 'cancelled' }]);
        await service.configure('resume');
        expect((await tasks()).at(-1)).toMatchObject({ status: 'pending' });
        await service.configure('disable');
        expect((await tasks()).at(-1)).toMatchObject({ status: 'cancelled' });
        await service.configure('download');
        expect((await tasks()).at(-1)).toMatchObject({ status: 'pending', phase: 'downloading' });
        await service.configure('reset');
        expect((await tasks()).map((task) => task.status)).toEqual([
          'cancelled',
          'cancelled',
          'cancelled',
        ]);
        expect(await db.photoEmbedding.count({ where: { Photo: { libraryId } } })).toBe(0);
        await expect(service.rank('dog', undefined)).rejects.toThrow('unavailable');
      });
    } finally {
      await db.queueTask.deleteMany({ where: { libraryId } });
      await db.photo.deleteMany({ where: { libraryId } });
      await db.contentSource.deleteMany({ where: { libraryId } });
      await db.semanticIndex.deleteMany({ where: { id: libraryId } });
      await db.library.delete({ where: { id: libraryId } });
      await db.$disconnect();
    }
  },
);
