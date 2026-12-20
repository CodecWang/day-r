import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { lstat, mkdir, open, realpath, rename } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import { withLibrary, type Library, type Prisma, type PrismaClient } from '@day-r/db';
import {
  cleanupResources,
  containsPath,
  isPrivatePath,
  libraryStorage,
  resolveDataDirectory,
  storageSourceContains,
  resolveStorageDirectory,
  resolveWithin,
  TRASH_DIRECTORY,
  type CleanupStore,
  type StorageConfig,
} from '@day-r/queue';

import { eligible } from './files.ts';
import { taskErrorCode } from './task-error.ts';

type Deletion = Prisma.FileDeletionGetPayload<object>;
type IndexedFile = Pick<Deletion, 'filePath' | 'relativePath' | 'sourceId'> & {
  indexedSize: bigint | null;
  indexedMtimeNs: bigint | null;
};
type Source = Prisma.ContentSourceGetPayload<{ include: { Exclusions: true } }>;

class Refused extends Error {}

const transactionTimeout = 60_000;

function failureReason(error: unknown) {
  if (error instanceof Refused) return error.message;
  switch (taskErrorCode(error)) {
    case 'permission':
      return 'No permission to read or move the file';
    case 'storage':
      return 'File or storage unavailable or read-only; verify the mount';
    case 'database':
      return 'Database operation failed; check the original before retrying';
    default:
      return 'File move failed';
  }
}

function checkIdentity(file: BigIntStats, original: BigIntStats) {
  if (
    !file.isFile() ||
    file.nlink !== 1n ||
    file.dev !== original.dev ||
    file.ino !== original.ino ||
    file.ctimeNs !== original.ctimeNs ||
    file.mtimeNs !== original.mtimeNs ||
    file.size !== original.size
  )
    throw new Refused('File identity changed');
}

async function verifyPath(storage: StorageConfig, source: Source, file: IndexedFile) {
  const { filePath, relativePath } = file;
  const exclusions = source.Exclusions.map((item) => item.relativePath);
  if (
    resolve(source.path) !== source.path ||
    !storageSourceContains(storage, source.path, filePath) ||
    !eligible({ ...source, managed: source.path === storage.managedRoot, exclusions }, filePath) ||
    relative(source.path, filePath).split(sep).join('/') !== relativePath ||
    resolveWithin(source.path, relativePath) !== filePath ||
    relativePath.includes('\\') ||
    (await resolveStorageDirectory(storage, dirname(filePath))) !== dirname(filePath)
  )
    throw new Refused('Invalid or excluded file path');
}

async function verifyFile(filePath: string, file: IndexedFile, hash: string) {
  const original = await lstat(filePath, { bigint: true });
  if (
    !original.isFile() ||
    original.nlink !== 1n ||
    original.size !== file.indexedSize ||
    original.mtimeNs !== file.indexedMtimeNs
  )
    throw new Refused('File changed or is not a single regular file');

  const handle = await open(
    filePath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    checkIdentity(await handle.stat({ bigint: true }), original);
    const digest = createHash('md5');
    for await (const chunk of handle.createReadStream({ autoClose: false })) digest.update(chunk);
    if (digest.digest('hex') !== hash) throw new Refused('File contents changed');
  } finally {
    await handle.close();
  }
  return {
    original,
    async recheck() {
      if ((await realpath(filePath)) !== filePath) throw new Refused('File path changed');
      checkIdentity(await lstat(filePath, { bigint: true }), original);
    },
  };
}

async function missing(path: string) {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return true;
    throw error;
  }
}

