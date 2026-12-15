import { basename } from 'node:path';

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
      return client.photoFile.create({
        data: { photoId, filePath, ...origin, fileName: basename(filePath) },
      });
    },

    upsertByPath(photoId: string, filePath: string, origin: FileOrigin) {
      const data = { photoId, filePath, ...origin, fileName: basename(filePath) };
      return client.photoFile.upsert({
        where: { filePath },
        create: data,
        update: { ...data, updatedAt: new Date() },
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
