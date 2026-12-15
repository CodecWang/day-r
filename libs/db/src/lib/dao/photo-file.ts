import type { DaoClient } from './client.js';

type FileOrigin = { sourceId: number; relativePath: string };

export function createPhotoFileDao(client: Pick<DaoClient, 'photoFile'>) {
  return {
    findByPath(filePath: string) {
      return client.photoFile.findUnique({ where: { filePath } });
    },

    listByPhotoId(photoId: string) {
      return client.photoFile.findMany({ where: { photoId } });
    },

    addToPhoto(photoId: string, filePath: string, origin: FileOrigin) {
      return client.photoFile.create({ data: { photoId, filePath, ...origin } });
    },

    upsertByPath(photoId: string, filePath: string, origin: FileOrigin) {
      return client.photoFile.upsert({
        where: { filePath },
        create: { photoId, filePath, ...origin },
        update: { photoId, ...origin, updatedAt: new Date() },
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
