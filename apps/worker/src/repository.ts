import { randomBytes } from 'node:crypto';

import {
  createDaos,
  createLibrary,
  EXIF_METADATA_VERSION,
  libraryId,
  visibleFiles,
  Prisma,
  type ExifData,
  type Library,
  type PrismaClient,
} from '@day-r/db';
import type { IngestionResult, TaskErrorCode } from '@day-r/queue';

export const PREVIEW_VERSION = 3;

// Version 1 already has all static tiers. Only potential animations need another pass.
export const outdatedPreviews = {
  OR: [
    { previewVersion: { lt: 1 } },
    { previewVersion: 2, Thumbnail: { some: { type: 'an' } } },
    {
      previewVersion: 1,
      PhotoFile: {
        some: { OR: [{ fileName: { endsWith: '.gif' } }, { fileName: { endsWith: '.webp' } }] },
      },
    },
  ],
} satisfies Prisma.PhotoWhereInput;

export interface ImageMetadata {
  timelineAt?: Date;
  timelineLocal?: Date;
  fileSize: bigint;
  width: number;
  height: number;
  exif: ExifData;
}

export interface ImportedImage extends ImageMetadata {
  assetId: string;
  previewVersion: number;
  animationLimited?: boolean;
  fingerprint?: Fingerprint;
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

export type CachedAsset = Prisma.MediaAssetGetPayload<object> & {
  thumbnails: ImportedImage['thumbnails'];
  complete: boolean;
};

export interface Fingerprint {
  indexedSize: bigint;
  indexedMtimeNs: bigint;
}

type ImageLocation = {
  sourceId: number;
  relativePath: string;
  filePath: string;
  fingerprint: Fingerprint;
};
type PhotoState = 'new' | 'active' | 'trashed';
type MaintenancePhoto = {
  photoId: string;
  hash: string;
  PhotoFile: { filePath: string }[];
};
type ScanProgress = {
  phase: string | null;
  unchanged: number;
  updated: number;
  duplicates: number;
  removed: number;
};

export interface TaskRecord extends IngestionResult {
  status: string;
}

export interface WorkerRepository {
  library: Pick<
    Library,
    | 'sources'
    | 'assertSources'
    | 'exclusive'
    | 'withAssetLock'
    | 'reconcile'
    | 'pending'
    | 'referenced'
    | 'completeDeletion'
    | 'scheduleUploadDeletion'
    | 'rememberPreviews'
    | 'rememberThumbnails'
  >;
  findTask(taskId: string, type: string): Promise<TaskRecord | null>;
  updateTask(
    taskId: string,
    data: Partial<IngestionResult & ScanProgress> & {
      status?: string;
      errorCode?: TaskErrorCode;
      errorItem?: string;
    },
  ): Promise<void>;
  lookupFiles(paths: string[]): Promise<
    {
      filePath: string;
      indexedSize: bigint | null;
      indexedMtimeNs: bigint | null;
      missingSince: Date | null;
      sourceId: number;
      Photo: {
        hash: string;
        trashedAt: Date | null;
        Thumbnail: { filePath: string; size: number }[];
      };
    }[]
  >;
  photoState(hash: string): Promise<PhotoState>;
  findAsset(assetId: string): Promise<CachedAsset | null>;
  requestedPreviews(): Promise<string[]>;
  invalidatePreviews(hash: string): Promise<void>;
  deferMissing(paths: string[]): Promise<string[]>;
  previewCandidates(sourceIds: number[], force: boolean): Promise<MaintenancePhoto[]>;
  savePreviews(photoId: string, image: ImportedImage): Promise<boolean>;
  saveImage(
    image: ImportedImage | { hash: string },
    albumIds: string[],
    target: ImageLocation | (() => Promise<ImageLocation>),
  ): Promise<{ photoId: string; created: boolean; obsoleteThumbnails: string[] } | null>;
  filesWithin(sourceId: number): Promise<{ filePath: string }[]>;
  metadataCandidates(sourceIds: number[], force?: boolean): Promise<MaintenancePhoto[]>;
  saveMetadata(
    photoId: string,
    hash: string,
    metadata: ImageMetadata,
    force?: boolean,
  ): Promise<boolean>;
}

async function lookupHash(client: Prisma.TransactionClient, hash: string) {
  return client.photo.findUnique({
    where: { libraryId_hash: { libraryId: libraryId(), hash } },
    select: { photoId: true, trashedAt: true },
  });
}

async function saveAsset(tx: Prisma.TransactionClient, image: ImportedImage) {
  const { assetId, width, height, fileSize, blurHash, exif } = image;
  const fields = {
    width,
    height,
    fileSize,
    blurHash,
    previewVersion: PREVIEW_VERSION,
    animationLimited: !!image.animationLimited,
    metadataVersion: exif.metadataVersion ?? 0,
    shotTime: exif.shotTime ?? null,
    shotLocal: exif.shotTime ? image.timelineLocal : null,
    shotOffsetMinutes: exif.shotOffsetMinutes ?? null,
    captureTimeSource: exif.captureTimeSource ?? 'modified',
    cameraMake: exif.cameraMake ?? null,
    cameraModel: exif.cameraModel ?? null,
    iso: exif.iso ?? null,
    exposureTime: exif.exposureTime ?? null,
    fNumber: exif.fNumber ?? null,
    gpsLatitude: exif.gpsLatitude ?? null,
    gpsLongitude: exif.gpsLongitude ?? null,
  };
  await tx.mediaAsset.upsert({
    where: { id: assetId },
    create: { id: assetId, ...fields },
    update: fields,
  });
}

export function createWorkerRepository(client: PrismaClient): WorkerRepository {
  const dao = createDaos(client);
  // Each library owns its in-memory deletion retries across concurrent queue lanes.
  const libraries = new Map<number, Library>();
  function currentLibrary() {
    const id = libraryId();
    let library = libraries.get(id);
    if (!library) {
      library = createLibrary(client);
      libraries.set(id, library);
    }
    return library;
  }
  const ownedFile = () => ({
    Photo: { libraryId: libraryId() },
    Source: { libraryId: libraryId() },
  });

  return {
    get library() {
      return currentLibrary();
    },
    findTask: (taskId, type) =>
      client.queueTask.findUnique({ where: { taskId, type, libraryId: libraryId() } }),
    async updateTask(taskId, data) {
      if (data.status !== 'completed' && data.status !== 'partial') {
        await dao.queueTask.update(taskId, data);
        return;
      }
      await client.$transaction(async (tx) => {
        const previous = await tx.queueTask.findUniqueOrThrow({
          where: { taskId, libraryId: libraryId() },
        });
        await createDaos(tx).queueTask.update(taskId, data);
        // Cleanup can update the same terminal record again.
        if (previous.status !== 'running' || !['scan', 'upload'].includes(previous.type)) return;
        const [enabled] = await tx.$queryRaw<{ model: string }[]>`
          SELECT model FROM "FaceIndex" WHERE id=${libraryId()} AND enabled AND error IS NULL FOR UPDATE`;
        if (
          enabled &&
          (await tx.photo.findFirst({
            where: {
              libraryId: libraryId(),
              trashedAt: null,
              PhotoFile: { some: await visibleFiles(tx) },
              FaceScan: { none: { model: enabled.model } },
            },
            select: { id: true },
          })) &&
          !(await tx.queueTask.count({
            where: { libraryId: libraryId(), type: 'face-recognition', status: 'pending' },
          }))
        ) {
          await tx.queueTask.create({
            data: {
              libraryId: libraryId(),
              type: 'face-recognition',
              taskId: randomBytes(6).toString('base64url'),
            },
          });
        }
      });
    },
    lookupFiles(paths) {
      return client.photoFile.findMany({
        where: { ...ownedFile(), filePath: { in: paths } },
        select: {
          filePath: true,
          sourceId: true,
          indexedSize: true,
          indexedMtimeNs: true,
          missingSince: true,
          Photo: {
            select: {
              hash: true,
              trashedAt: true,
              Thumbnail: { select: { filePath: true, size: true } },
            },
          },
        },
      });
    },
    async photoState(hash) {
      const photo = await lookupHash(client, hash);
      return !photo ? 'new' : photo.trashedAt ? 'trashed' : 'active';
    },
    async findAsset(id) {
      // Only encoder outputs are reusable. Never select another library's IDs, paths or edits.
      const asset = await client.mediaAsset.findUnique({
        where: { id, previewVersion: PREVIEW_VERSION, metadataVersion: EXIF_METADATA_VERSION },
        include: {
          Photos: {
            where: { previewVersion: { in: [0, PREVIEW_VERSION] } },
            orderBy: { previewVersion: 'desc' },
            take: 1,
            select: {
              previewVersion: true,
              Thumbnail: {
                select: {
                  filePath: true,
                  type: true,
                  format: true,
                  size: true,
                  width: true,
                  height: true,
                },
              },
            },
          },
        },
      });
      if (!asset) return null;
      const { Photos, ...metadata } = asset;
      const ref = Photos[0];
      if (!ref?.Thumbnail.length) return null;
      return {
        ...metadata,
        complete: ref.previewVersion === PREVIEW_VERSION,
        thumbnails: ref.Thumbnail,
      };
    },
    async requestedPreviews() {
      const requested = await client.photo.findMany({
        where: {
          libraryId: libraryId(),
          trashedAt: null,
          previewRequestedAt: { not: null },
          previewVersion: { lt: 1 },
        },
        orderBy: { previewRequestedAt: 'asc' },
        select: { photoId: true },
      });
      return requested.map((photo) => photo.photoId);
    },
    async invalidatePreviews(hash) {
      await client.photo.updateMany({
        where: { libraryId: libraryId(), trashedAt: null, hash, previewVersion: { gte: 1 } },
        data: { previewVersion: 0, previewRequestedAt: new Date() },
      });
    },
    async deferMissing(paths) {
      const confirmed: string[] = [];
      const cutoff = new Date(Date.now() - 15 * 60_000);
      for (let i = 0; i < paths.length; i += 200) {
        const filePath = { in: paths.slice(i, i + 200) };
        await client.photoFile.updateMany({
          where: { ...ownedFile(), filePath, missingSince: null },
          data: { missingSince: new Date() },
        });
        const rows = await client.photoFile.findMany({
          where: { ...ownedFile(), filePath, missingSince: { lte: cutoff } },
          select: { filePath: true },
        });
        confirmed.push(...rows.map((row) => row.filePath));
      }
      return confirmed;
    },
    async previewCandidates(sourceIds, force) {
      const files = { AND: [await visibleFiles(client), { sourceId: { in: sourceIds } }] };
      return client.photo.findMany({
        where: {
          libraryId: libraryId(),
          trashedAt: null,
          PhotoFile: { some: files },
          ...(!force && outdatedPreviews),
        },
        orderBy: { id: 'asc' },
        select: {
          photoId: true,
          hash: true,
          PhotoFile: { where: files, select: { filePath: true } },
        },
      });
    },
    async savePreviews(photoId, image) {
      const obsolete = await client.$transaction(async (tx) => {
        const old = await tx.photo.findUnique({
          where: { libraryId: libraryId(), trashedAt: null, photoId, hash: image.hash },
          select: { Thumbnail: { select: { filePath: true } } },
        });
        if (!old) return null;
        await saveAsset(tx, image);
        await tx.photo.update({
          where: { libraryId: libraryId(), trashedAt: null, photoId },
          data: {
            assetId: image.assetId,
            previewVersion: image.previewVersion,
            previewRequestedAt: null,
            blurHash: image.blurHash,
            Thumbnail: { deleteMany: {}, createMany: { data: image.thumbnails } },
          },
        });
        return old.Thumbnail.filter(
          (t) => !image.thumbnails.some((n) => n.filePath === t.filePath),
        ).map((t) => t.filePath);
      });
      if (!obsolete) return false;
      await currentLibrary().rememberThumbnails(obsolete);
      return true;
    },
    async metadataCandidates(sourceIds, force) {
      const files = { AND: [await visibleFiles(client), { sourceId: { in: sourceIds } }] };
      return client.photo.findMany({
        where: {
          libraryId: libraryId(),
          trashedAt: null,
          PhotoFile: { some: files },
          ...(!force && {
            OR: [{ Exif: null }, { Exif: { metadataVersion: { lt: EXIF_METADATA_VERSION } } }],
          }),
        },
        orderBy: { id: 'asc' },
        select: {
          photoId: true,
          hash: true,
          PhotoFile: { where: files, select: { filePath: true } },
        },
      });
    },
    async saveMetadata(photoId, hash, { exif, timelineAt, timelineLocal, ...original }, force) {
      return client.$transaction(async (tx) => {
        const dao = createDaos(tx);
        await dao.photo.lockByPhotoIds([photoId]);
        const photo = await tx.photo.findUnique({
          where: { libraryId: libraryId(), trashedAt: null, photoId },
          select: {
            hash: true,
            Exif: {
              select: {
                metadataVersion: true,
                shotTime: true,
                shotOffsetMinutes: true,
                captureTimeSource: true,
              },
            },
          },
        });
        if (
          !photo ||
          photo.hash !== hash ||
          (!force && (photo.Exif?.metadataVersion ?? 0) >= EXIF_METADATA_VERSION)
        )
          return false;
        // A refresh may see a renamed copy or a different library time zone.
        // Fill missing dates without reinterpreting an existing camera clock.
        const previous = photo.Exif;
        const keep = previous?.shotTime;
        await tx.photo.update({
          where: { libraryId: libraryId(), trashedAt: null, photoId },
          data: keep ? original : { ...original, timelineAt, timelineLocal },
        });
        await dao.exif.upsertByPhotoId(
          photoId,
          keep
            ? {
                ...exif,
                shotTime: previous.shotTime,
                shotOffsetMinutes: previous.shotOffsetMinutes,
                captureTimeSource: previous.captureTimeSource,
              }
            : exif,
        );
        return true;
      });
    },
    async saveImage(image, albumIds, target) {
      const upload = typeof target === 'function';
      const persist = () =>
        client.$transaction(
          async (tx) => {
            const dao = createDaos(tx);
            // Trash can update the photo without taking the library lock. Serialize that
            // update with the upload copy so rejection never leaves a new original.
            if (upload) {
              await tx.$queryRaw`SELECT "photoId" FROM "Photo"
              WHERE "libraryId"=${libraryId()} AND hash=${image.hash} FOR UPDATE`;
            }
            const existing = await lookupHash(tx, image.hash);
            if (upload && existing?.trashedAt) return null;
            let photo = existing;
            if (!photo) {
              if (!('thumbnails' in image)) {
                // A purge won the lock. Leave any surviving original for a fresh scan.
                if (!upload) return null;
                throw new Error('Photo disappeared before linking; retry required');
              }
              const {
                photoId,
                hash,
                filePath: _file,
                fingerprint: _fingerprint,
                animationLimited: _animationLimited,
                exif,
                thumbnails,
                ...metadata
              } = image;
              await saveAsset(tx, image);
              photo = await dao.photo.create({
                photoId,
                hash,
                ...metadata,
                Exif: { create: exif },
                Thumbnail: { createMany: { data: thumbnails } },
              });
            }
            const { filePath, fingerprint, ...location } = upload ? await target() : target;
            const origin = { ...location, ...fingerprint, missingSince: null };
            await dao.photoFile.upsertByPath(photo.photoId, filePath, origin);
            if (upload) {
              // Reusing an identical destination can preserve even a queued copy's file ID.
              await tx.fileDeletion.updateMany({
                where: { libraryId: libraryId(), hash: image.hash, filePath, status: 'pending' },
                data: { status: 'failed', error: 'File referenced again by upload' },
              });
            }
            for (const albumId of albumIds) {
              await dao.albumPhoto.addPhotos(albumId, [photo.photoId]);
              await dao.album.setCoverIfEmpty(albumId, photo.photoId);
            }
            return {
              photoId: photo.photoId,
              created: existing === null,
              obsoleteThumbnails: [],
            };
          },
          { timeout: 60_000 },
        );
      try {
        return await persist();
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
          throw error;
        }
        return persist();
      }
    },
    filesWithin: (sourceId) =>
      client.photoFile.findMany({
        where: { ...ownedFile(), sourceId },
        select: { filePath: true },
      }),
  };
}
