import { Prisma } from '../../../generated/prisma/client.js';
import { libraryTimeZone } from '../db.js';
import {
  demoOwnerId,
  libraryId,
  userId,
  visibleLibraryItems,
  writableLibraryItems,
} from '../scope.js';
import { visiblePhotos } from '../visibility.js';
import { createAlbumPhotoDao } from './album-photo.js';
import type { DaoClient } from './client.js';
import { albumListSelect, albumSelect, photoSelect } from './select-fields.js';

type AlbumWhere = Omit<Prisma.AlbumWhereInput, 'Pins'> & { pinned?: boolean };
type AlbumOrder = Prisma.AlbumOrderByWithRelationInput;
export type AlbumListOptions = Pick<Prisma.AlbumFindManyArgs, 'skip' | 'take'> & {
  where?: AlbumWhere;
  orderBy?: AlbumOrder | AlbumOrder[] | [{ pinned: Prisma.SortOrder }, ...AlbumOrder[]];
};

function scope({ pinned, ...where }: AlbumWhere = {}): Prisma.AlbumWhereInput {
  return {
    ...where,
    ...visibleLibraryItems(),
    ...(pinned !== undefined && {
      Pins: pinned ? { some: { userId: userId() } } : { none: { userId: userId() } },
    }),
  };
}

function withPin<T extends { Pins: { userId: number }[]; demoOwnerId: number | null }>({
  Pins,
  demoOwnerId,
  ...fields
}: T) {
  return { ...fields, pinned: Pins.length > 0, ...(demoOwnerId != null && { temporary: true }) };
}

