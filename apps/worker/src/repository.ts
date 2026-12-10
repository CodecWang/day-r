import { createDaos, Prisma, type ExifData, type PrismaClient } from '@day-r/db';
import type { IngestionResult } from '@day-r/queue';

export interface ImportedImage {
  photoId: string;
  hash: string;
  filePath: string;
  ratio: number;
  blurHash: string;
  birthTime: Date;
  modifiedTime: Date;
  exif: ExifData;
  thumbnails: {
    filePath: string;
    type: string;
    size: number;
    width: number;
    height: number;
    format: string;
  }[];
}

export interface TaskRecord extends IngestionResult {
  status: string;
}

export interface WorkerRepository {
  findPhotoDirs(): Promise<string | null>;
  findTask(taskId: string): Promise<TaskRecord | null>;
  updateTask(taskId: string, data: Partial<IngestionResult> & { status?: string }): Promise<void>;
  saveImage(
    image: ImportedImage,
    albumIds: string[],
  ): Promise<{ photoId: string; created: boolean }>;
  filesWithin(prefix: string): Promise<{ filePath: string }[]>;
  removeFile(filePath: string): Promise<void>;
}

export function createWorkerRepository(client: PrismaClient): WorkerRepository {
  const dao = createDaos(client);
  return {
    async findPhotoDirs() {
      const setting = await dao.setting.findByKey('photoDirs');
      return setting?.value ?? null;
    },
    findTask: (taskId) => dao.queueTask.findByTaskId(taskId),
    async updateTask(taskId, data) {
      await dao.queueTask.update(taskId, data);
    },
    async saveImage(image, albumIds) {
      const persist = () =>
        client.$transaction(async (tx) => {
          const dao = createDaos(tx);
          const existing = await dao.photo.findByHash(image.hash);
          const { photoId, hash, filePath, exif, thumbnails, ...metadata } = image;
          const photo = existing
            ? await dao.photo.update(existing.photoId, {
                ratio: metadata.ratio,
                blurHash: metadata.blurHash,
                Exif: { upsert: { create: exif, update: exif } },
                Thumbnail: { deleteMany: {}, createMany: { data: thumbnails } },
              })
            : await dao.photo.create({
                photoId,
                hash,
                ...metadata,
                Exif: { create: exif },
                Thumbnail: { createMany: { data: thumbnails } },
              });
          await dao.photoFile.upsertByPath(photo.photoId, filePath);
          for (const albumId of albumIds) {
            await dao.albumPhoto.addPhotos(albumId, [photo.photoId]);
            await dao.album.setCoverIfEmpty(albumId, photo.photoId);
          }
          return { photoId: photo.photoId, created: existing === null };
        });
      try {
        return await persist();
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
          throw error;
        }
        return persist();
      }
    },
    filesWithin: (prefix) => dao.photoFile.listByDirectory(prefix),
    async removeFile(filePath) {
      await dao.photoFile.deleteByPath(filePath);
    },
  };
}
