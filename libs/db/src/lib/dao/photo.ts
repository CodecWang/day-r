import { Prisma } from '../../../generated/prisma/client.js';
import { visibleFiles, visiblePhotos } from '../visibility.js';
import type { DaoClient } from './client.js';
import { photoDetailsInclude, photoSelect } from './select-fields.js';

const photoListSelect = { ...photoSelect, timelineLocal: true, createdAt: true } as const;

export type PhotoListOptions = Pick<
  Prisma.PhotoFindManyArgs,
  'where' | 'orderBy' | 'cursor' | 'skip' | 'take'
>;

export function createPhotoDao(
  client: Pick<DaoClient, 'photo' | 'exif' | 'photoTag' | 'contentSource' | '$queryRaw'>,
) {
  async function scope(where?: Prisma.PhotoWhereInput) {
    const visible = await visiblePhotos(client);
    return where ? { AND: [visible, where] } : visible;
  }

  return {
    async lockByPhotoIds(photoIds: string[]) {
      const rows = await client.$queryRaw<{ photoId: string }[]>(Prisma.sql`
        SELECT photoId FROM Photo WHERE photoId IN (${Prisma.join(photoIds)})
        ORDER BY photoId FOR UPDATE
      `);
      return client.photo.findMany({
        where: await scope({ photoId: { in: rows.map(({ photoId }) => photoId) } }),
        select: { photoId: true },
      });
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

    async listDates(field: 'timelineAt' | 'createdAt', filters?: Prisma.PhotoWhereInput) {
      const where = await scope(filters);
      return field === 'timelineAt'
        ? (await client.photo.findMany({ where, select: { timelineLocal: true } })).map(
            ({ timelineLocal }) => timelineLocal,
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

    async findByPhotoId(photoId: string, prioritizePreview = false) {
      const files = await visibleFiles(client);
      const photo = await client.photo.findUnique({
        where: { photoId, PhotoFile: { some: files } },
        include: { ...photoDetailsInclude, PhotoFile: { where: files } },
      });
      if (prioritizePreview && photo && photo.previewVersion < 1 && !photo.previewRequestedAt) {
        await client.photo.updateMany({
          where: { photoId, previewVersion: { lt: 1 }, previewRequestedAt: null },
          data: { previewRequestedAt: new Date() },
        });
      }
      return photo;
    },

    async list(options: PhotoListOptions = {}) {
      return client.photo.findMany({
        ...options,
        where: await scope(options.where),
        select: photoListSelect,
      });
    },

    async listByAlbumId(albumId: string, options: PhotoListOptions = {}) {
      return client.photo.findMany({
        ...options,
        where: {
          AlbumPhoto: { some: { albumId } },
          AND: await scope(options.where),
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
