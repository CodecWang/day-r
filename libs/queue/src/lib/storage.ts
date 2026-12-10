import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { access, lstat, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { z } from 'zod';

const absolutePath = z
  .string()
  .min(1)
  .refine(
    (value) => isAbsolute(value) && !value.includes('\0'),
    'An absolute path without null bytes is required',
  );
const pathMappingSchema = z.strictObject({
  path: absolutePath,
  mountPath: absolutePath.optional(),
});

export const storageConfigSchema = z.strictObject({
  data: pathMappingSchema,
  roots: z.array(pathMappingSchema).min(1).max(100),
});
export type StorageConfig = z.infer<typeof storageConfigSchema>;

export function containsPath(root: string, path: string) {
  const child = relative(resolve(root), resolve(path));
  return child === '' || (child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child));
}

export function createStorageConfig(input: StorageConfig): StorageConfig {
  const parsed = storageConfigSchema.parse(input);
  const normalize = (mapping: StorageConfig['data']) => ({
    path: resolve(mapping.path),
    mountPath: resolve(mapping.mountPath ?? mapping.path),
  });
  const config = { data: normalize(parsed.data), roots: parsed.roots.map(normalize) };
  for (const [index, root] of config.roots.entries()) {
    if (
      containsPath(config.data.path, root.path) ||
      containsPath(config.data.mountPath, root.mountPath)
    ) {
      throw new Error('Storage roots must not be inside DAY_R_DATA_DIR');
    }
    for (const other of config.roots.slice(0, index)) {
      if (
        containsPath(root.path, other.path) ||
        containsPath(other.path, root.path) ||
        containsPath(root.mountPath, other.mountPath) ||
        containsPath(other.mountPath, root.mountPath)
      ) {
        throw new Error('Storage root mappings must not overlap');
      }
    }
  }
  return config;
}

export function storageConfigFromEnv(env: NodeJS.ProcessEnv): StorageConfig {
  const values = z
    .object({
      DAY_R_DATA_DIR: absolutePath,
      DAY_R_DATA_MOUNT_PATH: absolutePath.optional(),
      DAY_R_STORAGE_ROOTS: z.string().min(1),
    })
    .parse(env);
  return createStorageConfig({
    data: { path: values.DAY_R_DATA_DIR, mountPath: values.DAY_R_DATA_MOUNT_PATH },
    roots: JSON.parse(values.DAY_R_STORAGE_ROOTS),
  });
}

export class StorageAccessError extends Error {
  constructor(
    public readonly kind: 'invalid' | 'missing' | 'unavailable',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export async function resolveDataDirectory(config: StorageConfig) {
  const path = config.data.mountPath ?? config.data.path;
  try {
    return await realpath(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return resolve(path);
    throw error;
  }
}

export async function resolveStorageDirectory(
  config: StorageConfig,
  hostPath: string,
  writable = false,
) {
  if (!isAbsolute(hostPath) || hostPath.includes('\0')) {
    throw new StorageAccessError('invalid', 'An absolute storage path is required');
  }
  const path = resolve(hostPath);
  const root = config.roots.find((root) => containsPath(root.path, path));
  if (!root || containsPath(config.data.path, path)) {
    throw new StorageAccessError('invalid', 'Directory is outside the available storage roots');
  }
  try {
    const mountedRoot = await realpath(root.mountPath ?? root.path);
    let mountedPath = mountedRoot;
    const child = relative(root.path, path);
    for (const part of child ? child.split(sep) : []) {
      mountedPath = join(mountedPath, part);
      if ((await lstat(mountedPath)).isSymbolicLink()) {
        throw new StorageAccessError('invalid', 'Symbolic link directories are not supported');
      }
    }
    const canonical = await realpath(mountedPath);
    if (
      !containsPath(mountedRoot, canonical) ||
      containsPath(await resolveDataDirectory(config), canonical)
    ) {
      throw new StorageAccessError('invalid', 'Directory is outside the available storage roots');
    }
    if (!(await lstat(canonical)).isDirectory()) {
      throw new StorageAccessError('invalid', 'Storage path must be a directory');
    }
    await access(canonical, constants.R_OK | constants.X_OK | (writable ? constants.W_OK : 0));
    return canonical;
  } catch (error) {
    if (error instanceof Error && 'code' in error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        throw new StorageAccessError('missing', 'Storage directory not found', { cause: error });
      }
      if (error.code === 'EACCES' || error.code === 'EPERM' || error.code === 'EROFS') {
        throw new StorageAccessError('unavailable', 'Storage directory is not accessible', {
          cause: error,
        });
      }
    }
    throw error;
  }
}

export async function resolveUploadDirectory(
  config: StorageConfig,
  hostPath: string,
  photoDirs: unknown,
) {
  const parsed = z.array(absolutePath).min(1).max(100).safeParse(photoDirs);
  if (!parsed.success || !parsed.data.some((directory) => containsPath(directory, hostPath))) {
    throw new StorageAccessError(
      'invalid',
      'targetDir must be inside a configured photoDirs directory',
    );
  }
  return resolveStorageDirectory(config, hostPath, true);
}

export function mediaPaths(root: string) {
  if (!isAbsolute(root)) {
    throw new Error('Application data must use an absolute path shared by API and worker');
  }
  return {
    root: resolve(root),
    uploads: join(root, 'uploads'),
    thumbnails: join(root, 'thumbnails'),
  };
}

export function resolveWithin(root: string, filePath: string) {
  const resolved = resolve(root, filePath);
  const child = relative(resolve(root), resolved);
  if (!child || child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child)) {
    throw new Error('File path must remain inside its storage directory');
  }
  return resolved;
}
