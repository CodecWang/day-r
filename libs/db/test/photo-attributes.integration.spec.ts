import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createDaos, PrismaClient } from '../src/index.js';

// Opt in only with a disposable database initialized from schema.sql.
const url = process.env['PHOTO_ATTRIBUTES_TEST_DATABASE_URL'];
describe.skipIf(!url)('photo attributes on MySQL', () => {
  let client: PrismaClient;
  let sourceId: number;
  const ids = ['attr0001', 'attr0002'];
  const tagIds = ['attrtag1', 'attrtag2'];
  beforeAll(async () => {
    if (!url) throw new Error('PHOTO_ATTRIBUTES_TEST_DATABASE_URL is required');
    client = new PrismaClient({ adapter: new PrismaMariaDb(url) });
    await client.photo.createMany({
      data: ids.map((photoId, index) => ({
        photoId,
        hash: `attributes-test-${index}`.padEnd(32, '0'),
        ratio: 1,
        blurHash: '',
        timelineAt: new Date(),
        timelineLocal: new Date(),
        modifiedTime: new Date(),
      })),
    });
    const path = '/attribute-test';
    const source = await client.contentSource.create({ data: { path } });
    sourceId = source.id;
    await client.photoFile.createMany({
      data: ids.map((photoId) => ({
        photoId,
        sourceId,
        relativePath: `${photoId}.jpg`,
        fileName: `${photoId}.jpg`,
        filePath: `${path}/${photoId}.jpg`,
      })),
    });
  });
  beforeEach(async () => {
    await client.photoTag.deleteMany({ where: { photoId: { in: ids } } });
    await client.photo.updateMany({ where: { photoId: { in: ids } }, data: { rating: null } });
    await client.tag.deleteMany({ where: { tagId: { in: tagIds } } });
    await client.tag.createMany({
      data: tagIds.map((tagId, index) => ({
        tagId,
        name: `Attribute ${index}`,
        normalizedName: `attribute ${index}`,
      })),
    });
  });
  afterAll(async () => {
    if (!client) return;
    try {
      await client.photo.deleteMany({ where: { photoId: { in: ids } } });
      if (sourceId) await client.contentSource.delete({ where: { id: sourceId } });
      await client.tag.deleteMany({ where: { tagId: { in: tagIds } } });
    } finally {
      await client.$disconnect();
    }
  });

  it('hides album covers, membership and tag usage without changing the associations', async () => {
    const dao = createDaos(client);
    const albumId = 'attr0003';
    const tagId = tagIds[0];
    const used = { tagId, PhotoTag: { some: {} } };
    await dao.album.create({ albumId, title: 'Attribute visibility' });
    try {
      await dao.album.addPhotos(albumId, ids);
      await dao.album.setCover(albumId, ids[0]);
      await dao.photo.addTags(ids, [tagId]);
      const enabled = (enabled: boolean) =>
        client.contentSource.update({ where: { id: sourceId }, data: { enabled } });
      await enabled(false);
      expect(await dao.photo.listByAlbumId(albumId)).toEqual([]);
      expect(await dao.album.findByAlbumId(albumId)).toMatchObject({ coverId: null });
      expect(await dao.album.list({ where: { albumId } })).toMatchObject([
        { coverId: null, Photo: null, _count: { AlbumPhoto: 0 } },
      ]);
      expect(await dao.album.findPhotoIds(albumId, ids)).toEqual([]);
      expect(await dao.tag.count(used)).toBe(0);
      expect(await dao.tag.list({ tagId }, 0, 1)).toMatchObject([{ _count: { PhotoTag: 0 } }]);
      await enabled(true);
      expect(await dao.album.list({ where: { albumId } })).toMatchObject([
        { coverId: ids[0], Photo: { photoId: ids[0] }, _count: { AlbumPhoto: 2 } },
      ]);
      expect(await dao.tag.list(used, 0, 1, albumId)).toMatchObject([{ _count: { PhotoTag: 2 } }]);
    } finally {
      await client.contentSource.update({ where: { id: sourceId }, data: { enabled: true } });
      await dao.album.deleteByAlbumIds([albumId]);
    }
  });

  it('keeps additive operations idempotent and preserves unrelated tags on removal', async () => {
    await client.$transaction(async (tx) => {
      const dao = createDaos(tx);
      expect(await dao.photo.lockByPhotoIds(ids)).toHaveLength(2);
      expect(await dao.tag.lockByTagIds(tagIds)).toHaveLength(2);
      await dao.photo.updateAttributes(ids, 5);
      await dao.photo.addTags(ids, tagIds);
      await dao.photo.addTags(ids, tagIds);
      await dao.photo.removeTags([ids[0]], [tagIds[0]]);
    });
    expect(await client.photoTag.count({ where: { photoId: { in: ids } } })).toBe(3);
    expect(await client.photo.count({ where: { photoId: { in: ids }, rating: 5 } })).toBe(2);
    expect(
      await client.photoTag.findMany({ where: { photoId: ids[0] }, select: { tagId: true } }),
    ).toEqual([{ tagId: tagIds[1] }]);
    await createDaos(client).photo.removeTags(ids);
    expect(await client.photoTag.count({ where: { photoId: { in: ids } } })).toBe(0);
    expect(await client.photo.count({ where: { photoId: { in: ids }, rating: 5 } })).toBe(2);
  });

  it('rolls back the entire batch after a later write fails', async () => {
    await expect(
      client.$transaction(async (tx) => {
        const dao = createDaos(tx);
        await dao.photo.lockByPhotoIds(ids);
        await dao.photo.updateAttributes(ids, 4);
        await dao.photo.addTags(ids, tagIds);
        await tx.photo.update({ where: { photoId: 'missing1' }, data: { rating: 1 } });
      }),
    ).rejects.toThrow();
    expect(await client.photo.count({ where: { photoId: { in: ids }, rating: null } })).toBe(2);
    expect(await client.photoTag.count({ where: { photoId: { in: ids } } })).toBe(0);
  });

  it('rejects album end dates without a valid start date', async () => {
    const albumId = 'attr0004';
    const endDate = new Date('2026-01-01T00:00:00Z');
    const albums = createDaos(client).album;
    try {
      await albums.create({ albumId, title: 'Date range', startDate: endDate, endDate });
      for (const startDate of [null, new Date('2026-01-02T00:00:00Z')]) {
        await expect(
          client.album.update({ where: { albumId }, data: { startDate } }),
        ).rejects.toThrow();
      }
    } finally {
      await client.album.deleteMany({ where: { albumId } });
    }
  });

  it('uses binary comparisons for source paths and normalized tag names', async () => {
    const columns = await client.$queryRaw<{ field: string }[]>`
      SELECT CONCAT(TABLE_NAME, '.', COLUMN_NAME) AS field
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND COLLATION_NAME = 'utf8mb4_bin'
    `;
    expect(columns.map(({ field }) => field)).toEqual(
      expect.arrayContaining([
        'ContentSource.path',
        'ContentSourceExclusion.relativePath',
        'PhotoFile.relativePath',
        'Tag.normalizedName',
      ]),
    );
  });

  it('enforces rating/name constraints and cascades deleted tags without deleting photos', async () => {
    await expect(
      client.photo.update({ where: { photoId: ids[0] }, data: { rating: 6 } }),
    ).rejects.toThrow();
    await expect(
      client.tag.create({
        data: { tagId: 'attrtag3', name: 'Duplicate', normalizedName: 'attribute 0' },
      }),
    ).rejects.toThrow();
    await createDaos(client).photo.addTags(ids, [tagIds[0]]);
    await client.tag.delete({ where: { tagId: tagIds[0] } });
    expect(await client.photoTag.count({ where: { photoId: { in: ids } } })).toBe(0);
    expect(await client.photo.count({ where: { photoId: { in: ids } } })).toBe(2);
  });
});
