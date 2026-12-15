import { randomBytes } from 'node:crypto';

import {
  createDaos,
  createLibrary,
  EXIF_METADATA_VERSION,
  pruneOrphanPhotos,
  visibleFiles,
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
  timelineAt: Date;
  timelineLocal: Date;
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
  library: Pick<
    Library,
    | 'sources'
    | 'assertSources'
    | 'exclusive'
    | 'reconcile'
    | 'pending'
    | 'referenced'
    | 'completeDeletion'
    | 'scheduleUploadDeletion'
    | 'rememberPreviews'
    | 'rememberThumbnails'
  >;
  findTask(taskId: string): Promise<TaskRecord | null>;
  updateTask(taskId: string, data: Partial<IngestionResult> & { status?: string }): Promise<void>;
  saveImage(
    image: ImportedImage,
    albumIds: string[],
    location: { sourceId: number; relativePath: string },
  ): Promise<{ photoId: string; created: boolean; obsoleteThumbnails: string[] }>;
  filesWithin(sourceId: number): Promise<{ filePath: string }[]>;
  metadataCandidates(sourceIds: number[]): Promise<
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
    async metadataCandidates(sourceIds) {
      const files = { AND: [await visibleFiles(client), { sourceId: { in: sourceIds } }] };
      return client.photo.findMany({
        where: {
          PhotoFile: { some: files },
          OR: [{ Exif: null }, { Exif: { metadataVersion: { lt: EXIF_METADATA_VERSION } } }],
        },
        orderBy: { id: 'asc' },
        select: {
          photoId: true,
          hash: true,
          PhotoFile: { where: files, select: { filePath: true } },
        },
      });
    },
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
    async saveImage(image, albumIds, location) {
      const persist = () =>
        client.$transaction(async (tx) => {
          const dao = createDaos(tx);
          const existing = await dao.photo.findByHash(image.hash);
          const { photoId, hash, filePath, exif, thumbnails, ...metadata } = image;
          // A duplicate must not reinterpret the original shot in a new library zone.
          const { shotTime: _shot, shotOffsetMinutes: _offset, ...attributes } = exif;
          const previousFile = await dao.photoFile.findByPath(filePath);
          const photo = existing
            ? await dao.photo.update(existing.photoId, {
                ratio: metadata.ratio,
                width: metadata.width,
                height: metadata.height,
                fileSize: metadata.fileSize,
                blurHash: metadata.blurHash,
                Exif: { upsert: { create: attributes, update: attributes } },
                Thumbnail: { deleteMany: {}, createMany: { data: thumbnails } },
              })
            : await dao.photo.create({
                photoId,
                hash,
                ...metadata,
                Exif: { create: exif },
                Thumbnail: { createMany: { data: thumbnails } },
              });
          await dao.photoFile.upsertByPath(photo.photoId, filePath, location);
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
    filesWithin: (sourceId) =>
      client.photoFile.findMany({ where: { sourceId }, select: { filePath: true } }),
  };
}
