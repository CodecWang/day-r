import { Prisma } from '../../../generated/prisma/client.js';
import type { DaoClient } from './client.js';

export const tagSelect = { tagId: true, name: true } as const;

export function createTagDao(client: Pick<DaoClient, 'tag' | '$queryRaw'>) {
  return {
    async lockByTagIds(tagIds: string[]) {
      return client.$queryRaw<{ tagId: string }[]>(Prisma.sql`
        SELECT tagId FROM Tag WHERE tagId IN (${Prisma.join(tagIds)})
        ORDER BY tagId LOCK IN SHARE MODE
      `);
    },
    count(where?: Prisma.TagWhereInput) {
      return client.tag.count({ where });
    },
    list(where: Prisma.TagWhereInput, skip: number, take: number, albumId?: string) {
      return client.tag.findMany({
        where,
        skip,
        take,
        orderBy: [{ PhotoTag: { _count: 'desc' } }, { normalizedName: 'asc' }, { tagId: 'asc' }],
        select: {
          ...tagSelect,
          _count: {
            select: {
              PhotoTag: albumId
                ? { where: { Photo: { AlbumPhoto: { some: { albumId } } } } }
                : true,
            },
          },
        },
      });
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
