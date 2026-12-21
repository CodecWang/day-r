import { randomBytes } from 'node:crypto';
import { lstat, mkdir, open, readdir, realpath, rmdir, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import type { Prisma, PrismaClient } from '@day-r/db';
import { MAX_STORAGE_PATH_BYTES, photoDirectoriesSchema, type StorageBrowseDto } from '@day-r/dto';
import {
  containsPath,
  isPrivatePath,
  isTrashPath,
  libraryStorage,
  PRIVATE_DIRECTORY,
  PRIVATE_MARKER,
  PRIVATE_MARKER_CONTENT,
  resolveStorageDirectory,
  StorageAccessError,
  validatePrivateDirectory,
  type StorageConfig,
} from '@day-r/queue';

import { ManagedStorageError } from '../http-errors.ts';
import { selectRoot } from './storage-management.ts';

export { setDefaultRoot, storageLocations } from './storage-management.ts';

function safeName(name: string) {
  const clean = name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_ -]+/gu, '-');
  let result = '';
  for (const char of clean) {
    if (Buffer.byteLength(result + char) > 246) break;
    result += char;
  }
  return result.replace(/^[ -]+|[ -]+$/g, '') || 'Library';
}

export async function validateManagedPath(config: StorageConfig, path: string): Promise<void> {
  const parent = dirname(path);
  const name = basename(path);
  if (
    !config.storageDirs.some((root) => join(root, PRIVATE_DIRECTORY) === parent) ||
    resolve(path) !== path ||
    !/-[0-9a-f]{8}$/.test(name) ||
    safeName(name.slice(0, -9)) !== name.slice(0, -9) ||
    Buffer.byteLength(path) > MAX_STORAGE_PATH_BYTES
  )
    throw new StorageAccessError('invalid', 'Invalid managed directory');
  const canonical = await resolveStorageDirectory(libraryStorage(config, path), path);
  if (canonical !== path) throw new StorageAccessError('invalid', 'Invalid managed directory');
}

type Identity = { dev: bigint; ino: bigint };
type Undo = () => Promise<void>;

async function unchanged(path: string, identity: Identity) {
  const current = await lstat(path, { bigint: true });
  return (
    current.dev === identity.dev && current.ino === identity.ino && (await realpath(path)) === path
  );
}

async function prepareParent(parent: string, undo: Undo[]) {
  const created = await mkdir(parent, { mode: 0o700 }).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error;
      return false;
    },
  );
  if (created) {
    const identity = await lstat(parent, { bigint: true });
    if (!identity.isDirectory() || (await realpath(parent)) !== parent)
      throw new ManagedStorageError('RESERVED_DIRECTORY');
    const marker = join(parent, PRIVATE_MARKER);
    let owned: Identity | undefined;
    undo.push(async () => {
      if (!(await unchanged(parent, identity))) return;
      const entries = await readdir(parent);
      if (
        owned &&
        entries.length === 1 &&
        entries[0] === PRIVATE_MARKER &&
        (await unchanged(marker, owned))
      )
        await unlink(marker);
      await rmdir(parent);
    });
    const file = await open(marker, 'wx', 0o600);
    try {
      owned = await file.stat({ bigint: true });
      await file.writeFile(PRIVATE_MARKER_CONTENT);
    } finally {
      await file.close();
    }
  }
  await validatePrivateDirectory(parent).catch((cause) => {
    throw new ManagedStorageError('RESERVED_DIRECTORY', undefined, { cause });
  });
}

function overlaps(left: string, right: string) {
  return containsPath(left, right) || containsPath(right, left);
}

async function externalSources(db: Pick<PrismaClient, 'contentSource'>, excludeLibrary?: number) {
  const sources = await db.contentSource.findMany({
    ...(excludeLibrary !== undefined && { where: { libraryId: { not: excludeLibrary } } }),
    select: { path: true, Library: { select: { managedPath: true } } },
  });
  return sources.filter((row) => row.path !== row.Library.managedPath).map((row) => row.path);
}

export async function sourceConflict(
  db: PrismaClient,
  path: string,
  excludeLibrary?: number,
): Promise<StorageBrowseDto['sourceConflict']> {
  const existing = (await externalSources(db, excludeLibrary)).find((other) =>
    overlaps(other, path),
  );
  if (!existing) return undefined;
  if (existing === path) return 'exact';
  return containsPath(existing, path) ? 'inside' : 'contains';
}

