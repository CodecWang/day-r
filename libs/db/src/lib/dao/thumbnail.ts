import type { Prisma } from '../../../generated/prisma/client.js';
import { visiblePhotos } from '../visibility.js';
import type { DaoClient } from './client.js';

export function createThumbnailDao(client: Pick<DaoClient, 'thumbnail' | 'contentSource'>) {
  return {
    async findByPhotoIdAndType(photoId: string, type: string) {
      return client.thumbnail.findFirst({
        where: { photoId, type, Photo: await visiblePhotos(client) },
      });
    },

    async listByPhotoId(photoId: string) {
      return client.thumbnail.findMany({ where: { photoId, Photo: await visiblePhotos(client) } });
    },

    create(data: Prisma.ThumbnailCreateInput) {
      return client.thumbnail.create({ data });
    },
  };
}
