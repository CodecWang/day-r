import { createHash, randomUUID } from 'node:crypto';
import { access, constants, lstat } from 'node:fs/promises';
import { dirname } from 'node:path';

import {
  currentMember,
  libraryId,
  Prisma,
  SourceChangedError,
  visibleFiles,
  visiblePhotos,
  type Library,
  type PrismaClient,
} from '@day-r/db';
import type {
  DeletionHistory,
  DeletionRequest,
  DuplicatesQuery,
  EmptyTrashRequest,
} from '@day-r/dto';

import { BadRequestError, NotFoundError } from '../http-errors.ts';
import { photoPreview } from './photo-preview.ts';

const fileSelect = {
  id: true,
  photoId: true,
  filePath: true,
  relativePath: true,
  sourceId: true,
  missingSince: true,
  indexedSize: true,
  indexedMtimeNs: true,
  Source: {
    select: {
      revision: true,
      enabled: true,
      allowFileDeletion: true,
      Exclusions: { select: { relativePath: true } },
    },
  },
  Photo: { select: { hash: true } },
} satisfies Prisma.PhotoFileSelect;
type Copy = Prisma.PhotoFileGetPayload<{ select: typeof fileSelect }>;

function blocked(file: Copy) {
  const source = file.Source;
  if (
    !source.enabled ||
    source.Exclusions.some(({ relativePath }) => file.relativePath.startsWith(`${relativePath}/`))
  )
    return 'Source paused or path excluded';
  if (!source.allowFileDeletion) return 'Deletion disabled for this source';
  if (file.missingSince || file.indexedSize === null || file.indexedMtimeNs === null)
    return 'File unavailable or not verified; rescan first';
  return null;
}

async function previewReason(file: Copy) {
  const reason = blocked(file);
  if (reason) return reason;
  try {
    const stat = await lstat(file.filePath, { bigint: true });
    if (
      !stat.isFile() ||
      stat.nlink !== 1n ||
      stat.size !== file.indexedSize ||
      stat.mtimeNs !== file.indexedMtimeNs
    )
      return 'Linked or changed file; rescan first';
    await access(dirname(file.filePath), constants.W_OK | constants.X_OK);
    return null;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error)) throw error;
    return `File or parent directory unavailable (${error.code})`;
  }
}

async function previewCopy(file: Copy) {
  return {
    id: file.id,
    photoId: file.photoId,
    path: file.filePath,
    sourceId: file.sourceId,
    revision: file.Source.revision,
    reason: await previewReason(file),
  };
}

// Group before filtering by source: the copy to keep may be in another directory.
function indexedGroups() {
  const id = libraryId();
  return Prisma.sql`
    FROM PhotoFile f
    JOIN Photo p ON p.photoId=f.photoId AND p.libraryId=${id}
    JOIN ContentSource s ON s.id=f.sourceId AND s.libraryId=${id}
    WHERE p.trashedAt IS NULL AND s.enabled AND f.missingSince IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM ContentSourceExclusion e WHERE e.sourceId=s.id
        AND LEFT(f.relativePath, CHAR_LENGTH(e.relativePath)+1)=CONCAT(e.relativePath, '/')
      )
    GROUP BY f.photoId`;
}

async function lockPhotos(tx: Prisma.TransactionClient, ids: string[], purge: boolean) {
  const rows = await tx.$queryRaw<{ photoId: string; hash: string }[]>`
    SELECT photoId, hash FROM Photo WHERE libraryId=${libraryId()}
    AND photoId IN (${Prisma.join(ids)})
    AND trashedAt IS ${purge ? Prisma.sql`NOT NULL` : Prisma.sql`NULL`}
    ORDER BY photoId FOR UPDATE`;
  if (rows.length !== ids.length || rows.some((row) => !ids.includes(row.photoId)))
    throw new SourceChangedError('Photo selection changed; reload and confirm again');
  return rows;
}

function deletionJob(file: Copy, taskId: string, purge: boolean) {
  const { libraryId, userId } = currentMember();
  const { indexedSize, indexedMtimeNs, sourceId, relativePath, filePath, photoId } = file;
  if (blocked(file) || indexedSize === null || indexedMtimeNs === null)
    throw new SourceChangedError('File or source changed; preview the selection again');
  return {
    taskId,
    libraryId,
    userId,
    photoId,
    hash: file.Photo.hash,
    sourceId,
    revision: file.Source.revision,
    relativePath,
    filePath,
    fileId: file.id,
    indexedSize,
    indexedMtimeNs,
    purge,
  };
}

