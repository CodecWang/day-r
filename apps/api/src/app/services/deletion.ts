import { randomUUID } from 'node:crypto';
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
import type { DeletionHistory, DeletionRequest } from '@day-r/dto';

import { BadRequestError, NotFoundError } from '../http-errors.ts';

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

export function createDeletionService(db: PrismaClient, library: Library) {
  return {
    async trash(photoIds: string[]) {
      return db.photo.updateMany({
        where: { ...(await visiblePhotos(db)), photoId: { in: photoIds } },
        data: { trashedAt: new Date(), trashedById: currentMember().userId },
      });
    },

    async list() {
      const rows = await db.photo.findMany({
        where: { libraryId: libraryId(), trashedAt: { not: null } },
        orderBy: [{ trashedAt: 'desc' }, { photoId: 'asc' }],
        select: {
          photoId: true,
          trashedAt: true,
          PhotoFile: {
            where: { ...(await visibleFiles(db)), missingSince: null },
            select: { fileName: true },
            orderBy: { id: 'asc' },
            take: 1,
          },
        },
      });
      return {
        items: rows.map(({ photoId, trashedAt, PhotoFile }) => ({
          photoId,
          trashedAt: trashedAt!.toISOString(),
          fileName: PhotoFile[0]?.fileName || photoId,
          available: PhotoFile.length > 0,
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
      return {
        files: await Promise.all(
          files.map(async (file) => ({
            id: file.id,
            photoId: file.photoId,
            path: file.filePath,
            sourceId: file.sourceId,
            revision: file.Source.revision,
            reason: await previewReason(file),
          })),
        ),
      };
    },

    async submit(
      { photoIds, deleteFileIds, sourceVersions }: DeletionRequest,
      purge: boolean,
      cleanup?: () => Promise<number>,
    ) {
      const { libraryId, userId } = currentMember();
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
              const { indexedSize, indexedMtimeNs, sourceId, relativePath, filePath, photoId } =
                file;
              const revision = file.Source.revision;
              if (
                blocked(file) ||
                indexedSize === null ||
                indexedMtimeNs === null ||
                !sourceVersions.some((v) => v.id === sourceId && v.revision === revision)
              )
                throw new SourceChangedError('File or source changed; preview the selection again');
              return {
                taskId,
                libraryId,
                userId,
                photoId,
                hash: file.Photo.hash,
                sourceId,
                revision,
                relativePath,
                filePath,
                fileId: file.id,
                indexedSize,
                indexedMtimeNs,
                purge,
              };
            });
            await tx.fileDeletion.createMany({ data });
          }
          if (!purge) return [];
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
          await tx.photo.deleteMany({
            where: { libraryId, photoId: { in: photoIds }, trashedAt: { not: null } },
          });
          return previews.map((row) => row.filePath);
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
