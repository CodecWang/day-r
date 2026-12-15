import { Prisma } from '../../../generated/prisma/client.js';
import { libraryTimeZone } from '../db.js';
import { visiblePhotos } from '../visibility.js';
import { createAlbumPhotoDao } from './album-photo.js';
import type { DaoClient } from './client.js';
import { albumListSelect, albumSelect } from './select-fields.js';

export type AlbumListOptions = Pick<
  Prisma.AlbumFindManyArgs,
  'where' | 'orderBy' | 'cursor' | 'skip' | 'take'
>;

export function createAlbumDao(
  client: Pick<DaoClient, 'album' | 'albumPhoto' | 'photo' | 'contentSource' | '$queryRaw'>,
) {
  const albumPhoto = createAlbumPhotoDao(client);

  async function summarySelect() {
    return {
      ...albumSelect,
      Photo: { where: await visiblePhotos(client), select: { photoId: true } },
    } as const;
  }

  async function list(options: AlbumListOptions = {}) {
    const albums = await client.album.findMany({
      ...options,
      select: albumListSelect(await visiblePhotos(client)),
    });
    return albums.map((album) => ({ ...album, coverId: album.Photo?.photoId ?? null }));
  }

  return {
    count(where?: Prisma.AlbumWhereInput) {
      return client.album.count({ where });
    },

    async findByAlbumId(albumId: string) {
      const album = await client.album.findUnique({
        where: { albumId },
        select: await summarySelect(),
      });
      if (!album) return null;
      const { Photo, ...fields } = album;
      return { ...fields, coverId: Photo?.photoId ?? null };
    },

    list,

    async listByDate(skip: number, take: number, featuredOnly = false) {
      const ids = await client.$queryRaw<{ albumId: string }[]>`
        SELECT albumId FROM Album
        ${featuredOnly ? Prisma.sql`WHERE featured = TRUE` : Prisma.empty}
        ORDER BY COALESCE(startDate, createdDay) DESC,
                 createdAt DESC, albumId DESC
        LIMIT ${take} OFFSET ${skip}`;
      const albums = await list({
        where: { albumId: { in: ids.map(({ albumId }) => albumId) } },
      });
      const positions = new Map(ids.map(({ albumId }, index) => [albumId, index]));
      return albums.sort((a, b) => positions.get(a.albumId)! - positions.get(b.albumId)!);
    },

    async captureRange(albumId: string) {
      return client.photo.aggregate({
        where: {
          AlbumPhoto: { some: { albumId } },
          AND: await visiblePhotos(client),
          Exif: { shotTime: { not: null } },
        },
        _min: { timelineLocal: true },
        _max: { timelineLocal: true },
      });
    },

    create(data: Omit<Prisma.AlbumCreateInput, 'createdDay' | 'createdAt'>) {
      const createdAt = new Date();
      const createdDay = new Date(
        createdAt.toLocaleDateString('sv-SE', { timeZone: libraryTimeZone }),
      );
      return client.album.create({ data: { ...data, createdAt, createdDay }, select: albumSelect });
    },

    async update(albumId: string, data: Prisma.AlbumUpdateInput) {
      const { Photo, ...fields } = await client.album.update({
        where: { albumId },
        data,
        select: await summarySelect(),
      });
      return { ...fields, coverId: Photo?.photoId ?? null };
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
