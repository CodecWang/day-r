import type { Prisma } from '../../../generated/prisma/client.js';
import { visiblePhotos } from '../visibility.js';
import type { DaoClient } from './client.js';

export const EXIF_METADATA_VERSION = 2;

export type ExifData = Pick<
  Prisma.ExifCreateInput,
  | 'shotTime'
  | 'shotOffsetMinutes'
  | 'cameraMake'
  | 'cameraModel'
  | 'iso'
  | 'exposureTime'
  | 'fNumber'
  | 'metadataVersion'
  | 'gpsLatitude'
  | 'gpsLongitude'
>;

export function createExifDao(client: Pick<DaoClient, 'exif' | 'contentSource'>) {
  return {
    async findByPhotoId(photoId: string) {
      return client.exif.findUnique({ where: { photoId, Photo: await visiblePhotos(client) } });
    },

    upsertByPhotoId(photoId: string, data: ExifData) {
      return client.exif.upsert({
        where: { photoId },
        create: { ...data, photoId },
        update: { ...data, updatedAt: new Date() },
      });
    },
  };
}
