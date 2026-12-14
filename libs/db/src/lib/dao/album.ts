import { Prisma } from '../../../generated/prisma/client.js';
import { createAlbumPhotoDao } from './album-photo.js';
import type { DaoClient } from './client.js';
import { albumListSelect, albumSelect } from './select-fields.js';

export type AlbumListOptions = Pick<
  Prisma.AlbumFindManyArgs,
  'where' | 'orderBy' | 'cursor' | 'skip' | 'take'
>;

export function createAlbumDao(
  client: Pick<DaoClient, 'album' | 'albumPhoto' | 'exif' | '$queryRaw'>,
) {
  const albumPhoto = createAlbumPhotoDao(client);

  return {
    count(where?: Prisma.AlbumWhereInput) {
      return client.album.count({ where });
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

    async listByDate(skip: number, take: number, featuredOnly = false) {
      // Order before paging. User dates are Shanghai calendar days; createdAt is UTC.
      const ids = await client.$queryRaw<{ albumId: string }[]>`
        SELECT albumId FROM Album
        ${featuredOnly ? Prisma.sql`WHERE featured = TRUE` : Prisma.empty}
        ORDER BY COALESCE(startDate, DATE_ADD(createdAt, INTERVAL 8 HOUR)) DESC,
                 createdAt DESC, albumId DESC
        LIMIT ${take} OFFSET ${skip}`;
      const albums = await client.album.findMany({
        where: { albumId: { in: ids.map(({ albumId }) => albumId) } },
        select: albumListSelect,
      });
      const positions = new Map(ids.map(({ albumId }, index) => [albumId, index]));
      return albums.sort((a, b) => positions.get(a.albumId)! - positions.get(b.albumId)!);
    },

    captureRange(albumId: string) {
      return client.exif.aggregate({
        where: { Photo: { AlbumPhoto: { some: { albumId } } }, shotTime: { not: null } },
        _min: { shotTime: true },
        _max: { shotTime: true },
      });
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
