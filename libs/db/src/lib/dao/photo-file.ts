import { basename } from 'node:path';

import { libraryId } from '../scope.js';
import type { DaoClient } from './client.js';

type FileOrigin = { sourceId: number; relativePath: string };

export function createPhotoFileDao(client: Pick<DaoClient, 'photoFile'>) {
  function scope(includeTrashed = false) {
    return {
      Photo: { libraryId: libraryId(), ...(!includeTrashed && { trashedAt: null }) },
      Source: { libraryId: libraryId() },
    };
  }

  function fileData(photoId: string, filePath: string, { sourceId, ...origin }: FileOrigin) {
    return {
      ...origin,
      filePath,
      fileName: basename(filePath),
      Photo: { connect: { photoId, libraryId: libraryId() } },
      Source: { connect: { id: sourceId, libraryId: libraryId() } },
    };
  }

  return {
    findByPath(filePath: string) {
      return client.photoFile.findUnique({ where: { filePath, ...scope() } });
    },

    listByPhotoId(photoId: string) {
      return client.photoFile.findMany({ where: { photoId, ...scope() } });
    },

    addToPhoto(photoId: string, filePath: string, origin: FileOrigin) {
      return client.photoFile.create({
        data: fileData(photoId, filePath, origin),
      });
    },

    upsertByPath(photoId: string, filePath: string, origin: FileOrigin) {
      const data = fileData(photoId, filePath, origin);
      return client.photoFile.upsert({
        where: { filePath, ...scope(true) },
        create: data,
        update: { ...data, updatedAt: new Date() },
      });
    },

    listByDirectory(directoryPrefix: string) {
      return client.photoFile.findMany({
        where: { filePath: { startsWith: directoryPrefix }, ...scope() },
      });
    },

    deleteByPath(filePath: string) {
      return client.photoFile.deleteMany({ where: { filePath, ...scope() } });
    },
  };
}
