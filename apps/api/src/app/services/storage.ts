import { readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

import { photoDirectoriesSchema } from '@day-r/dto';
import {
  containsPath,
  resolveDataDirectory,
  resolveStorageDirectory,
  resolveUploadDirectory,
  type StorageConfig,
} from '@day-r/queue';

import { BadRequestError } from '../http-errors.ts';

export function createStorageService(config: StorageConfig) {
  return {
    source: (path: string) => resolveStorageDirectory(config, path),
    async runtimePath(path: string) {
      const root = config.storageDirs.find((root) => containsPath(root, path));
      if (!root) throw new BadRequestError('Source is outside configured storage roots');
      const resolvedRoot = await resolveStorageDirectory(config, root);
      return resolve(resolvedRoot, relative(root, path));
    },
    uploadTarget(path: string, photoDirs: unknown) {
      return resolveUploadDirectory(config, path, photoDirs);
    },
    roots() {
      return { roots: config.storageDirs.map((path) => ({ path })) };
    },
    async validatePhotoDirs(value: unknown, allowEmpty = true) {
      const parsed = photoDirectoriesSchema.safeParse(value);
      if (allowEmpty && Array.isArray(value) && value.length === 0) return [];
      if (!parsed.success)
        throw new BadRequestError('photoDirs must be an array of 1-100 directory paths');
      for (const path of parsed.data) await resolveStorageDirectory(config, path);
      return [...new Set(parsed.data.map((path) => resolve(path)))];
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
            !containsPath(config.appDataRoot, join(path, entry.name)) &&
            !containsPath(dataPath, join(resolvedPath, entry.name)),
        )
        .map((entry) => ({ name: entry.name, path: join(path, entry.name) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { path, parent: path === root ? null : dirname(path), directories };
    },
  };
}
export type StorageService = ReturnType<typeof createStorageService>;