async function trashDestination(
  storage: StorageConfig,
  source: Source,
  job: Deletion,
  recovering: boolean,
) {
  if (!/^[a-zA-Z0-9_-]+$/.test(job.taskId)) throw new Refused('Invalid task identifier');
  const date = job.createdAt.toISOString().slice(0, 10);
  const shared = [TRASH_DIRECTORY, date, job.taskId];
  const parts = [...shared, String(job.id), ...job.relativePath.split('/').slice(0, -1)];
  const trash = join(source.path, TRASH_DIRECTORY);
  const data = await resolveDataDirectory(storage);
  if (containsPath(data, trash) || containsPath(trash, data))
    throw new Refused('Trash overlaps application data');

  // Only share the date/task prefix. A fresh private job directory reserves
  // the destination without relying on rename's overwrite behavior.
  let directory = source.path;
  for (const [index, part] of parts.entries()) {
    directory = join(directory, part);
    if (!recovering) {
      try {
        await mkdir(directory, { mode: 0o700 });
      } catch (error) {
        if (
          index >= shared.length ||
          !(error instanceof Error && 'code' in error && error.code === 'EEXIST')
        )
          throw error;
      }
    }
    if (!(await lstat(directory)).isDirectory() || (await realpath(directory)) !== directory)
      throw new Refused('Unsafe trash directory');
  }
  const parent = await lstat(directory, { bigint: true });
  const movedPath = join(directory, basename(job.filePath));
  return {
    movedPath,
    async recheck() {
      const current = await lstat(directory, { bigint: true });
      if (
        !current.isDirectory() ||
        current.dev !== parent.dev ||
        current.ino !== parent.ino ||
        (await realpath(directory)) !== directory ||
        !(await missing(recovering ? job.filePath : movedPath))
      )
        throw new Refused('Trash destination or original path changed');
    },
  };
}

async function verifySelection(
  tx: Prisma.TransactionClient,
  storage: StorageConfig,
  job: Deletion,
  sources: Source[],
) {
  const { libraryId, photoId, hash } = job;
  const [photo] = await tx.$queryRaw<{ photoId: string; trashedAt: Date | null }[]>`
    SELECT "photoId", "trashedAt" FROM "Photo" WHERE "libraryId"=${libraryId} AND "photoId"=${photoId}
      AND hash=${hash} FOR UPDATE`;
  if (photo?.photoId !== photoId || (photo.trashedAt !== null) !== job.purge)
    throw new Refused('Photo or trash state changed');
  const files = await tx.photoFile.findMany({ where: { photoId, missingSince: null } });
  const target = files.find((file) => file.id === job.fileId);
  if (
    !target ||
    target.sourceId !== job.sourceId ||
    target.filePath !== job.filePath ||
    target.relativePath !== job.relativePath ||
    target.indexedSize !== job.indexedSize ||
    target.indexedMtimeNs !== job.indexedMtimeNs
  )
    throw new Refused('Indexed copy changed');
  if (job.purge) return;

  for (const file of files) {
    if (file.id === job.fileId) continue;
    const source = sources.find((row) => row.id === file.sourceId && row.libraryId === libraryId);
    if (!source) continue;
    try {
      await verifyPath(storage, source, file);
      return await verifyFile(file.filePath, file, hash);
    } catch (error) {
      // A stale or inaccessible copy does not count. Try the next one.
      const reason = taskErrorCode(error);
      if (!(error instanceof Refused) && reason !== 'permission' && reason !== 'storage')
        throw error;
    }
  }
  throw new Refused('No other accessible verified copy remains');
}

