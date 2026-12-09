import type { Prisma } from '../../../generated/prisma/client.js';
import type { DaoClient } from './client.js';

export function createThumbnailDao(client: Pick<DaoClient, 'thumbnail'>) {
  return {
    findByPhotoIdAndType(photoId: string, type: string) {
      return client.thumbnail.findFirst({ where: { photoId, type } });
    },

    listByPhotoId(photoId: string) {
      return client.thumbnail.findMany({ where: { photoId } });
    },

    create(data: Prisma.ThumbnailCreateInput) {
      return client.thumbnail.create({ data });
    },
  };
}
