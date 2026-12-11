import type { DaoClient } from './client.js';

export function createAlbumPhotoDao(client: Pick<DaoClient, 'albumPhoto'>) {
  return {
    findPhotoIds(albumId: string, photoIds: string[]) {
      return client.albumPhoto.findMany({
        where: { albumId, photoId: { in: photoIds } },
        select: { photoId: true },
      });
    },

    findByAlbumAndPhotoId(albumId: string, photoId: string) {
      return client.albumPhoto.findUnique({
        where: { albumId_photoId: { albumId, photoId } },
      });
    },

    addPhotos(albumId: string, photoIds: string[]) {
      return client.albumPhoto.createMany({
        data: photoIds.map((photoId) => ({ albumId, photoId })),
        skipDuplicates: true,
      });
    },

    removePhotos(albumId: string, photoIds: string[]) {
      return client.albumPhoto.deleteMany({
        where: { albumId, photoId: { in: photoIds } },
      });
    },
  };
}
