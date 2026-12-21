import { constants } from 'node:fs';
import { access, lstat, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { currentMember, type Library, type PrismaClient, type SourceRecord } from '@day-r/db';
import { photoDirectoriesSchema } from '@day-r/dto';
import {
  containsPath,
  faceModelFiles,
  isPrivatePath,
  isTrashPath,
  libraryStorage,
  resolveDataDirectory,
  resolveStorageDirectory,
  resolveUploadDirectory,
  semanticFiles,
  semanticModelFolder,
  StorageAccessError,
  storageDisplayPath,
  storageRoot,
  storageSourceContains,
  type StorageConfig,
} from '@day-r/queue';

import { BadRequestError } from '../http-errors.ts';
import { sourceConflict } from './private-library.ts';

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

export function createStorageService(
  config: StorageConfig,
  library: Pick<Library, 'sources'>,
  db?: PrismaClient,
) {
  const scoped = () => libraryStorage(config, currentMember().managedPath);
  function eligibleSource({ enabled, path }: SourceRecord) {
    return enabled && storageSourceContains(scoped(), path, path);
  }
  function location(path: string) {
    const displayPath = storageDisplayPath(config, path);
    return displayPath === path ? { path } : { path, displayPath };
  }
  async function browser(path: string) {
    const storage = scoped();
    const root = storageRoot(storage, path);
    if (root && root !== storage.managedRoot && currentMember().systemAdmin)
      return { storage, root, excluded: () => false };
    const source = (await library.sources()).find(
      (row) => row.enabled && storageSourceContains(storage, row.path, path),
    );
    const excluded = (child: string) =>
      !!source?.exclusions.some((item) => containsPath(join(source.path, item), child));
    if (!root || !source || excluded(path))
      throw new StorageAccessError('invalid', 'Directory outside enabled content sources');
    return { storage, root: source.path, excluded };
  }
  return {
    eligibleSource,
    sourceContains: (source: string, path: string) => storageSourceContains(scoped(), source, path),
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
    exclusion: (path: string) => resolveStorageDirectory(scoped(), path),
    uploadTarget(path: string, photoDirs: unknown) {
      return resolveUploadDirectory(scoped(), path, photoDirs);
    },
    async roots() {
      if (currentMember().systemAdmin) return { roots: config.storageDirs.map(location) };
      const sources = await library.sources();
      return {
        roots: sources.filter(eligibleSource).map(({ path }) => location(path)),
      };
    },
    async validatePhotoDirs(value: unknown, allowEmpty = true) {
      const parsed = photoDirectoriesSchema.safeParse(value);
      if (allowEmpty && Array.isArray(value) && value.length === 0) return [];
      if (!parsed.success)
        throw new BadRequestError('photoDirs must be an array of 1-100 directory paths');
      for (const path of parsed.data) await resolveStorageDirectory(scoped(), path);
      return [...new Set(parsed.data.map((path) => resolve(path)))];
    },
    async createDirectory(inputPath: string, name: string) {
      const { storage, excluded } = await browser(inputPath);
      const parent = await resolveStorageDirectory(storage, inputPath, true);
      const path = join(resolve(inputPath), name);
      const target = join(parent, name);
      if (isTrashPath(name) || isPrivatePath(name))
        throw new BadRequestError('Directory is reserved');
      if (
        excluded(path) ||
        !storageRoot(storage, path) ||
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
    async browse(inputPath: string, newLibrary = false) {
      const { storage, root, excluded } = await browser(inputPath);
      const resolvedPath = await resolveStorageDirectory(storage, inputPath);
      const path = resolve(inputPath);
      const entries = await readdir(resolvedPath, { withFileTypes: true });
      const dataPath = await resolveDataDirectory(config);
      const directories = entries
        .filter(
          (entry) =>
            entry.isDirectory() &&
            !isTrashPath(entry.name) &&
            !isPrivatePath(entry.name) &&
            !excluded(join(path, entry.name)) &&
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
      const check = currentMember().systemAdmin && db && !isPrivatePath(path);
      const conflict = check
        ? await sourceConflict(db, path, newLibrary ? undefined : currentMember().libraryId)
        : undefined;
      return {
        ...location(path),
        ...(check && { sourceInUse: !!conflict, sourceConflict: conflict }),
        parent: path === root ? null : dirname(path),
        writable,
        directories,
      };
    },
  };
}
export type StorageService = ReturnType<typeof createStorageService>;
