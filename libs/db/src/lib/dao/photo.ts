import type { Prisma } from '../../../generated/prisma/client.js';
import type { DaoClient } from './client.js';
import { photoDetailsInclude, photoSelect } from './select-fields.js';

export type PhotoListOptions = Pick<
  Prisma.PhotoFindManyArgs,
  'where' | 'orderBy' | 'cursor' | 'skip' | 'take'
>;

export function createPhotoDao(client: Pick<DaoClient, 'photo'>) {
  return {
    count(where?: Prisma.PhotoWhereInput) {
      return client.photo.count({ where });
    },

    findByHash(hash: string) {
      return client.photo.findUnique({
        where: { hash },
        include: photoDetailsInclude,
      });
    },

    findByPhotoId(photoId: string) {
      return client.photo.findUnique({
        where: { photoId },
        include: photoDetailsInclude,
      });
    },

    list(options: PhotoListOptions = {}) {
      return client.photo.findMany({ ...options, select: photoSelect });
    },

    listByAlbumId(albumId: string, options: PhotoListOptions = {}) {
      return client.photo.findMany({
        ...options,
        where: {
          AlbumPhoto: { some: { albumId } },
          AND: options.where,
        },
        select: photoSelect,
      });
    },

    create(data: Prisma.PhotoCreateInput) {
      return client.photo.create({ data });
    },

    update(photoId: string, data: Prisma.PhotoUpdateInput) {
      return client.photo.update({ where: { photoId }, data });
    },

    deleteByPhotoIds(photoIds: string[]) {
      return client.photo.deleteMany({
        where: { photoId: { in: photoIds } },
      });
    },
  };
}
