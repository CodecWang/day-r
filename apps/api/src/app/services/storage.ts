import { constants } from 'node:fs';
import { access, lstat, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { photoDirectoriesSchema } from '@day-r/dto';
import {
  containsPath,
  faceModelFiles,
  isTrashPath,
  resolveDataDirectory,
  resolveStorageDirectory,
  resolveUploadDirectory,
  semanticFiles,
  semanticModelFolder,
  StorageAccessError,
  storageDisplayPath,
  type StorageConfig,
} from '@day-r/queue';

import { BadRequestError } from '../http-errors.ts';

async function modelBytes(path: string) {
  const file = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  return file?.isFile() ? file.size : 0;
}

function isReadOnly(error: unknown) {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'EACCES' || error.code === 'EPERM' || error.code === 'EROFS')
  );
}

export function createStorageService(config: StorageConfig) {
  function location(path: string) {
    const displayPath = storageDisplayPath(config, path);
    return displayPath === path ? { path } : { path, displayPath };
  }
  return {
    location,
    async modelStorage() {
      const root = join(config.appDataRoot, 'models');
      const [detector, standard, light, ...semantic] = await Promise.all([
        modelBytes(join(root, faceModelFiles.detector.name)),
        modelBytes(join(root, faceModelFiles.standard.name)),
        modelBytes(join(root, faceModelFiles.light.name)),
        ...Object.keys(semanticFiles).map((name) =>
          modelBytes(join(root, semanticModelFolder, name)),
        ),
      ]);
      return { detector, standard, light, semantic: semantic.reduce((sum, size) => sum + size, 0) };
    },
    source: (path: string) => resolveStorageDirectory(config, path),
    uploadTarget(path: string, photoDirs: unknown) {
      return resolveUploadDirectory(config, path, photoDirs);
    },
    roots() {
      return { roots: config.storageDirs.map(location) };
    },
    async validatePhotoDirs(value: unknown, allowEmpty = true) {
      const parsed = photoDirectoriesSchema.safeParse(value);
      if (allowEmpty && Array.isArray(value) && value.length === 0) return [];
      if (!parsed.success)
        throw new BadRequestError('photoDirs must be an array of 1-100 directory paths');
      for (const path of parsed.data) await resolveStorageDirectory(config, path);
      return [...new Set(parsed.data.map((path) => resolve(path)))];
    },
    async createDirectory(inputPath: string, name: string) {
      const parent = await resolveStorageDirectory(config, inputPath, true);
      const path = join(resolve(inputPath), name);
      const target = join(parent, name);
      if (isTrashPath(target)) throw new BadRequestError('Trash directory is reserved');
      if (
        containsPath(config.appDataRoot, path) ||
        containsPath(await resolveDataDirectory(config), target)
      )
        throw new BadRequestError('Application data directory is reserved');
      try {
        await mkdir(target);
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return null;
        if (isReadOnly(error))
          throw new StorageAccessError('unavailable', 'Directory is not writable', {
            cause: error,
          });
        throw error;
      }
      return { path };
    },
    async browse(inputPath: string) {
      const resolvedPath = await resolveStorageDirectory(config, inputPath);
      const path = resolve(inputPath);
      const entries = await readdir(resolvedPath, { withFileTypes: true });
      const dataPath = await resolveDataDirectory(config);
      const root = config.storageDirs.find((root) => containsPath(root, path));
      const directories = entries
        .filter(
          (entry) =>
            entry.isDirectory() &&
            !isTrashPath(entry.name) &&
            !containsPath(config.appDataRoot, join(path, entry.name)) &&
            !containsPath(dataPath, join(resolvedPath, entry.name)),
        )
        .map((entry) => ({ name: entry.name, path: join(path, entry.name) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      let writable = true;
      try {
        await access(resolvedPath, constants.W_OK);
      } catch (error) {
        if (!isReadOnly(error)) throw error;
        writable = false;
      }
      return {
        ...location(path),
        parent: path === root ? null : dirname(path),
        writable,
        directories,
      };
    },
  };
}
export type StorageService = ReturnType<typeof createStorageService>;
