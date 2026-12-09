import type { DaoClient } from './client.js';

export function createPhotoFileDao(client: Pick<DaoClient, 'photoFile'>) {
  return {
    findByPath(filePath: string) {
      return client.photoFile.findUnique({ where: { filePath } });
    },

    listByPhotoId(photoId: string) {
      return client.photoFile.findMany({ where: { photoId } });
    },

    addToPhoto(photoId: string, filePath: string) {
      return client.photoFile.create({ data: { photoId, filePath } });
    },
  };
}
