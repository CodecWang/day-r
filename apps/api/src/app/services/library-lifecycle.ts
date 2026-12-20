import { mkdir, mkdtemp, realpath, rename, rmdir } from 'node:fs/promises';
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

import { BadRequestError, NotFoundError, ManagedStorageError } from '../http-errors.ts';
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
  try {
    await rename(path, join(destination, basename(path)));
  } catch (error) {
    await rmdir(destination);
    throw error;
  }
}

export async function deleteLibrary(
  db: PrismaClient,
  library: Library,
  storage: StorageConfig,
  input: { name: string; deleteManaged: boolean },
  logger: FastifyBaseLogger,
) {
  return library.exclusive(async () => {
    const { libraryId, managedPath } = currentMember();
    if (input.deleteManaged) {
      if (!managedPath) throw new BadRequestError('No managed originals');
      await validateManagedPath(storage, managedPath);
    }
    const previews = await db.$transaction(
      async (tx) => {
        await lockLibrary(tx);
        const preview = await deletionPreview(tx);
        if (preview.name !== input.name || preview.busy)
          throw new SourceChangedError('Library changed or has active tasks');
        // Keep a durable recovery entry until the requested disk move has succeeded.
        if (managedPath)
          await tx.retainedLibrary.create({
            data: { id: libraryId, path: managedPath, name: preview.name },
          });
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
        return files;
      },
      { timeout: 60_000 },
    );

    let cleanupPending = false;
    if (input.deleteManaged && managedPath) {
      try {
        await recycleManaged(storage, managedPath);
        await db.retainedLibrary.delete({ where: { id: libraryId } });
      } catch (error) {
        logger.error(
          { err: error, libraryId },
          'Library removed but managed storage cleanup failed',
        );
        cleanupPending = true;
      }
    }
    await library.rememberThumbnails(previews.map(({ filePath }) => filePath));
    const remaining = await cleanupResources(library, storage.appDataRoot, (error, message) =>
      logger.warn({ err: error }, message),
    );
    return { ok: true, cleanupPending: cleanupPending || remaining > 0 };
  });
}

export async function restoreLibrary(
  db: PrismaClient,
  storage: StorageConfig,
  id: number,
  userId: number,
  sessionId: string,
) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('day-r:library', 0))`;
    const row = await tx.retainedLibrary.delete({ where: { id } });
    await validateManagedPath(storage, row.path);
    const library = await tx.library.create({
      data: {
        name: row.name,
        managedPath: row.path,
        Members: { create: { userId, role: 'OWNER' } },
        Sources: { create: { path: row.path } },
      },
    });
    await tx.session.update({ where: { id: sessionId }, data: { activeLibraryId: library.id } });
    return { libraryId: library.id };
  });
}
