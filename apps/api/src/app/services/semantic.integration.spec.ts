import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { expect, it } from 'vitest';

import { PrismaClient, SEMANTIC_MODEL, withLibrary } from '@day-r/db';
import { photoListQuerySchema } from '@day-r/dto';

import { createDatabase } from '../database.ts';
import { createPhotoService } from './photo.ts';
import { semanticMatches } from './semantic-relevance.ts';
import { createSemanticService, similarity } from './semantic.ts';

function packed(value: number) {
  const buffer = new ArrayBuffer(1028);
  new DataView(buffer).setFloat32(0, 1 / 128, true);
  new Int8Array(buffer)[4] = value;
  return new Uint8Array(buffer);
}

const query = new Float32Array(1024);
query[0] = 1;
it('scores signed components in sliced database buffers and rejects invalid scales', () => {
  const bytes = new Uint8Array(1032);
  bytes.set(packed(-64), 4);
  expect(similarity(query, bytes.subarray(4))).toBe(-0.5);
  expect(() => similarity(query, bytes.subarray(0, 1028))).toThrow('scale');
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
  'applies scope before top K, rechecks warm matches and isolates index changes',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('/semantic_test')) {
      throw new Error('Use a disposable semantic_test database');
    }
    const db = new PrismaClient({ adapter: new PrismaMariaDb(url) });
    const service = createSemanticService(db, async () => query);
    const library = await db.library.create({ data: { name: 'Semantic test' } });
    const libraryId = library.id;
    try {
      await withLibrary(libraryId, async () => {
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
          timelineLocal: new Date(),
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
        await db.photoEmbedding.createMany({
          data: photos.map(({ photoId }, i) => ({
            photoId,
            model: SEMANTIC_MODEL,
            vector: i === 201 ? null : packed(i === 200 ? 68 : 72),
          })),
        });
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
        expect((await service.rank('dog', { ratio: { gt: 1 } })).matches).toEqual([last]);
        expect((await service.rank('dog', undefined, [last])).matches).toEqual([last]);
        await db.photo.update({ where: { photoId: last }, data: { trashedAt: new Date() } });
        expect((await service.rank('dog', undefined, [last])).matches).toEqual([]);
        await db.contentSource.update({ where: { id: sourceId }, data: { enabled: false } });
        expect((await service.rank('dog', undefined)).matches).toEqual([]);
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
