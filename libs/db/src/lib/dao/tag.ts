import { Prisma } from '../../../generated/prisma/client.js';
import { demoOwnerId, libraryId, visibleLibraryItems, writableLibraryItems } from '../scope.js';
import { visiblePhotos } from '../visibility.js';
import type { DaoClient } from './client.js';

export const tagSelect = { tagId: true, name: true, demoOwnerId: true } as const;

export function tagFields<T extends { demoOwnerId: number | null }>({ demoOwnerId, ...fields }: T) {
  return { ...fields, ...(demoOwnerId != null && { temporary: true }) };
}

function scope(where: Prisma.TagWhereInput, visible: Prisma.PhotoWhereInput) {
  const some = where.PhotoTag?.some;
  if (!some) return { ...where, ...visibleLibraryItems() };
  return {
    ...where,
    ...visibleLibraryItems(),
    PhotoTag: { ...where.PhotoTag, some: { AND: [some, { Photo: visible }] } },
  };
}

export function createTagDao(client: Pick<DaoClient, 'tag' | 'contentSource' | '$queryRaw'>) {
  return {
    async lockByTagIds(tagIds: string[]) {
      if (!tagIds.length) return [];
      return client.$queryRaw<{ tagId: string }[]>(Prisma.sql`
        SELECT "tagId" FROM "Tag" WHERE "libraryId" = ${libraryId()} AND "tagId" IN (${Prisma.join(tagIds)})
        AND "demoOwnerId" IS NOT DISTINCT FROM ${demoOwnerId()}::int
        ORDER BY "tagId" FOR SHARE
      `);
    },
    async count(where: Prisma.TagWhereInput = {}) {
      return client.tag.count({ where: scope(where, await visiblePhotos(client)) });
    },
    async list(where: Prisma.TagWhereInput, skip: number, take: number, albumId?: string) {
      const visible = await visiblePhotos(client);
      const tags = await client.tag.findMany({
        where: scope(where, visible),
        orderBy: [{ normalizedName: 'asc' }, { tagId: 'asc' }],
        select: {
          ...tagSelect,
          _count: { select: { PhotoTag: { where: { Photo: visible } } } },
        },
      });
      // Prisma orderBy cannot filter relation counts. Keep the database tie order.
      const page = tags
        .sort((a, b) => b._count.PhotoTag - a._count.PhotoTag)
        .slice(skip, skip + take)
        .map(tagFields);
      if (!albumId || !page.length) return page;
      const counts = await client.tag.findMany({
        where: { ...visibleLibraryItems(), tagId: { in: page.map(({ tagId }) => tagId) } },
        select: {
          tagId: true,
          _count: {
            select: {
              PhotoTag: {
                where: {
                  Photo: {
                    AND: visible,
                    AlbumPhoto: { some: { albumId, Album: writableLibraryItems() } },
                  },
                },
              },
            },
          },
        },
      });
      const byId = new Map(counts.map(({ tagId, _count }) => [tagId, _count]));
      return page.map((tag) => ({ ...tag, _count: byId.get(tag.tagId) ?? { PhotoTag: 0 } }));
    },
    create(tagId: string, name: string, normalizedName: string) {
      return client.tag
        .create({
          data: { ...writableLibraryItems(), tagId, name, normalizedName },
          select: tagSelect,
        })
        .then(tagFields);
    },
    update(tagId: string, name: string, normalizedName: string) {
      return client.tag
        .update({
          where: { tagId, ...writableLibraryItems() },
          data: { name, normalizedName, updatedAt: new Date() },
          select: tagSelect,
        })
        .then(tagFields);
    },
    delete(tagId: string) {
      return client.tag
        .delete({ where: { tagId, ...writableLibraryItems() }, select: tagSelect })
        .then(tagFields);
    },
  };
}
