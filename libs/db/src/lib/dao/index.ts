import { createAlbumPhotoDao } from './album-photo.js';
import { createAlbumDao } from './album.js';
import type { DaoClient } from './client.js';
import { createExifDao } from './exif.js';
import { createPhotoFileDao } from './photo-file.js';
import { createPhotoDao } from './photo.js';
import { createQueueTaskDao } from './queue-task.js';
import { createSettingDao } from './setting.js';
import { createTagDao } from './tag.js';
import { createThumbnailDao } from './thumbnail.js';

export {
  createAlbumDao,
  createAlbumPhotoDao,
  createExifDao,
  createPhotoDao,
  createPhotoFileDao,
  createQueueTaskDao,
  createSettingDao,
  createThumbnailDao,
  createTagDao,
};
export type { AlbumListOptions } from './album.js';
export type { DaoClient } from './client.js';
export type { ExifData } from './exif.js';
export { EXIF_METADATA_VERSION } from './exif.js';
export type { PhotoListOptions } from './photo.js';

export function createDaos(client: DaoClient) {
  return {
    album: createAlbumDao(client),
    albumPhoto: createAlbumPhotoDao(client),
    exif: createExifDao(client),
    photo: createPhotoDao(client),
    photoFile: createPhotoFileDao(client),
    queueTask: createQueueTaskDao(client),
    setting: createSettingDao(client),
    thumbnail: createThumbnailDao(client),
    tag: createTagDao(client),
  };
}
