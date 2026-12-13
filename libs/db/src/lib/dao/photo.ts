import { Prisma } from '../../../generated/prisma/client.js';
import type { DaoClient } from './client.js';
import { photoDetailsInclude, photoSelect } from './select-fields.js';

const photoListSelect = { ...photoSelect, createdAt: true } as const;

export type PhotoListOptions = Pick<
  Prisma.PhotoFindManyArgs,
  'where' | 'orderBy' | 'cursor' | 'skip' | 'take'
>;

export function createPhotoDao(
  client: Pick<DaoClient, 'photo' | 'exif' | 'photoTag' | '$queryRaw'>,
) {
  return {
    async lockByPhotoIds(photoIds: string[]) {
      return client.$queryRaw<{ photoId: string }[]>(Prisma.sql`
        SELECT photoId FROM Photo WHERE photoId IN (${Prisma.join(photoIds)})
        ORDER BY photoId FOR UPDATE
      `);
    },

    updateAttributes(photoIds: string[], rating?: number | null) {
      return client.photo.updateMany({
        where: { photoId: { in: photoIds } },
        data: { ...(rating !== undefined && { rating }), updatedAt: new Date() },
      });
    },

    async addTags(photoIds: string[], tagIds: string[]) {
      const data = photoIds.flatMap((photoId) => tagIds.map((tagId) => ({ photoId, tagId })));
      for (let index = 0; index < data.length; index += 1000) {
        await client.photoTag.createMany({
          data: data.slice(index, index + 1000),
          skipDuplicates: true,
        });
      }
    },

    removeTags(photoIds: string[], tagIds?: string[]) {
      return client.photoTag.deleteMany({
        where: { photoId: { in: photoIds }, ...(tagIds && { tagId: { in: tagIds } }) },
      });
    },

    async listCameraOptions(where?: Prisma.PhotoWhereInput) {
      const cameras = await client.exif.groupBy({
        by: ['cameraMake', 'cameraModel', 'iso', 'exposureTime', 'fNumber'],
        where: { Photo: where },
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

    count(where?: Prisma.PhotoWhereInput) {
      return client.photo.count({ where });
    },

    async listDates(field: 'birthTime' | 'createdAt', where?: Prisma.PhotoWhereInput) {
      return field === 'birthTime'
        ? (await client.photo.findMany({ where, select: { birthTime: true } })).map(
            ({ birthTime }) => birthTime,
          )
        : (await client.photo.findMany({ where, select: { createdAt: true } })).map(
            ({ createdAt }) => createdAt,
          );
    },

    findByHash(hash: string) {
      return client.photo.findUnique({
        where: { hash },
        include: photoDetailsInclude,
      });
    },

    findByPhotoId(photoId: string) {
      return client.photo.findUnique({
        where: { photoId },
        include: photoDetailsInclude,
      });
    },

    list(options: PhotoListOptions = {}) {
      return client.photo.findMany({ ...options, select: photoListSelect });
    },

    listByAlbumId(albumId: string, options: PhotoListOptions = {}) {
      return client.photo.findMany({
        ...options,
        where: {
          AlbumPhoto: { some: { albumId } },
          AND: options.where,
        },
        select: photoListSelect,
      });
    },

    create(data: Prisma.PhotoCreateInput) {
      return client.photo.create({ data });
    },

    update(photoId: string, data: Prisma.PhotoUpdateInput) {
      return client.photo.update({ where: { photoId }, data });
    },

    deleteByPhotoIds(photoIds: string[]) {
      return client.photo.deleteMany({
        where: { photoId: { in: photoIds } },
      });
    },
  };
}