async function purgePhotos(
  tx: Prisma.TransactionClient,
  photos: { photoId: string; hash: string }[],
) {
  const { libraryId, userId } = currentMember();
  const photoIds = photos.map((photo) => photo.photoId);
  await tx.photoExclusion.createMany({
    data: photos.map(({ hash }) => ({ libraryId, hash, createdById: userId })),
  });
  const previews = await tx.thumbnail.findMany({
    where: { photoId: { in: photoIds } },
    select: { filePath: true },
  });
  await tx.album.updateMany({
    where: { libraryId, coverId: { in: photoIds } },
    data: { coverId: null },
  });
  const removed = await tx.photo.deleteMany({
    where: { libraryId, photoId: { in: photoIds }, trashedAt: { not: null } },
  });
  if (removed.count !== photos.length) throw new SourceChangedError('Trash changed; confirm again');
  return previews.map((row) => row.filePath);
}

async function emptyPlan(db: Prisma.TransactionClient, deleteFiles: boolean, lock: boolean) {
  const photos = await db.$queryRaw<{ photoId: string; hash: string; trashedAt: Date }[]>`
    SELECT photoId, hash, trashedAt FROM Photo
    WHERE libraryId=${libraryId()} AND trashedAt IS NOT NULL
    ORDER BY photoId ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
  const digest = createHash('sha256').update(JSON.stringify([libraryId(), deleteFiles, photos]));
  const eligible: Copy[] = [];
  let skipped = 0;
  if (deleteFiles) {
    for (let i = 0; i < photos.length; i += 500) {
      const files = await db.photoFile.findMany({
        where: {
          photoId: { in: photos.slice(i, i + 500).map((photo) => photo.photoId) },
          Source: { libraryId: libraryId() },
        },
        select: fileSelect,
        orderBy: { id: 'asc' },
      });
      // Limit concurrent filesystem probes on network mounts.
      for (let j = 0; j < files.length; j += 16) {
        const batch = files.slice(j, j + 16);
        const reasons = await Promise.all(batch.map(previewReason));
        for (const [index, file] of batch.entries()) {
          const allowed = reasons[index] === null;
          digest.update(
            JSON.stringify([
              file.id,
              file.photoId,
              file.filePath,
              file.sourceId,
              file.Source.revision,
              file.indexedSize?.toString(),
              file.indexedMtimeNs?.toString(),
              allowed,
            ]),
          );
          if (allowed) eligible.push(file);
          else skipped++;
        }
      }
    }
  }
  return { photos, eligible, skipped, snapshot: digest.digest('hex') };
}

export function createDeletionService(db: PrismaClient, library: Library) {
  return {
    async emptyPreview(deleteFiles: boolean) {
      const { photos, eligible, skipped, snapshot } = await emptyPlan(db, deleteFiles, false);
      return { deleteFiles, count: photos.length, eligible: eligible.length, skipped, snapshot };
    },

    async emptyTrash({ deleteFiles, snapshot }: EmptyTrashRequest, cleanup: () => Promise<number>) {
      return library.exclusive(async () => {
        const { thumbnails, count, taskId } = await db.$transaction(
          async (tx) => {
            const plan = await emptyPlan(tx, deleteFiles, true);
            if (plan.snapshot !== snapshot || !plan.photos.length)
              throw new SourceChangedError('Trash or eligible files changed; confirm again');
            const taskId = plan.eligible.length ? randomUUID() : null;
            if (taskId) {
              for (let i = 0; i < plan.eligible.length; i += 500) {
                await tx.fileDeletion.createMany({
                  data: plan.eligible
                    .slice(i, i + 500)
                    .map((file) => deletionJob(file, taskId, true)),
                });
              }
            }
            const thumbnails: string[] = [];
            for (let i = 0; i < plan.photos.length; i += 500)
              thumbnails.push(...(await purgePhotos(tx, plan.photos.slice(i, i + 500))));
            return { thumbnails, count: plan.photos.length, taskId };
          },
          { timeout: 60_000 },
        );
        if (thumbnails.length) {
          await library.rememberThumbnails(thumbnails);
          await cleanup();
        }
        return { count, taskId };
      });
    },

    async storageSummary() {
      const writable: number[] = [];
      for (const source of await library.sources()) {
        if (!source.enabled || !source.allowFileDeletion) continue;
        try {
          await access(source.path, constants.W_OK | constants.X_OK);
          writable.push(source.id);
        } catch (error) {
          if (
            !(
              error instanceof Error &&
              'code' in error &&
              ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EROFS'].includes(String(error.code))
            )
          )
            throw error;
        }
      }
      const writableSource = writable.length
        ? Prisma.sql`s.id IN (${Prisma.join(writable)})`
        : Prisma.sql`FALSE`;
      const [row] = await db.$queryRaw<
        {
          files: Prisma.Decimal | null;
          bytes: Prisma.Decimal | null;
          duplicates: Prisma.Decimal | null;
          redundant: Prisma.Decimal | null;
          reclaimable: Prisma.Decimal | null;
        }[]
      >`
        SELECT SUM(n) files, SUM(n * sizeBytes) bytes, SUM(n - 1) duplicates,
          SUM((n - 1) * sizeBytes) redundant,
          SUM(LEAST(eligible, GREATEST(verified - 1, 0)) * sizeBytes) reclaimable
        FROM (
          SELECT COUNT(*) n, COALESCE(MAX(p.fileSize), MAX(f.indexedSize), 0) sizeBytes,
            SUM(f.indexedSize IS NOT NULL AND f.indexedMtimeNs IS NOT NULL) verified,
            SUM(s.allowFileDeletion AND ${writableSource}
              AND f.indexedSize IS NOT NULL AND f.indexedMtimeNs IS NOT NULL) eligible
          ${indexedGroups()}
        ) grouped`;
      return {
        files: Number(row.files),
        bytes: Number(row.bytes),
        duplicateFiles: Number(row.duplicates),
        duplicateBytes: Number(row.redundant),
        reclaimableBytes: Number(row.reclaimable),
      };
    },

    async duplicates({ skip, take, sourceId }: DuplicatesQuery) {
      const { rows, photos } = await db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ photoId: string }[]>`
          SELECT f.photoId ${indexedGroups()}
          HAVING COUNT(*) > 1 ${sourceId ? Prisma.sql`AND MAX(f.sourceId=${sourceId})=1` : Prisma.empty}
          ORDER BY (COUNT(*) - 1) * COALESCE(MAX(p.fileSize), MAX(f.indexedSize), 0) DESC, f.photoId
          LIMIT ${take + 1} OFFSET ${skip}`;
        const photos = await tx.photo.findMany({
          where: {
            libraryId: libraryId(),
            trashedAt: null,
            photoId: { in: rows.slice(0, take).map((row) => row.photoId) },
          },
          select: {
            photoId: true,
            fileSize: true,
            blurHash: true,
            ratio: true,
            timelineAt: true,
            Thumbnail: true,
            PhotoFile: {
              where: { ...(await visibleFiles(tx)), missingSince: null },
              select: fileSelect,
              orderBy: { id: 'asc' },
            },
          },
        });
        return { rows, photos };
      });
      const byId = new Map(photos.map((photo) => [photo.photoId, photo]));
      const items = [];
      for (const { photoId } of rows.slice(0, take)) {
        const photo = byId.get(photoId);
        if (!photo || photo.PhotoFile.length < 2) continue;
        const size =
          photo.fileSize ?? photo.PhotoFile.find((file) => file.indexedSize !== null)?.indexedSize;
        items.push({
          photo: photoPreview(photo),
          bytes: size == null ? null : Number(size),
          files: await Promise.all(photo.PhotoFile.map(previewCopy)),
        });
      }
      return { items, hasMore: rows.length > take };
    },

    async trash(photoIds: string[]) {
      return db.photo.updateMany({
        where: { ...(await visiblePhotos(db)), photoId: { in: photoIds } },
        data: { trashedAt: new Date(), trashedById: currentMember().userId },
      });
    },

    async trashCount() {
      const count = await db.photo.count({
        where: { libraryId: libraryId(), trashedAt: { not: null } },
      });
      return { count };
    },

    async list() {
      const rows = await db.photo.findMany({
        where: { libraryId: libraryId(), trashedAt: { not: null } },
        orderBy: [{ trashedAt: 'desc' }, { photoId: 'asc' }],
        select: {
          photoId: true,
          trashedAt: true,
          blurHash: true,
          ratio: true,
          timelineAt: true,
          Thumbnail: true,
          PhotoFile: {
            where: { ...(await visibleFiles(db)), missingSince: null },
            select: { fileName: true },
            orderBy: { id: 'asc' },
            take: 1,
          },
        },
      });
      return {
        items: rows.map((row) => ({
          photoId: row.photoId,
          trashedAt: row.trashedAt!.toISOString(),
          fileName: row.PhotoFile[0]?.fileName || row.photoId,
          available: row.PhotoFile.length > 0,
          photo: photoPreview(row.PhotoFile.length ? row : { ...row, blurHash: '', Thumbnail: [] }),
        })),
      };
    },

    async restore(ids: string[]) {
      return db.$transaction(async (tx) => {
        await lockPhotos(tx, ids, true);
        const rows = await tx.photo.findMany({
          where: { libraryId: libraryId(), photoId: { in: ids } },
          select: {
            PhotoFile: {
              where: { ...(await visibleFiles(tx)), missingSince: null },
              select: { filePath: true },
            },
          },
        });
        for (const row of rows) {
          let available = false;
          for (const file of row.PhotoFile) {
            try {
              if ((await lstat(file.filePath)).isFile()) {
                await access(file.filePath, constants.R_OK);
                available = true;
                break;
              }
            } catch (error) {
              if (
                !(
                  error instanceof Error &&
                  'code' in error &&
                  ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(String(error.code))
                )
              )
                throw error;
            }
          }
          if (!available)
            throw new SourceChangedError('Original unavailable; reconnect the source and rescan');
        }
        return tx.photo.updateMany({
          where: { libraryId: libraryId(), photoId: { in: ids }, trashedAt: { not: null } },
          data: { trashedAt: null, trashedById: null },
        });
      });
    },

    async preview(photoIds: string[]) {
      const files = await db.photoFile.findMany({
        where: {
          photoId: { in: photoIds },
          Photo: { libraryId: libraryId() },
          Source: { libraryId: libraryId() },
        },
        select: fileSelect,
        orderBy: { id: 'asc' },
      });
      return { files: await Promise.all(files.map(previewCopy)) };
    },

    async submit(
      { photoIds, deleteFileIds, sourceVersions }: DeletionRequest,
      purge: boolean,
      cleanup?: () => Promise<number>,
    ) {
      const { libraryId } = currentMember();
      if (!purge && !deleteFileIds.length) throw new BadRequestError('Select copies to delete');
      const taskId = deleteFileIds.length ? randomUUID() : null;
      return library.exclusive(async () => {
        const thumbnails = await db.$transaction(async (tx) => {
          const photos = await lockPhotos(tx, photoIds, purge);
          if (taskId) {
            const files = await tx.photoFile.findMany({
              where: {
                id: { in: deleteFileIds },
                photoId: { in: photoIds },
                Source: { libraryId },
              },
              select: fileSelect,
            });
            if (files.length !== deleteFileIds.length) throw new NotFoundError('Selected file');
            if (!purge) {
              const retained = await tx.photoFile.findMany({
                where: {
                  ...(await visibleFiles(tx)),
                  photoId: { in: photoIds },
                  missingSince: null,
                  id: { notIn: deleteFileIds },
                },
                select: { photoId: true },
              });
              if (new Set(retained.map((file) => file.photoId)).size !== photoIds.length)
                throw new SourceChangedError('Keep a usable copy or move the photo to trash');
            }
            const data = files.map((file) => {
              if (
                !sourceVersions.some(
                  (v) => v.id === file.sourceId && v.revision === file.Source.revision,
                )
              )
                throw new SourceChangedError('File or source changed; preview the selection again');
              return deletionJob(file, taskId, purge);
            });
            await tx.fileDeletion.createMany({ data });
          }
          return purge ? purgePhotos(tx, photos) : [];
        });
        if (thumbnails.length) {
          await library.rememberThumbnails(thumbnails);
          await cleanup?.();
        }
        return { count: purge ? photoIds.length : deleteFileIds.length, taskId };
      });
    },

    async history(): Promise<DeletionHistory> {
      const rows = await db.fileDeletion.findMany({
        where: { libraryId: libraryId() },
        orderBy: { id: 'desc' },
        select: { taskId: true, id: true, filePath: true, status: true, error: true },
      });
      const groups = new Map<string, DeletionHistory['items'][number]>();
      for (const { taskId, id, filePath, status, error } of rows) {
        if (status !== 'pending' && status !== 'deleted' && status !== 'failed')
          throw new Error('Unexpected deletion status');
        const item = groups.get(taskId) ?? { taskId, files: [] };
        item.files.push({ id, path: filePath, status, error });
        groups.set(taskId, item);
      }
      return { items: [...groups.values()] };
    },

    async retry(taskId: string, fileIds: number[]) {
      const { libraryId, userId } = currentMember();
      return library.exclusive(async () => {
        const failed = await db.fileDeletion.findMany({
          where: { libraryId, taskId, id: { in: fileIds }, status: 'failed' },
        });
        if (failed.length !== fileIds.length) throw new NotFoundError('Failed deletion');
        const next = randomUUID();
        const data = failed.map(
          ({
            photoId,
            hash,
            sourceId,
            revision,
            fileId,
            filePath,
            relativePath,
            indexedSize,
            indexedMtimeNs,
            purge,
          }) => ({
            taskId: next,
            libraryId,
            userId,
            photoId,
            hash,
            sourceId,
            revision,
            fileId,
            filePath,
            relativePath,
            indexedSize,
            indexedMtimeNs,
            purge,
          }),
        );
        return db.fileDeletion.createMany({ data });
      });
    },
  };
}