async function externalPaths(config: StorageConfig, paths: string[], reserved: string[]) {
  if (!photoDirectoriesSchema.safeParse(paths).success)
    throw new StorageAccessError('invalid', 'Select 1-100 existing directories');
  const selected: string[] = [];
  for (const path of paths) {
    if (
      path !== resolve(path) ||
      isPrivatePath(path) ||
      isTrashPath(path) ||
      Buffer.byteLength(path) > MAX_STORAGE_PATH_BYTES ||
      (await resolveStorageDirectory(config, path)) !== path
    )
      throw new StorageAccessError('invalid', 'Invalid external directory');
    if (reserved.some((other) => overlaps(other, path)))
      throw new ManagedStorageError('SOURCE_IN_USE');
    if (selected.some((other) => overlaps(other, path))) throw new ManagedStorageError('CONFLICT');
    selected.push(path);
  }
  return paths;
}

async function provision(
  tx: Prisma.TransactionClient,
  config: StorageConfig,
  root: string,
  name: string,
  reserved: string[],
  undo: Undo[],
) {
  const parent = join(root, PRIVATE_DIRECTORY);
  // External sources may cover the deployment root, but never the private subtree.
  if (reserved.some((path) => containsPath(parent, path)))
    throw new ManagedStorageError('CONFLICT');
  const prefix = safeName(name);
  for (let attempt = 0; attempt < 5; attempt++) {
    const path = join(parent, `${prefix}-${randomBytes(4).toString('hex')}`);
    if (Buffer.byteLength(path) > MAX_STORAGE_PATH_BYTES)
      throw new StorageAccessError('invalid', 'Managed directory path is too long');
    if (
      (await tx.retainedLibrary.findUnique({ where: { path } })) ||
      (await tx.library.findUnique({ where: { managedPath: path } }))
    )
      continue;
    try {
      if ((await realpath(root)) !== root) throw new ManagedStorageError('ROOT_UNAVAILABLE');
      await prepareParent(parent, undo);
      try {
        await mkdir(path, { mode: 0o700 });
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'EEXIST') continue;
        throw error;
      }
      const identity = await lstat(path, { bigint: true });
      undo.push(async () => {
        if (identity.isDirectory() && (await unchanged(path, identity))) await rmdir(path);
      });
      await resolveStorageDirectory(libraryStorage(config, path), path, true);
      return path;
    } catch (cause) {
      if (cause instanceof ManagedStorageError) throw cause;
      const full =
        cause instanceof Error &&
        'code' in cause &&
        (cause.code === 'ENOSPC' || cause.code === 'EDQUOT');
      throw new ManagedStorageError(full ? 'ROOT_FULL' : 'ROOT_UNAVAILABLE', undefined, { cause });
    }
  }
  throw new ManagedStorageError('CONFLICT');
}

export async function createPrivateLibrary(
  db: PrismaClient,
  userId: number,
  name: string,
  config: StorageConfig,
  options: { root?: string; paths?: string[] } = {},
): Promise<number> {
  const undo: Undo[] = [];
  try {
    return await db.$transaction(async (tx) => {
      // Serialize with content-source reconfiguration, including disabled sources.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('day-r:library', 0))`;
      if (options.root !== undefined || options.paths !== undefined) {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { systemAdmin: true },
        });
        if (!user?.systemAdmin || (options.paths !== undefined && options.root !== undefined))
          throw new StorageAccessError('invalid', 'Invalid library storage selection');
      }
      const reserved = await externalSources(tx);
      let managedPath: string | null = null;
      let paths: string[];
      if (options.paths === undefined) {
        const root = await selectRoot(tx, config, options.root);
        managedPath = await provision(tx, config, root, name, reserved, undo);
        paths = [managedPath];
      } else {
        paths = await externalPaths(config, options.paths, reserved);
      }
      const { id } = await tx.library.create({
        data: {
          name,
          managedPath,
          Members: { create: { userId, role: 'OWNER' } },
          Sources: { create: paths.map((path) => ({ path, enabled: true })) },
        },
        select: { id: true },
      });
      return id;
    });
  } catch (error) {
    // Never recursively remove directories: replacements or new files must survive rollback.
    for (const cleanup of undo.reverse()) await cleanup().catch(() => undefined);
    throw error;
  }
}
