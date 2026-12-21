import { lstat, mkdir, mkdtemp, realpath, rename, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import type { FastifyBaseLogger } from 'fastify';

import {
  currentMember,
  SourceChangedError,
  type Library,
  type Prisma,
  type PrismaClient,
} from '@day-r/db';
import { cleanupResources, TRASH_DIRECTORY, type StorageConfig } from '@day-r/queue';

import { NotFoundError, ManagedStorageError } from '../http-errors.ts';
import { validateManagedPath } from './private-library.ts';

async function lockLibrary(tx: Prisma.TransactionClient) {
  const { libraryId, userId } = currentMember();
  await tx.$queryRaw`SELECT id FROM "Library" WHERE id = ${libraryId} FOR UPDATE`;
  const owner = await tx.libraryMember.findUnique({
    where: { userId_libraryId: { libraryId, userId } },
    select: { role: true },
  });
  if (owner?.role !== 'OWNER' || libraryId === 1) throw new NotFoundError('Library');
  return { libraryId, userId };
}

export async function transferLibrary(db: PrismaClient, target: number) {
  await db.$transaction(async (tx) => {
    const { libraryId, userId } = await lockLibrary(tx);
    const promoted = await tx.libraryMember.updateMany({
      where: { libraryId, userId: target, role: { not: 'OWNER' } },
      data: { role: 'OWNER' },
    });
    if (!promoted.count) throw new NotFoundError('Member');
    await tx.libraryMember.update({
      where: { userId_libraryId: { libraryId, userId } },
      data: { role: 'EDITOR' },
    });
  });
}

export async function deletionPreview(db: Prisma.TransactionClient) {
  const { libraryId } = currentMember();
  const row = await db.library.findUniqueOrThrow({
    where: { id: libraryId },
    select: {
      name: true,
      managedPath: true,
      _count: {
        select: {
          Photos: true,
          Albums: true,
          Members: true,
          Tasks: { where: { status: { in: ['pending', 'running'] } } },
        },
      },
      Index: { select: { busy: true, download: true, uninstall: true } },
    },
  });
  const pending = await db.fileDeletion.count({ where: { libraryId, status: 'pending' } });
  return {
    name: row.name,
    photos: row._count.Photos,
    albums: row._count.Albums,
    members: row._count.Members,
    managed: !!row.managedPath,
    busy: !!(
      row._count.Tasks ||
      pending ||
      row.Index?.busy ||
      row.Index?.download ||
      row.Index?.uninstall
    ),
  };
}

async function recycleManaged(storage: StorageConfig, path: string) {
  await validateManagedPath(storage, path);
  const trash = join(dirname(dirname(path)), TRASH_DIRECTORY);
  await mkdir(trash, { recursive: true, mode: 0o700 });
  if ((await realpath(trash)) !== trash) throw new ManagedStorageError('RESERVED_DIRECTORY');
  const destination = await mkdtemp(join(trash, 'library-'));
  const moved = join(destination, basename(path));
  try {
    await rename(path, moved);
    return moved;
  } catch (error) {
    await rmdir(destination);
    throw error;
  }
}

export async function deleteLibrary(
  db: PrismaClient,
  library: Library,
  storage: StorageConfig,
  input: { name: string },
  logger: FastifyBaseLogger,
) {
  return library.exclusive(async () => {
    const { libraryId, managedPath } = currentMember();
    let moved: string | undefined;
    const previews = await db
      .$transaction(
        async (tx) => {
          await lockLibrary(tx);
          const preview = await deletionPreview(tx);
          if (preview.name !== input.name || preview.busy)
            throw new SourceChangedError('Library changed or has active tasks');
          const files = await tx.thumbnail.findMany({
            where: { Photo: { libraryId } },
            select: { filePath: true },
          });
          await tx.album.deleteMany({ where: { libraryId } });
          await tx.photo.deleteMany({ where: { libraryId } });
          await tx.tag.deleteMany({ where: { libraryId } });
          await tx.person.deleteMany({ where: { indexId: libraryId } });
          await tx.faceIndex.deleteMany({ where: { id: libraryId } });
          await tx.semanticIndex.deleteMany({ where: { id: libraryId } });
          await tx.queueTask.deleteMany({ where: { libraryId } });
          await tx.fileDeletion.deleteMany({ where: { libraryId } });
          await tx.contentSource.deleteMany({ where: { libraryId } });
          await tx.library.delete({
            where: { id: libraryId, AND: { managedPath: managedPath ?? null } },
          });
          // Move last so a filesystem failure rolls back all library changes.
          if (managedPath) moved = await recycleManaged(storage, managedPath);
          return files;
        },
        { timeout: 60_000 },
      )
      .catch(async (error: unknown) => {
        // A lost commit acknowledgement must not put deleted originals back.
        if (
          moved &&
          managedPath &&
          (await db.library.count({ where: { id: libraryId, managedPath } }))
        ) {
          const occupied = await lstat(managedPath).catch((cause: NodeJS.ErrnoException) => {
            if (cause.code !== 'ENOENT') throw cause;
          });
          if (occupied)
            throw new AggregateError([error], 'Rollback blocked by a new library directory');
          await rename(moved, managedPath);
          await rmdir(dirname(moved));
        }
        throw error;
      });
    await library.rememberThumbnails(previews.map(({ filePath }) => filePath));
    const remaining = await cleanupResources(library, storage.appDataRoot, (error, message) =>
      logger.warn({ err: error }, message),
    );
    return { ok: true, cleanupPending: remaining > 0 };
  });
}
