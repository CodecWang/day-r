import type { Prisma } from '../../../generated/prisma/client.js';
import { createAlbumPhotoDao } from './album-photo.js';
import type { DaoClient } from './client.js';
import { albumListSelect, albumSelect } from './select-fields.js';

export type AlbumListOptions = Pick<
  Prisma.AlbumFindManyArgs,
  'where' | 'orderBy' | 'cursor' | 'skip' | 'take'
>;

export function createAlbumDao(client: Pick<DaoClient, 'album' | 'albumPhoto'>) {
  const albumPhoto = createAlbumPhotoDao(client);

  return {
    count() {
      return client.album.count();
    },

    findByAlbumId(albumId: string) {
      return client.album.findUnique({
        where: { albumId },
        select: albumSelect,
      });
    },

    list(options: AlbumListOptions = {}) {
      return client.album.findMany({ ...options, select: albumListSelect });
    },

    create(data: Prisma.AlbumCreateInput) {
      return client.album.create({ data, select: albumSelect });
    },

    update(albumId: string, data: Prisma.AlbumUpdateInput) {
      return client.album.update({
        where: { albumId },
        data,
        select: albumSelect,
      });
    },

    setCover(albumId: string, photoId: string | null) {
      return client.album.update({
        where: { albumId },
        data: { coverId: photoId },
        select: albumSelect,
      });
    },

    deleteByAlbumIds(albumIds: string[]) {
      return client.album.deleteMany({
        where: { albumId: { in: albumIds } },
      });
    },

    clearCoversByPhotoIds(photoIds: string[]) {
      return client.album.updateMany({
        where: { coverId: { in: photoIds } },
        data: { coverId: null },
      });
    },

    setCoverIfEmpty(albumId: string, photoId: string) {
      return client.album.updateMany({
        where: { albumId, coverId: null },
        data: { coverId: photoId },
      });
    },

    addPhotos: albumPhoto.addPhotos,
    removePhotos: albumPhoto.removePhotos,
    findPhotoIds: albumPhoto.findPhotoIds,
  };
}
