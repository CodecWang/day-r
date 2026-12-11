import type { BatchResult, PhotoDetailDto, PhotoListDto, PhotoListQuery } from '@day-r/dto';
import type { Database } from '../database.ts';
import { NotFoundError } from '../http-errors.ts';
import { groupByDate } from './group-by-date.ts';
import { photoPreview } from './photo-preview.ts';

export function createPhotoService(database: Database) {
  return {
    async list(query: PhotoListQuery, albumId?: string): Promise<PhotoListDto> {
      const options = {
        orderBy: { [query.orderBy]: query.order },
        skip: query.skip,
        take: query.take,
      };
      if (albumId !== undefined && !(await database.daos.album.findByAlbumId(albumId))) {
        throw new NotFoundError('Album');
      }

      const [photos, total] = await Promise.all([
        albumId === undefined
          ? database.daos.photo.list(options)
          : database.daos.photo.listByAlbumId(albumId, options),
        database.daos.photo.count(
          albumId === undefined ? undefined : { AlbumPhoto: { some: { albumId } } },
        ),
      ]);

      const groups = groupByDate(
        photos,
        (photo) => photo.birthTime,
        query.timeline,
        query.order,
      ).map(({ title, items }) => ({
        title,
        photos: items.map(photoPreview),
      }));
      return { groups, total, skip: query.skip, take: query.take };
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
