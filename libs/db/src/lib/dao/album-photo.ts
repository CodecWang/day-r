import { visibleLibraryItems, writableLibraryItems } from '../scope.js';
import { visiblePhotos } from '../visibility.js';
import type { DaoClient } from './client.js';

export function createAlbumPhotoDao(
  client: Pick<DaoClient, 'album' | 'photo' | 'albumPhoto' | 'contentSource'>,
) {
  async function scope() {
    return { Album: visibleLibraryItems(), Photo: await visiblePhotos(client) };
  }

  return {
    async findPhotoIds(albumId: string, photoIds: string[]) {
      return client.albumPhoto.findMany({
        where: { albumId, photoId: { in: photoIds }, ...(await scope()) },
        select: { photoId: true },
      });
    },

    async findByAlbumAndPhotoId(albumId: string, photoId: string) {
      return client.albumPhoto.findUnique({
        where: { albumId_photoId: { albumId, photoId }, ...(await scope()) },
      });
    },

    async addPhotos(albumId: string, photoIds: string[]) {
      const album = await client.album.findUnique({
        where: { albumId, ...writableLibraryItems() },
        select: { albumId: true },
      });
      if (!album) return { count: 0 };
      const photos = await client.photo.findMany({
        where: { photoId: { in: photoIds }, ...(await visiblePhotos(client)) },
        select: { photoId: true },
      });
      return client.albumPhoto.createMany({
        data: photos.map(({ photoId }) => ({ albumId: album.albumId, photoId })),
        skipDuplicates: true,
      });
    },

    async removePhotos(albumId: string, photoIds: string[]) {
      return client.albumPhoto.deleteMany({
        where: {
          albumId,
          photoId: { in: photoIds },
          Album: writableLibraryItems(),
          Photo: await visiblePhotos(client),
        },
      });
    },
  };
}
