import type {
  BatchResult,
  PhotoDetailDto,
  PhotoFilterOptionsDto,
  PhotoListDto,
  PhotoListQuery,
  PhotoTimelineEntry,
  PhotoTimelineQuery,
} from '@day-r/dto';
import type { Database } from '../database.ts';
import { NotFoundError } from '../http-errors.ts';
import { groupByDate } from './group-by-date.ts';
import { photoPreview } from './photo-preview.ts';
import { photoFilterWhere } from './photo-filters.ts';

export function createPhotoService(database: Database) {
  async function checkAlbum(albumId?: string) {
    if (albumId !== undefined && !(await database.daos.album.findByAlbumId(albumId))) {
      throw new NotFoundError('Album');
    }
  }

  return {
    async filterOptions(albumId?: string): Promise<PhotoFilterOptionsDto> {
      await checkAlbum(albumId);
      return database.daos.photo.listCameraOptions(photoFilterWhere({}, albumId));
    },

    async list(query: PhotoListQuery, albumId?: string): Promise<PhotoListDto> {
      const where = photoFilterWhere(query);
      const options = {
        ...(where && { where }),
        orderBy: [{ [query.orderBy]: query.order }, { photoId: query.order }],
        skip: query.skip,
        take: query.take,
      };
      await checkAlbum(albumId);

      const [photos, total] = await Promise.all([
        albumId === undefined
          ? database.daos.photo.list(options)
          : database.daos.photo.listByAlbumId(albumId, options),
        database.daos.photo.count(photoFilterWhere(query, albumId)),
      ]);

      const groups = groupByDate(
        photos,
        (photo) => photo[query.orderBy],
        query.timeline,
        query.order,
      ).map(({ title, items }) => ({
        title,
        photos: items.map((photo) => ({
          ...photoPreview(photo),
          ...(query.orderBy === 'createdAt' && { createdAt: photo.createdAt.toISOString() }),
        })),
      }));
      return { groups, total, skip: query.skip, take: query.take };
    },

    async timeline(query: PhotoTimelineQuery, albumId?: string): Promise<PhotoTimelineEntry[]> {
      await checkAlbum(albumId);
      const dates = await database.daos.photo.listDates(query.orderBy, photoFilterWhere(query, albumId));
      let offset = 0;
      return groupByDate(dates, (date) => date, 'month', query.order).map(
        ({ title: month, items }) => {
          const entry = { month, offset };
          offset += items.length;
          return entry;
        },
      );
    },

    async findByPhotoId(photoId: string): Promise<PhotoDetailDto> {
      const photo = await database.daos.photo.findByPhotoId(photoId);
      if (!photo) {
        throw new NotFoundError('Photo');
      }

      return {
        ...photoPreview(photo),
        modifiedTime: photo.modifiedTime.toISOString(),
        exif:
          photo.Exif === null
            ? null
            : {
                shotTime: photo.Exif.shotTime?.toISOString() ?? null,
                cameraMake: photo.Exif.cameraMake,
                cameraModel: photo.Exif.cameraModel,
                iso: photo.Exif.iso,
                gpsLatitude: photo.Exif.gpsLatitude,
                gpsLongitude: photo.Exif.gpsLongitude,
              },
      };
    },

    deleteByPhotoIds(photoIds: string[]): Promise<BatchResult> {
      return database.transaction(async (dao) => {
        await dao.album.clearCoversByPhotoIds(photoIds);
        return dao.photo.deleteByPhotoIds(photoIds);
      });
    },
  };
}

export type PhotoService = ReturnType<typeof createPhotoService>;