export function createAlbumDao(
  client: Pick<
    DaoClient,
    'album' | 'albumPin' | 'albumPhoto' | 'photo' | 'contentSource' | '$queryRaw'
  >,
) {
  const albumPhoto = createAlbumPhotoDao(client);

  async function summarySelect() {
    return {
      ...albumSelect(),
      Photo: { where: await visiblePhotos(client), select: { photoId: true } },
    } as const;
  }

  async function list({ where, orderBy, skip = 0, take }: AlbumListOptions = {}) {
    const visible = await visiblePhotos(client);
    const select = albumListSelect(visible);
    const orders: (AlbumOrder | { pinned: Prisma.SortOrder })[] = Array.isArray(orderBy)
      ? orderBy
      : orderBy
        ? [orderBy]
        : [];
    const first = orders[0];
    const pinnedFirst = first && 'pinned' in first ? first.pinned === 'desc' : undefined;
    const order = orders.filter((item): item is AlbumOrder => !('pinned' in item));
    const page = async (filter: AlbumWhere | undefined, offset: number, limit?: number) => {
      if (pinnedFirst !== undefined && filter?.pinned) {
        const pins = await client.albumPin.findMany({
          where: { userId: userId(), Album: scope({ ...filter, pinned: undefined }) },
          orderBy: [{ pinnedAt: 'desc' }, ...order.map((Album) => ({ Album }))],
          skip: offset,
          take: limit,
          select: { Album: { select } },
        });
        return pins.map(({ Album }) => Album);
      }
      return client.album.findMany({
        where: scope(filter),
        orderBy: order,
        skip: offset,
        take: limit,
        select,
      });
    };

    // Prisma cannot sort by a filtered relation count. Page across the two pin groups.
    let albums;
    if (pinnedFirst === undefined || where?.pinned !== undefined) {
      albums = await page(where, skip, take);
    } else {
      const group = { ...where, pinned: pinnedFirst };
      const count = await client.album.count({ where: scope(group) });
      albums = skip < count ? await page(group, skip, take) : [];
      if (take === undefined || albums.length < take) {
        albums.push(
          ...(await page(
            { ...where, pinned: !pinnedFirst },
            Math.max(0, skip - count),
            take === undefined ? undefined : take - albums.length,
          )),
        );
      }
    }
    // Do not change the stored cover: restoring the photo should restore the original choice.
    const hidden = albums.filter(
      (album) => album.coverId && !album.Photo && album._count.AlbumPhoto,
    );
    if (hidden.length) {
      const alternatives = await client.album.findMany({
        where: scope({ albumId: { in: hidden.map(({ albumId }) => albumId) } }),
        select: {
          albumId: true,
          AlbumPhoto: {
            where: { Photo: visible },
            orderBy: [{ createdAt: 'desc' }, { photoId: 'asc' }],
            take: 1,
            select: { Photo: { select: photoSelect } },
          },
        },
      });
      const covers = new Map(
        alternatives.map(({ albumId, AlbumPhoto }) => [albumId, AlbumPhoto[0]?.Photo]),
      );
      for (const album of hidden) album.Photo = covers.get(album.albumId) ?? null;
    }
    return albums.map((album) => ({ ...withPin(album), coverId: album.Photo?.photoId ?? null }));
  }

  return {
    count(where?: AlbumWhere) {
      return client.album.count({ where: scope(where) });
    },

    async findByAlbumId(albumId: string) {
      const album = await client.album.findUnique({
        where: { albumId, ...visibleLibraryItems() },
        select: await summarySelect(),
      });
      if (!album) return null;
      const { Photo, ...fields } = album;
      return { ...withPin(fields), coverId: Photo?.photoId ?? null };
    },

    list,

    async listByDate(skip: number, take: number, scope?: 'featured' | 'pinned') {
      const pinned = scope === 'pinned';
      const ids = await client.$queryRaw<{ albumId: string }[]>`
        SELECT a."albumId" FROM "Album" a
        ${pinned ? Prisma.sql`JOIN "AlbumPin" p ON p."albumId" = a."albumId" AND p."userId" = ${userId()}` : Prisma.empty}
        WHERE a."libraryId" = ${libraryId()}
          AND (a."demoOwnerId" IS NULL OR a."demoOwnerId" = ${demoOwnerId()}::int)
        ${scope === 'featured' ? Prisma.sql`AND featured = TRUE` : Prisma.empty}
        ORDER BY ${pinned ? Prisma.sql`p."pinnedAt" DESC,` : Prisma.empty}
                 COALESCE("startDate", "createdDay") DESC,
                 "createdAt" DESC, a."albumId" DESC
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
          AlbumPhoto: { some: { albumId, Album: visibleLibraryItems() } },
          AND: await visiblePhotos(client),
          Exif: { shotTime: { not: null } },
        },
        _min: { timelineLocal: true },
        _max: { timelineLocal: true },
      });
    },

    async create(
      data: Pick<
        Prisma.AlbumCreateInput,
        'albumId' | 'title' | 'startDate' | 'endDate' | 'featured'
      >,
    ) {
      const createdAt = new Date();
      const createdDay = new Date(
        createdAt.toLocaleDateString('sv-SE', { timeZone: libraryTimeZone }),
      );
      return withPin(
        await client.album.create({
          data: { ...data, ...writableLibraryItems(), createdAt, createdDay },
          select: albumSelect(),
        }),
      );
    },

    async update(
      albumId: string,
      {
        pinned,
        ...data
      }: Pick<Prisma.AlbumUpdateInput, 'title' | 'featured' | 'startDate' | 'endDate'> & {
        pinned?: boolean;
      },
    ) {
      const { Photo, ...fields } = await client.album.update({
        where: {
          albumId,
          ...(pinned !== undefined && !Object.keys(data).length
            ? visibleLibraryItems()
            : writableLibraryItems()),
        },
        data: {
          ...data,
          ...(pinned !== undefined && {
            Pins: pinned
              ? { createMany: { data: [{ userId: userId() }], skipDuplicates: true } }
              : { deleteMany: { userId: userId() } },
          }),
        },
        select: await summarySelect(),
      });
      return { ...withPin(fields), coverId: Photo?.photoId ?? null };
    },

    async setCover(albumId: string, photoId: string | null) {
      return withPin(
        await client.album.update({
          where: { albumId, ...writableLibraryItems() },
          data: {
            Photo:
              photoId === null
                ? { disconnect: true }
                : { connect: { photoId, AND: await visiblePhotos(client) } },
          },
          select: albumSelect(),
        }),
      );
    },

    deleteByAlbumIds(albumIds: string[]) {
      return client.album.deleteMany({
        where: { ...writableLibraryItems(), albumId: { in: albumIds } },
      });
    },

    clearCoversByPhotoIds(photoIds: string[]) {
      return client.album.updateMany({
        where: {
          libraryId: libraryId(),
          coverId: { in: photoIds },
          Photo: { libraryId: libraryId() },
        },
        data: { coverId: null },
      });
    },

    async setCoverIfEmpty(albumId: string, photoId: string) {
      const photo = await client.photo.findUnique({
        where: { photoId, AND: await visiblePhotos(client) },
        select: { photoId: true },
      });
      if (!photo) return { count: 0 };
      return client.album.updateMany({
        where: { albumId, ...writableLibraryItems(), coverId: null },
        data: { coverId: photoId },
      });
    },

    addPhotos: albumPhoto.addPhotos,
    removePhotos: albumPhoto.removePhotos,
    findPhotoIds: albumPhoto.findPhotoIds,
  };
}
