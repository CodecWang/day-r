import type { Prisma } from '../../../generated/prisma/client.js';
import type { DaoClient } from './client.js';

export type ExifData = Pick<
  Prisma.ExifCreateInput,
  'shotTime' | 'cameraMake' | 'cameraModel' | 'iso' | 'gpsLatitude' | 'gpsLongitude'
>;

export function createExifDao(client: Pick<DaoClient, 'exif'>) {
  return {
    findByPhotoId(photoId: string) {
      return client.exif.findUnique({ where: { photoId } });
    },

    upsertByPhotoId(photoId: string, data: ExifData) {
      return client.exif.upsert({
        where: { photoId },
        create: { ...data, photoId },
        update: data,
      });
    },
  };
}
