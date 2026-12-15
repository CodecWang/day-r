import { visiblePhotos } from '../visibility.js';
import type { DaoClient } from './client.js';

export function createAlbumPhotoDao(client: Pick<DaoClient, 'albumPhoto' | 'contentSource'>) {
  return {
    async findPhotoIds(albumId: string, photoIds: string[]) {
      return client.albumPhoto.findMany({
        where: { albumId, photoId: { in: photoIds }, Photo: await visiblePhotos(client) },
        select: { photoId: true },
      });
    },

    async findByAlbumAndPhotoId(albumId: string, photoId: string) {
      return client.albumPhoto.findUnique({
        where: { albumId_photoId: { albumId, photoId }, Photo: await visiblePhotos(client) },
      });
    },

    addPhotos(albumId: string, photoIds: string[]) {
      return client.albumPhoto.createMany({
        data: photoIds.map((photoId) => ({ albumId, photoId })),
        skipDuplicates: true,
      });
    },

    async removePhotos(albumId: string, photoIds: string[]) {
      return client.albumPhoto.deleteMany({
        where: { albumId, photoId: { in: photoIds }, Photo: await visiblePhotos(client) },
      });
    },
  };
}
