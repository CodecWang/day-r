import { constants } from 'node:fs';
import { access, lstat, statfs } from 'node:fs/promises';
import { join } from 'node:path';

import type { PrismaClient } from '@day-r/db';
import {
  containsPath,
  PRIVATE_DIRECTORY,
  resolveDataDirectory,
  resolveStorageDirectory,
  storageDisplayPath,
  validatePrivateDirectory,
  type StorageConfig,
} from '@day-r/queue';

import { ManagedStorageError } from '../http-errors.ts';

type Reader = Pick<PrismaClient, 'storageSettings'>;

async function readDefault(db: Reader) {
  const settings = await db.storageSettings.findUnique({ where: { id: 1 } });
  return settings?.defaultRoot ?? null;
}

async function inspectRoot(config: StorageConfig, path: string) {
  const location = {
    path,
    displayPath: storageDisplayPath(config, path),
    available: false,
    writable: false,
    freeBytes: null as number | null,
  };
  try {
    if ((await resolveStorageDirectory(config, path)) !== path)
      throw new ManagedStorageError('ROOT_UNAVAILABLE');
    location.available = true;
    const parent = join(path, PRIVATE_DIRECTORY);
    const data = await resolveDataDirectory(config);
    if (containsPath(parent, data) || containsPath(parent, config.appDataRoot))
      throw new ManagedStorageError('RESERVED_DIRECTORY');

    const existing = await lstat(parent).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (existing) {
      await validatePrivateDirectory(parent).catch((cause) => {
        throw new ManagedStorageError('RESERVED_DIRECTORY', undefined, { cause });
      });
    }
    const target = existing ? parent : path;
    const { bavail, bsize } = await statfs(target);
    location.freeBytes = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, bavail * bsize));
    if (!location.freeBytes) throw new ManagedStorageError('ROOT_FULL');
    // A privileged container can pass access(W_OK) despite a read-only mode.
    if (!((await lstat(path)).mode & 0o222) || (existing && !(existing.mode & 0o222)))
      throw new ManagedStorageError('ROOT_UNAVAILABLE');
    await access(path, constants.W_OK);
    if (existing) await access(parent, constants.R_OK | constants.W_OK | constants.X_OK);
    location.writable = true;
    return { location, error: null };
  } catch (cause) {
    const error =
      cause instanceof ManagedStorageError
        ? cause
        : new ManagedStorageError('ROOT_UNAVAILABLE', undefined, { cause });
    return { location, error };
  }
}

export async function storageLocations(db: PrismaClient, config: StorageConfig) {
  const [defaultRoot, roots] = await Promise.all([
    readDefault(db),
    Promise.all(config.storageDirs.map(async (root) => (await inspectRoot(config, root)).location)),
  ]);
  return { defaultRoot, roots };
}

async function requireRoot(config: StorageConfig, path: string) {
  if (!config.storageDirs.includes(path)) throw new ManagedStorageError('ROOT_UNAVAILABLE');
  const { error } = await inspectRoot(config, path);
  if (error) throw error;
  return path;
}

export async function setDefaultRoot(db: PrismaClient, config: StorageConfig, path: string) {
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('day-r:library', 0))`;
    const defaultRoot = await requireRoot(config, path);
    await tx.storageSettings.upsert({
      where: { id: 1 },
      create: { id: 1, defaultRoot },
      update: { defaultRoot },
    });
  });
}

export async function selectRoot(db: Reader, config: StorageConfig, override?: string) {
  const selected = override ?? (await readDefault(db));
  if (selected !== null) return requireRoot(config, selected);
  const roots = await Promise.all(config.storageDirs.map((root) => inspectRoot(config, root)));
  const usable = roots.filter(({ location }) => location.writable);
  if (usable.length > 1) throw new ManagedStorageError('DEFAULT_ROOT_REQUIRED');
  if (usable.length) return usable[0].location.path;
  const onlyError = roots.length === 1 && roots[0].error;
  if (onlyError && onlyError.code !== 'ROOT_UNAVAILABLE') throw onlyError;
  throw new ManagedStorageError('NO_WRITABLE_ROOT');
}
