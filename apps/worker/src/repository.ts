import { randomBytes } from 'node:crypto';

import {
  createDaos,
  createLibrary,
  EXIF_METADATA_VERSION,
  pruneOrphanPhotos,
  Prisma,
  type ExifData,
  type Library,
  type PrismaClient,
} from '@day-r/db';
import type { IngestionResult } from '@day-r/queue';

export interface ImageMetadata {
  fileSize: bigint;
  width: number;
  height: number;
  exif: ExifData;
}

export interface ImportedImage extends ImageMetadata {
  photoId: string;
  hash: string;
  filePath: string;
  ratio: number;
  blurHash: string;
  birthTime: Date;
  modifiedTime: Date;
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
  library: Library;
  findPhotoDirs(): Promise<string | null>;
  findTask(taskId: string): Promise<TaskRecord | null>;
  updateTask(taskId: string, data: Partial<IngestionResult> & { status?: string }): Promise<void>;
  saveImage(
    image: ImportedImage,
    albumIds: string[],
  ): Promise<{ photoId: string; created: boolean; obsoleteThumbnails: string[] }>;
  filesWithin(prefix: string): Promise<{ filePath: string }[]>;
  metadataCandidates(): Promise<
    {
      photoId: string;
      hash: string;
      PhotoFile: { filePath: string }[];
    }[]
  >;
  saveMetadata(photoId: string, hash: string, metadata: ImageMetadata): Promise<boolean>;
}

export function createWorkerRepository(client: PrismaClient): WorkerRepository {
  const dao = createDaos(client);
  const library = createLibrary(client);

  return {
    library,
    async findPhotoDirs() {
      const setting = await dao.setting.findByKey('photoDirs');
      return setting?.value ?? null;
    },
    findTask: (taskId) => dao.queueTask.findByTaskId(taskId),
    async updateTask(taskId, data) {
      if (data.status !== 'completed' && data.status !== 'partial') {
        await dao.queueTask.update(taskId, data);
        return;
      }
      await client.$transaction(async (tx) => {
        const previous = await tx.queueTask.findUniqueOrThrow({ where: { taskId } });
        await createDaos(tx).queueTask.update(taskId, data);
        // Cleanup can update the same terminal record again.
        if (previous.status !== 'running' || previous.type === 'metadata-refresh') return;
        const enabled = await tx.$queryRaw<{ id: number }[]>`
          SELECT id FROM FaceIndex WHERE id=1 AND enabled=1 AND error IS NULL FOR UPDATE`;
        if (enabled.length) {
          await tx.queueTask.create({
            data: { type: 'face-recognition', taskId: randomBytes(6).toString('base64url') },
          });
        }
      });
    },
    metadataCandidates: () =>
      client.photo.findMany({
        where: {
          OR: [{ Exif: null }, { Exif: { metadataVersion: { lt: EXIF_METADATA_VERSION } } }],
        },
        orderBy: { id: 'asc' },
        select: { photoId: true, hash: true, PhotoFile: { select: { filePath: true } } },
      }),
    async saveMetadata(photoId, hash, { exif, ...original }) {
      return client.$transaction(async (tx) => {
        const dao = createDaos(tx);
        await dao.photo.lockByPhotoIds([photoId]);
        const photo = await tx.photo.findUnique({
          where: { photoId },
          select: { hash: true, Exif: { select: { metadataVersion: true } } },
        });
        if (
          !photo ||
          photo.hash !== hash ||
          (photo.Exif?.metadataVersion ?? 0) >= EXIF_METADATA_VERSION
        )
          return false;
        await tx.photo.update({ where: { photoId }, data: original });
        await dao.exif.upsertByPhotoId(photoId, exif);
        return true;
      });
    },
    async saveImage(image, albumIds) {
      const persist = () =>
        client.$transaction(async (tx) => {
          const dao = createDaos(tx);
          const existing = await dao.photo.findByHash(image.hash);
          const { photoId, hash, filePath, exif, thumbnails, ...metadata } = image;
          const previousFile = await dao.photoFile.findByPath(filePath);
          const photo = existing
            ? await dao.photo.update(existing.photoId, {
                ratio: metadata.ratio,
                width: metadata.width,
                height: metadata.height,
                fileSize: metadata.fileSize,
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
          const obsoleteThumbnails =
            existing?.Thumbnail.filter(
              (old) => !thumbnails.some((current) => current.filePath === old.filePath),
            ).map((old) => old.filePath) ?? [];
          if (previousFile && previousFile.photoId !== photo.photoId)
            obsoleteThumbnails.push(
              ...(await pruneOrphanPhotos(tx, [previousFile.photoId])).thumbnails,
            );
          for (const albumId of albumIds) {
            await dao.albumPhoto.addPhotos(albumId, [photo.photoId]);
            await dao.album.setCoverIfEmpty(albumId, photo.photoId);
          }
          return {
            photoId: photo.photoId,
            created: existing === null,
            obsoleteThumbnails,
          };
        });
      const save = async () => {
        const result = await persist();
        await library.rememberThumbnails(result.obsoleteThumbnails);
        return result;
      };
      try {
        return await save();
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
          throw error;
        }
        return save();
      }
    },
    filesWithin: (prefix) => dao.photoFile.listByDirectory(prefix),
  };
}
