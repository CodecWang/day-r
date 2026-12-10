import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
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
    uploadTarget(hostPath: string, photoDirs: unknown) {
      return resolveUploadDirectory(config, hostPath, photoDirs);
    },
    roots() {
      return { roots: config.roots.map(({ path }) => ({ path })) };
    },
    async validatePhotoDirs(value: unknown, allowEmpty = true) {
      const parsed = photoDirectoriesSchema.safeParse(value);
      if (allowEmpty && Array.isArray(value) && value.length === 0) return [];
      if (!parsed.success)
        throw new BadRequestError('photoDirs must be an array of 1-100 directory paths');
      for (const path of parsed.data) await resolveStorageDirectory(config, path);
      return [...new Set(parsed.data.map((path) => resolve(path)))];
    },
    async browse(hostPath: string) {
      const mountedPath = await resolveStorageDirectory(config, hostPath);
      const path = resolve(hostPath);
      const entries = await readdir(mountedPath, { withFileTypes: true });
      const dataPath = await resolveDataDirectory(config);
      const root = config.roots.find((root) => containsPath(root.path, path));
      const directories = entries
        .filter(
          (entry) =>
            entry.isDirectory() &&
            !containsPath(config.data.path, join(path, entry.name)) &&
            !containsPath(dataPath, join(mountedPath, entry.name)),
        )
        .map((entry) => ({ name: entry.name, path: join(path, entry.name) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { path, parent: path === root?.path ? null : dirname(path), directories };
    },
  };
}
export type StorageService = ReturnType<typeof createStorageService>;
