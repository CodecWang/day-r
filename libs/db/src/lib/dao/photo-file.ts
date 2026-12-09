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

    upsertByPath(photoId: string, filePath: string) {
      return client.photoFile.upsert({
        where: { filePath },
        create: { photoId, filePath },
        update: { photoId, updatedAt: new Date() },
      });
    },

    listByDirectory(directoryPrefix: string) {
      return client.photoFile.findMany({ where: { filePath: { startsWith: directoryPrefix } } });
    },

    deleteByPath(filePath: string) {
      return client.photoFile.deleteMany({ where: { filePath } });
    },
  };
}
