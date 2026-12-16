import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, realpath, unlink } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';

import type { Library, Prisma, PrismaClient } from '@day-r/db';
import {
  containsPath,
  resolveStorageDirectory,
  resolveWithin,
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

function failureReason(error: unknown) {
  if (error instanceof Refused) return error.message;
  switch (taskErrorCode(error)) {
    case 'permission':
      return 'No permission to read or delete the file';
    case 'storage':
      return 'File or storage unavailable or read-only; verify the mount';
    case 'database':
      return 'Database operation failed; check the original before retrying';
    default:
      return 'File deletion failed';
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

async function verifyFile(storage: StorageConfig, source: Source, file: IndexedFile, hash: string) {
  const { filePath, relativePath } = file;
  const exclusions = source.Exclusions.map((item) => item.relativePath);
  if (
    resolve(source.path) !== source.path ||
    !storage.storageDirs.some((root) => containsPath(root, source.path)) ||
    !eligible({ ...source, exclusions }, filePath) ||
    relative(source.path, filePath).split(sep).join('/') !== relativePath ||
    resolveWithin(source.path, relativePath) !== filePath ||
    relativePath.includes('\\') ||
    containsPath(storage.appDataRoot, filePath) ||
    (await resolveStorageDirectory(storage, dirname(filePath))) !== dirname(filePath)
  )
    throw new Refused('Invalid or excluded file path');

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

async function verifyCopy(
  tx: Prisma.TransactionClient,
  storage: StorageConfig,
  job: Deletion,
  sources: Source[],
) {
  const { libraryId, photoId, hash } = job;
  const locked = await tx.$queryRaw<{ photoId: string }[]>`
    SELECT photoId FROM Photo WHERE libraryId=${libraryId} AND photoId=${photoId}
      AND hash=${hash} AND trashedAt IS NULL FOR UPDATE`;
  if (locked[0]?.photoId !== photoId) throw new Refused('Photo is no longer active');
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

  for (const file of files) {
    if (file.id === job.fileId) continue;
    const source = sources.find((row) => row.id === file.sourceId && row.libraryId === libraryId);
    if (!source) continue;
    try {
      return await verifyFile(storage, source, file, hash);
    } catch (error) {
      // A stale or inaccessible copy does not count. Try the next one.
      const reason = taskErrorCode(error);
      if (!(error instanceof Refused) && reason !== 'permission' && reason !== 'storage')
        throw error;
    }
  }
  throw new Refused('No other accessible verified copy remains');
}

async function removeFile(tx: Prisma.TransactionClient, storage: StorageConfig, id: number) {
  const job = await tx.fileDeletion.findUnique({ where: { id } });
  if (!job || job.status !== 'pending') return;
  const { libraryId, userId, hash, filePath } = job;
  const owner = await tx.libraryMember.findUnique({
    where: { userId_libraryId: { userId, libraryId } },
    select: { role: true, User: { select: { systemAdmin: true } } },
  });
  if (owner?.role !== 'OWNER' || !owner.User.systemAdmin) throw new Refused('Permission revoked');
  const sources = await tx.contentSource.findMany({ include: { Exclusions: true } });
  const source = sources.find((row) => row.id === job.sourceId && row.libraryId === libraryId);
  if (!source?.allowFileDeletion || !source.enabled || source.revision !== job.revision)
    throw new Refused('Source changed or deletion disabled');
  for (const other of sources) {
    if (other.libraryId === libraryId) continue;
    const path = await realpath(other.path);
    if (
      containsPath(path, source.path) ||
      containsPath(source.path, path) ||
      containsPath(other.path, source.path) ||
      containsPath(source.path, other.path)
    )
      throw new Refused('Overlapping library sources');
  }

  let retained;
  if (job.purge) {
    const where = { libraryId_hash: { libraryId, hash } };
    if (
      !(await tx.photoExclusion.findUnique({ where })) ||
      (await tx.photo.findUnique({ where })) ||
      (await tx.photoFile.findUnique({ where: { filePath } }))
    )
      throw new Refused('Purge revoked or file referenced again');
  } else {
    retained = await verifyCopy(tx, storage, job, sources);
  }
  const target = await verifyFile(storage, source, job, hash);
  if (
    retained &&
    retained.original.dev === target.original.dev &&
    retained.original.ino === target.original.ino
  )
    throw new Refused('Copies refer to the same file');

  // Stage all writes before unlink. A failed check or unlink rolls them back.
  if (!job.purge) await tx.photoFile.delete({ where: { id: job.fileId } });
  await tx.fileDeletion.update({ where: { id }, data: { status: 'deleted', error: null } });
  await retained?.recheck();
  await target.recheck();
  await unlink(filePath);
}

export function startDeletions(
  db: PrismaClient,
  library: Pick<Library, 'exclusive'>,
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
          try {
            await db.$transaction((tx) => removeFile(tx, storage, id), {
              isolationLevel: 'Serializable',
              timeout: 60_000,
            });
          } catch (error) {
            if (!(error instanceof Refused)) report(error);
            await db.fileDeletion.updateMany({
              where: { id, status: 'pending' },
              data: {
                status: 'failed',
                error: failureReason(error),
              },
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