async function moveFile(
  tx: Prisma.TransactionClient,
  storage: StorageConfig,
  id: number,
  attempt: { deadline: number; reconcile: boolean },
) {
  const job = await tx.fileDeletion.findUnique({ where: { id } });
  if (!job || job.status !== 'pending') return;
  const { libraryId, userId, photoId, hash, filePath } = job;
  const owner = await tx.libraryMember.findUnique({
    where: { userId_libraryId: { userId, libraryId } },
    select: {
      role: true,
      User: { select: { systemAdmin: true } },
      Library: { select: { managedPath: true } },
    },
  });
  if (owner?.role !== 'OWNER') throw new Refused('Permission revoked');
  storage = libraryStorage(storage, owner.Library.managedPath);
  const sources = await tx.contentSource.findMany({ include: { Exclusions: true } });
  const source = sources.find((row) => row.id === job.sourceId && row.libraryId === libraryId);
  if (!source?.enabled || source.revision !== job.revision)
    throw new Refused('Source changed or paused');
  if (!owner.User.systemAdmin && source.path !== storage.managedRoot)
    throw new Refused('Permission revoked');
  for (const other of sources) {
    if (other.libraryId === libraryId) continue;
    const path = await realpath(other.path);
    if (path === other.path && isPrivatePath(path) !== isPrivatePath(source.path)) continue;
    if (
      containsPath(path, source.path) ||
      containsPath(source.path, path) ||
      containsPath(other.path, source.path) ||
      containsPath(source.path, other.path)
    )
      throw new Refused('Overlapping library sources');
  }

  const retained = await verifySelection(tx, storage, job, sources);
  await verifyPath(storage, source, job);
  const recovering = await missing(filePath);
  const destination = await trashDestination(storage, source, job, recovering);
  const { movedPath } = destination;
  const target = await verifyFile(recovering ? movedPath : filePath, job, hash);
  if (
    retained &&
    retained.original.dev === target.original.dev &&
    retained.original.ino === target.original.ino
  )
    throw new Refused('Copies refer to the same file');

  // Stage the outbox update before the final checks; rename failure rolls it back.
  await tx.fileDeletion.update({
    where: { id },
    data: { status: 'moved', movedPath, error: null },
  });
  await retained?.recheck();
  await target.recheck();
  await destination.recheck();
  if (performance.now() >= attempt.deadline) throw new Refused('File move timed out');
  // The transaction can expire while the filesystem operation is in flight.
  attempt.reconcile = true;
  if (!recovering) {
    try {
      await rename(filePath, movedPath);
    } catch (error) {
      attempt.reconcile = false;
      throw error;
    }
  }

  await tx.photoFile.delete({ where: { id: job.fileId } });
  if (!job.purge || (await tx.photoFile.count({ where: { photoId } }))) return;

  await tx.album.updateMany({ where: { libraryId, coverId: photoId }, data: { coverId: null } });
  const removed = await tx.photo.delete({
    where: { photoId, libraryId, hash, trashedAt: { not: null }, PhotoFile: { none: {} } },
    select: { Thumbnail: { select: { filePath: true } } },
  });
  return { libraryId, thumbnails: removed.Thumbnail.map((row) => row.filePath) };
}

export function startDeletions(
  db: PrismaClient,
  library: CleanupStore & Pick<Library, 'rememberThumbnails'>,
  storage: StorageConfig,
  report: (error: unknown) => void,
) {
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  async function poll() {
    try {
      const pending = await db.fileDeletion.findMany({
        where: { status: 'pending' },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 10,
      });
      for (const { id } of pending) {
        if (closed) break;
        await library.exclusive(async () => {
          if (closed) return;
          const attempt = { deadline: performance.now() + transactionTimeout, reconcile: false };
          let removed;
          try {
            removed = await db.$transaction((tx) => moveFile(tx, storage, id, attempt), {
              isolationLevel: 'Serializable',
              timeout: transactionTimeout,
            });
          } catch (error) {
            attempt.deadline = 0;
            if (!(error instanceof Refused)) report(error);
            // A commit failure after rename must retry with the same job ID.
            if (attempt.reconcile) return;
            await db.fileDeletion.updateMany({
              where: { id, status: 'pending' },
              data: {
                status: 'failed',
                error: failureReason(error),
              },
            });
            return;
          }
          if (removed?.thumbnails.length) {
            const { libraryId, thumbnails } = removed;
            await withLibrary(libraryId, async () => {
              await library.rememberThumbnails(thumbnails);
              await cleanupResources(library, storage.appDataRoot, report);
            });
          }
        });
      }
    } catch (error) {
      report(error);
    }
    if (!closed)
      timer = setTimeout(() => {
        running = poll();
      }, 2000);
  }
  let running = poll();
  return {
    async close() {
      closed = true;
      clearTimeout(timer);
      await running;
    },
  };
}
