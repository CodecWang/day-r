import { Prisma } from '../../../generated/prisma/client.js';
import { libraryId, userId, visibleLibraryItems, writableLibraryItems } from '../scope.js';
import { visibleFiles, visiblePhotos, visiblePhotoSql } from '../visibility.js';
import type { DaoClient } from './client.js';
import { photoDetailsInclude, photoSelect } from './select-fields.js';
import { tagFields } from './tag.js';

const favorites = () => ({ where: { userId: userId() }, select: { userId: true } }) as const;
const photoListSelect = () =>
  ({ ...photoSelect, timelineLocal: true, createdAt: true, Favorites: favorites() }) as const;

export type PhotoListOptions = Pick<
  Prisma.PhotoFindManyArgs,
  'where' | 'orderBy' | 'skip' | 'take'
>;

export function createPhotoDao(
  client: Pick<
    DaoClient,
    | 'photo'
    | 'photoRating'
    | 'exif'
    | 'photoTag'
    | 'tag'
    | 'contentSource'
    | '$queryRaw'
    | '$executeRaw'
  >,
) {
  async function scope(where?: Prisma.PhotoWhereInput) {
    const visible = await visiblePhotos(client);
    return where ? { AND: [visible, where] } : visible;
  }

  return {
    async lockByPhotoIds(photoIds: string[]) {
      if (!photoIds.length) return [];
      const rows = await client.$queryRaw<{ photoId: string }[]>(Prisma.sql`
        SELECT "photoId" FROM "Photo" WHERE "libraryId" = ${libraryId()} AND "trashedAt" IS NULL AND "photoId" IN (${Prisma.join(photoIds)})
        ORDER BY "photoId" FOR UPDATE
      `);
      return client.photo.findMany({
        where: await scope({ photoId: { in: rows.map(({ photoId }) => photoId) } }),
        select: { photoId: true },
      });
    },

    async setFavorite(photoIds: string[], favorite: boolean) {
      if (!photoIds.length) return;
      const where = Prisma.sql`${visiblePhotoSql()} AND p."photoId" IN (${Prisma.join(photoIds)})`;
      if (favorite) {
        await client.$executeRaw`
          INSERT INTO "PhotoFavorite" ("userId", "photoId")
          SELECT ${userId()}, p."photoId" FROM "Photo" p WHERE ${where}
          ON CONFLICT ("userId", "photoId") DO NOTHING`;
      } else {
        await client.$executeRaw`
          DELETE FROM "PhotoFavorite" fav USING "Photo" p
          WHERE fav."userId" = ${userId()} AND fav."photoId" = p."photoId" AND ${where}`;
      }
    },

    async updateAttributes(photoIds: string[], rating?: number | null) {
      if (rating === undefined || !photoIds.length) return;
      if (rating === null) {
        await client.photoRating.deleteMany({
          where: {
            userId: userId(),
            photoId: { in: photoIds },
            Photo: { libraryId: libraryId(), trashedAt: null },
          },
        });
        return;
      }
      await client.$executeRaw`
        INSERT INTO "PhotoRating" ("userId", "photoId", rating)
        SELECT ${userId()}, "photoId", ${rating} FROM "Photo"
        WHERE "libraryId" = ${libraryId()} AND "trashedAt" IS NULL AND "photoId" IN (${Prisma.join(photoIds)})
        ON CONFLICT ("userId", "photoId") DO UPDATE SET rating = EXCLUDED.rating`;
    },

    async addTags(photoIds: string[], tagIds: string[]) {
      const photos = await client.photo.findMany({
        where: await scope({ photoId: { in: photoIds } }),
        select: { photoId: true },
      });
      const tags = await client.tag.findMany({
        where: { ...writableLibraryItems(), tagId: { in: tagIds } },
        select: { tagId: true },
      });
      const data = photos.flatMap(({ photoId }) => tags.map(({ tagId }) => ({ photoId, tagId })));
      for (let index = 0; index < data.length; index += 1000) {
        await client.photoTag.createMany({
          data: data.slice(index, index + 1000),
          skipDuplicates: true,
        });
      }
    },

    async removeTags(photoIds: string[], tagIds?: string[]) {
      return client.photoTag.deleteMany({
        where: {
          Photo: await visiblePhotos(client),
          Tag: writableLibraryItems(),
          photoId: { in: photoIds },
          ...(tagIds && { tagId: { in: tagIds } }),
        },
      });
    },

    async listCameraOptions(where?: Prisma.PhotoWhereInput) {
      const cameras = await client.exif.groupBy({
        by: ['cameraMake', 'cameraModel', 'iso', 'exposureTime', 'fNumber'],
        where: { Photo: await scope(where) },
      });
      const byMake = new Map<string, Set<string>>();
      for (const { cameraMake, cameraModel } of cameras) {
        if (!cameraMake?.trim()) continue;
        const models = byMake.get(cameraMake) ?? new Set<string>();
        if (cameraModel?.trim()) models.add(cameraModel);
        byMake.set(cameraMake, models);
      }
      const values = (field: 'iso' | 'exposureTime' | 'fNumber') =>
        [
          ...new Set(
            cameras.flatMap((camera) => {
              const value = camera[field];
              return value !== null && value > 0 ? [value] : [];
            }),
          ),
        ].sort((a, b) => a - b);
      return {
        iso: values('iso'),
        exposureTime: values('exposureTime'),
        fNumber: values('fNumber'),
        cameras: [...byMake.keys()].sort().map((make) => ({
          make,
          models: [...byMake.get(make)!].sort(),
        })),
      };
    },

    async count(where?: Prisma.PhotoWhereInput) {
      return client.photo.count({ where: await scope(where) });
    },

    async locationCandidates() {
      return client.photo.findMany({
        where: await scope({ Exif: { gpsLatitude: { not: null }, gpsLongitude: { not: null } } }),
        select: { photoId: true, Exif: { select: { gpsLatitude: true, gpsLongitude: true } } },
      });
    },

    async mapPhotos(filters?: Prisma.PhotoWhereInput) {
      const visible = await scope(filters);
      const [total, photos] = await Promise.all([
        client.photo.count({ where: visible }),
        client.photo.findMany({
          where: {
            ...visible,
            Exif: { gpsLatitude: { not: null }, gpsLongitude: { not: null } },
          },
          orderBy: [{ timelineAt: 'desc' }, { photoId: 'asc' }],
          select: {
            photoId: true,
            Exif: { select: { gpsLatitude: true, gpsLongitude: true } },
            Ratings: { where: { userId: userId() }, select: { rating: true } },
          },
        }),
      ]);
      return { total, photos };
    },

    async listMonths(field: 'timelineAt' | 'createdAt', filter?: Prisma.Sql, timeZone = 'UTC') {
      // PostgreSQL interprets textual UTC offsets with the opposite sign to Intl.
      const zone = /^[+-]/.test(timeZone)
        ? Prisma.sql`${new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone}::interval`
        : Prisma.sql`${timeZone}`;
      const date =
        field === 'timelineAt'
          ? Prisma.sql`p."timelineLocal"`
          : Prisma.sql`p."createdAt" AT TIME ZONE ${zone}`;
      return client.$queryRaw<{ month: string; count: number }[]>`
        SELECT to_char(${date}, 'YYYY-MM') AS month, count(*)::int AS count
        FROM "Photo" p WHERE ${visiblePhotoSql()}
        ${filter ? Prisma.sql`AND (${filter})` : Prisma.empty}
        GROUP BY 1 ORDER BY 1`;
    },

    findByHash(hash: string) {
      return client.photo.findUnique({
        where: { libraryId_hash: { libraryId: libraryId(), hash }, trashedAt: null },
        include: photoDetailsInclude(),
      });
    },

    async findOriginals(photoId: string) {
      const files = await visibleFiles(client);
      return client.photo.findUnique({
        where: { libraryId: libraryId(), photoId, trashedAt: null, PhotoFile: { some: files } },
        select: {
          hash: true,
          PhotoFile: {
            where: { ...files, missingSince: null },
            orderBy: { id: 'asc' },
            select: {
              filePath: true,
              relativePath: true,
              indexedSize: true,
              indexedMtimeNs: true,
              Source: { select: { path: true } },
            },
          },
        },
      });
    },

    async findByPhotoId(photoId: string, prioritizePreview = false) {
      const files = await visibleFiles(client);
      const photo = await client.photo.findUnique({
        where: { libraryId: libraryId(), photoId, trashedAt: null, PhotoFile: { some: files } },
        include: {
          ...photoDetailsInclude(),
          PhotoFile: { where: files },
          Favorites: favorites(),
          Ratings: { where: { userId: userId() }, select: { rating: true } },
        },
      });
      if (prioritizePreview && photo && photo.previewVersion < 1 && !photo.previewRequestedAt) {
        await client.photo.updateMany({
          where: {
            libraryId: libraryId(),
            trashedAt: null,
            photoId,
            previewVersion: { lt: 1 },
            previewRequestedAt: null,
          },
          data: { previewRequestedAt: new Date() },
        });
      }
      if (!photo) return null;
      const { Ratings, Favorites, ...details } = photo;
      return {
        ...details,
        PhotoTag: details.PhotoTag.map(({ Tag }) => ({ Tag: tagFields(Tag) })),
        favorite: Favorites.length > 0,
        rating: Ratings.length ? Ratings[0].rating : null,
      };
    },

    async list(options: PhotoListOptions = {}) {
      return client.photo.findMany({
        ...options,
        where: await scope(options.where),
        select: photoListSelect(),
      });
    },

    async listByAlbumId(albumId: string, options: PhotoListOptions = {}) {
      return client.photo.findMany({
        ...options,
        where: {
          AlbumPhoto: { some: { albumId, Album: visibleLibraryItems() } },
          AND: await scope(options.where),
        },
        select: photoListSelect(),
      });
    },

    create(
      data: Omit<Prisma.PhotoCreateManyInput, 'libraryId'> & {
        Exif?: Pick<Prisma.ExifCreateNestedOneWithoutPhotoInput, 'create'>;
        Thumbnail?: Pick<Prisma.ThumbnailCreateNestedManyWithoutPhotoInput, 'createMany'>;
      },
    ) {
      return client.photo.create({ data: { ...data, libraryId: libraryId() } });
    },

    update(
      photoId: string,
      data: Omit<Prisma.PhotoUncheckedUpdateManyInput, 'libraryId' | 'photoId'>,
    ) {
      return client.photo.update({
        where: { photoId, libraryId: libraryId(), trashedAt: null },
        data,
      });
    },

    deleteByPhotoIds(photoIds: string[]) {
      return client.photo.deleteMany({
        where: { libraryId: libraryId(), trashedAt: null, photoId: { in: photoIds } },
      });
    },
  };
}
