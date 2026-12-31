import { afterAll, aroundEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createDaos,
  createLibrary,
  createPrismaClient,
  type PrismaClient,
  resolveMembership,
  withMember,
} from '../src/index.js';

// Opt in only with a disposable database initialized from schema.sql.
const url = process.env['PHOTO_ATTRIBUTES_TEST_DATABASE_URL'];
describe.skipIf(!url)('photo attributes on PostgreSQL', () => {
  let client: PrismaClient;
  let sourceId: number;
  const ids = ['attr0001', 'attr0002'];
  const tagIds = ['attrtag1', 'attrtag2'];
  beforeAll(async () => {
    if (!url) throw new Error('PHOTO_ATTRIBUTES_TEST_DATABASE_URL is required');
    client = createPrismaClient(url);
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
  const owner = { userId: 1, libraryId: 1 };
  aroundEach(async (run) => withMember(await resolveMembership(client, owner), run));
  beforeEach(async () => {
    await client.photoTag.deleteMany({ where: { photoId: { in: ids } } });
    await client.photoRating.deleteMany({ where: { photoId: { in: ids } } });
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

  it('keeps shared album pins and photo ratings personal across concurrent requests', async () => {
    const { libraryId } = owner;
    const user = await client.user.create({
      data: { name: 'Second member', Memberships: { create: { libraryId, role: 'EDITOR' } } },
    });
    const albumId = 'attrpin1';
    const dao = createDaos(client);
    try {
      const first = await resolveMembership(client, owner);
      const second = await resolveMembership(client, { libraryId, userId: user.id });
      await dao.album.create({ albumId, title: 'Shared' });
      await withMember(first, () => dao.album.update(albumId, { pinned: true }));
      await Promise.all(
        [first, second].map((member, index) =>
          withMember(member, async () => {
            await dao.photo.updateAttributes(ids, index + 1);
            expect(await dao.album.findByAlbumId(albumId)).toMatchObject({ pinned: index === 0 });
            expect(await dao.photo.findByPhotoId(ids[0])).toMatchObject({ rating: index + 1 });
          }),
        ),
      );
      await withMember(second, () => dao.photo.updateAttributes(ids, null));
      expect(await dao.photo.findByPhotoId(ids[0])).toMatchObject({ rating: 1 });
    } finally {
      await client.album.deleteMany({ where: { albumId } });
      await client.user.delete({ where: { id: user.id } });
    }
  });

  it('orders features by activation before pagination without reordering the grid', async () => {
    const { album } = createDaos(client);
    const first = 'feat0001';
    const second = 'feat0002';
    const at = async (skip: number) => (await album.listByDate(skip, 1, 'featured'))[0].albumId;
    try {
      await album.create({ albumId: first, title: first, startDate: new Date('2020-01-01') });
      await album.create({ albumId: second, title: second, startDate: new Date('2030-01-01') });
      await album.update(second, { featured: true });
      await album.update(first, { featured: true });
      await album.update(second, { featured: true, title: 'Updated' });
      expect(await at(0)).toBe(first);
      expect(await at(1)).toBe(second);
      expect((await album.listByDate(0, 1))[0].albumId).toBe(second);
      await album.update(second, { featured: false });
      await album.update(second, { featured: true });
      expect(await at(0)).toBe(second);
    } finally {
      await client.album.deleteMany({ where: { albumId: { in: [first, second] } } });
    }
  });

  it('orders personal pins before pagination without reordering the album grid', async () => {
    const { album } = createDaos(client);
    const albumIds = ['pin00001', 'pin00002', 'pin00003'];
    const [first, second, third] = albumIds;
    const shortcuts = async () => (await album.listByDate(0, 10, 'pinned')).map((a) => a.albumId);
    const picker = async (skip: number) =>
      (
        await album.list({
          orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }, { albumId: 'desc' }],
          skip,
          take: 2,
        })
      ).map((a) => a.albumId);
    try {
      for (const albumId of albumIds) await album.create({ albumId, title: albumId });
      await album.update(second, { pinned: true });
      await album.update(first, { pinned: true });
      await album.update(second, { pinned: true, startDate: new Date('2030-01-01') });
      expect(await shortcuts()).toEqual([first, second]);
      expect(await picker(0)).toEqual([first, second]);
      expect(await picker(1)).toEqual([second, third]);
      expect((await album.listByDate(0, 1))[0].albumId).toBe(second);
      await album.update(second, { pinned: false });
      await album.update(second, { pinned: true });
      expect(await shortcuts()).toEqual([second, first]);
      expect(await picker(0)).toEqual([second, first]);
    } finally {
      await client.album.deleteMany({ where: { albumId: { in: albumIds } } });
    }
  });

  it('isolates duplicate hashes, titles, tags, tasks and reserved paths between libraries', async () => {
    const library = await client.library.create({ data: { name: 'Other' } });
    const libraryId = library.id;
    const dao = createDaos(client);
    try {
      await expect(resolveMembership(client, { userId: 1, libraryId })).rejects.toThrow();
      await client.libraryMember.create({ data: { userId: 1, libraryId, role: 'OWNER' } });
      const member = await resolveMembership(client, { userId: 1, libraryId });
      await dao.album.create({ albumId: 'scope001', title: 'Same' });
      const { hash, ratio, blurHash, timelineAt, timelineLocal, modifiedTime } =
        await client.photo.findUniqueOrThrow({ where: { photoId: ids[0] } });
      await client.photo.create({
        data: {
          libraryId,
          photoId: 'scope002',
          hash,
          ratio,
          blurHash,
          timelineAt,
          timelineLocal,
          modifiedTime,
        },
      });
      await client.tag.create({
        data: { libraryId, tagId: 'scope003', name: 'Attribute 0', normalizedName: 'attribute 0' },
      });
      await withMember(member, async () => {
        await dao.album.create({ albumId: 'scope004', title: 'Same' });
        await dao.queueTask.create({ taskId: 'scope005', type: 'scan' });
        expect(await dao.photo.findByPhotoId(ids[0])).toBeNull();
        expect(await dao.album.findByAlbumId('scope001')).toBeNull();
        expect(await dao.tag.count({ tagId: tagIds[0] })).toBe(0);
        expect(await createLibrary(client).sources()).toEqual([]);
        await expect(
          createLibrary(client).configureSources([
            { path: '/attribute-test/nested', enabled: true, exclusions: [] },
          ]),
        ).rejects.toThrow('overlaps');
      });
      expect(await dao.queueTask.findByTaskId('scope005')).toBeNull();
      expect(await dao.album.findByAlbumId('scope004')).toBeNull();
    } finally {
      await client.queueTask.deleteMany({ where: { libraryId } });
      await client.album.deleteMany({ where: { albumId: { in: ['scope001', 'scope004'] } } });
      await client.photo.deleteMany({ where: { libraryId } });
      await client.tag.deleteMany({ where: { libraryId } });
      await client.library.delete({ where: { id: libraryId } });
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
    expect(await client.photoRating.count({ where: { photoId: { in: ids }, rating: 5 } })).toBe(2);
    expect(
      await client.photoTag.findMany({ where: { photoId: ids[0] }, select: { tagId: true } }),
    ).toEqual([{ tagId: tagIds[1] }]);
    await createDaos(client).photo.removeTags(ids);
    expect(await client.photoTag.count({ where: { photoId: { in: ids } } })).toBe(0);
    expect(await client.photoRating.count({ where: { photoId: { in: ids }, rating: 5 } })).toBe(2);
  });

  it('rolls back the entire batch after a later write fails', async () => {
    await expect(
      client.$transaction(async (tx) => {
        const dao = createDaos(tx);
        await dao.photo.lockByPhotoIds(ids);
        await dao.photo.updateAttributes(ids, 4);
        await dao.photo.addTags(ids, tagIds);
        await tx.photoRating.create({ data: { userId: 1, photoId: 'missing1', rating: 1 } });
      }),
    ).rejects.toThrow();
    expect(await client.photoRating.count({ where: { photoId: { in: ids } } })).toBe(0);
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

  it('holds the library lock across nested work and releases it after failure', async () => {
    vi.stubEnv('DATABASE_URL', url);
    const library = createLibrary(client);
    async function available() {
      const [row] = await client.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtextextended('day-r:library', 0)) AS acquired`;
      return row.acquired;
    }
    try {
      await expect(
        library.exclusive(async () => {
          expect(await library.exclusive(available)).toBe(false);
          throw new Error('publish failed');
        }),
      ).rejects.toThrow('publish failed');
      await expect.poll(available).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps paths case-sensitive and album titles case-insensitive', async () => {
    const library = await client.library.create({ data: { name: 'Path comparisons' } });
    const libraryId = library.id;
    try {
      await client.contentSource.createMany({
        data: ['/photos/Family', '/photos/family'].map((path) => ({ libraryId, path })),
      });
      expect(
        await client.contentSource.count({ where: { libraryId, path: '/photos/Family' } }),
      ).toBe(1);
      const album = { libraryId, createdDay: new Date(), albumId: 'case0001', title: 'Family' };
      await client.album.create({ data: album });
      await expect(
        client.album.create({
          data: { ...album, albumId: 'case0002', title: 'family' },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    } finally {
      await client.album.deleteMany({ where: { libraryId } });
      await client.contentSource.deleteMany({ where: { libraryId } });
      await client.library.delete({ where: { id: libraryId } });
    }
  });

  it('enforces rating/name constraints and cascades deleted tags without deleting photos', async () => {
    await expect(
      client.photoRating.create({ data: { userId: 1, photoId: ids[0], rating: 6 } }),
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
