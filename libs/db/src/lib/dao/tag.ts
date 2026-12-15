import { Prisma } from '../../../generated/prisma/client.js';
import { visiblePhotos } from '../visibility.js';
import type { DaoClient } from './client.js';

export const tagSelect = { tagId: true, name: true } as const;

function scope(where: Prisma.TagWhereInput, visible: Prisma.PhotoWhereInput) {
  const some = where.PhotoTag?.some;
  if (!some) return where;
  return {
    ...where,
    PhotoTag: { ...where.PhotoTag, some: { AND: [some, { Photo: visible }] } },
  };
}

export function createTagDao(client: Pick<DaoClient, 'tag' | 'contentSource' | '$queryRaw'>) {
  return {
    async lockByTagIds(tagIds: string[]) {
      return client.$queryRaw<{ tagId: string }[]>(Prisma.sql`
        SELECT tagId FROM Tag WHERE tagId IN (${Prisma.join(tagIds)})
        ORDER BY tagId LOCK IN SHARE MODE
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
        .slice(skip, skip + take);
      if (!albumId || !page.length) return page;
      const counts = await client.tag.findMany({
        where: { tagId: { in: page.map(({ tagId }) => tagId) } },
        select: {
          tagId: true,
          _count: {
            select: {
              PhotoTag: {
                where: {
                  Photo: { AND: visible, AlbumPhoto: { some: { albumId } } },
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
      return client.tag.create({ data: { tagId, name, normalizedName }, select: tagSelect });
    },
    update(tagId: string, name: string, normalizedName: string) {
      return client.tag.update({
        where: { tagId },
        data: { name, normalizedName, updatedAt: new Date() },
        select: tagSelect,
      });
    },
    delete(tagId: string) {
      return client.tag.delete({ where: { tagId }, select: tagSelect });
    },
  };
}
