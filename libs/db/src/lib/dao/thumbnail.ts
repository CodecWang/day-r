import type { Prisma } from '../../../generated/prisma/client.js';
import { libraryId } from '../scope.js';
import { visiblePhotos } from '../visibility.js';
import type { DaoClient } from './client.js';

export function createThumbnailDao(client: Pick<DaoClient, 'thumbnail' | 'contentSource'>) {
  return {
    async findTrashPreview(photoId: string, type: string) {
      return client.thumbnail.findFirst({
        where: {
          photoId,
          type,
          format: type === 'an' ? { in: ['gif', 'webp'] } : 'avif',
          Photo: { ...(await visiblePhotos(client)), trashedAt: { not: null } },
        },
      });
    },

    async findByPhotoIdAndType(photoId: string, type: string) {
      return client.thumbnail.findFirst({
        where: { photoId, type, Photo: await visiblePhotos(client) },
      });
    },

    async listByPhotoId(photoId: string) {
      return client.thumbnail.findMany({ where: { photoId, Photo: await visiblePhotos(client) } });
    },

    create(
      data: Omit<Prisma.ThumbnailCreateInput, 'Photo'> & {
        Photo: { connect: { photoId: string } };
      },
    ) {
      return client.thumbnail.create({
        data: {
          ...data,
          Photo: { connect: { photoId: data.Photo.connect.photoId, libraryId: libraryId() } },
        },
      });
    },
  };
}
