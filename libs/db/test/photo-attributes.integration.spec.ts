import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createDaos, PrismaClient } from '../src/index.js';

// Opt in only with a disposable database containing the reviewed SQL migration.
const url = process.env['PHOTO_ATTRIBUTES_TEST_DATABASE_URL'];
describe.skipIf(!url)('photo attributes on MySQL', () => {
  let client: PrismaClient;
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
        birthTime: new Date(),
        modifiedTime: new Date(),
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
      await client.tag.deleteMany({ where: { tagId: { in: tagIds } } });
    } finally {
      await client.$disconnect();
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
