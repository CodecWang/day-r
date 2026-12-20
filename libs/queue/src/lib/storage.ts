import { constants } from 'node:fs';
import { access, lstat, realpath } from 'node:fs/promises';
import { isAbsolute, join, posix, relative, resolve, sep, win32 } from 'node:path';

import { z } from 'zod';

export const TRASH_DIRECTORY = '.dayr-trash';

export async function fetchReleaseAsset(url: string, signal: AbortSignal) {
  const options = { signal, credentials: 'omit' } as const;
  const response = await fetch(url, { ...options, redirect: 'manual' });
  if (response.status !== 302) return response;
  await response.body?.cancel();
  const target = URL.parse(response.headers.get('location') ?? '');
  if (
    target?.origin !== 'https://release-assets.githubusercontent.com' ||
    target.username ||
    target.password
  )
    return null;
  return fetch(target, { ...options, redirect: 'error' });
}

export function isTrashPath(path: string) {
  return path.split(/[\\/]/).some((part) => part.toLowerCase() === TRASH_DIRECTORY);
}

const absolutePath = z
  .string()
  .min(1)
  .refine(
    (value) => isAbsolute(value) && !value.includes('\0'),
    'An absolute path without null bytes is required',
  );

// Docker can run on Linux while the displayed host path belongs to Windows.
function displayFormat(path: string) {
  return /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/i.test(path) ? win32 : posix;
}

const displayPathSchema = z
  .string()
  .refine(
    (value) => displayFormat(value).isAbsolute(value) && !value.includes('\0'),
    'An absolute path without null bytes is required',
  );

const storageDirsEnvSchema = z
  .string()
  .transform((value) => JSON.parse(value))
  .pipe(
    z
      .array(
        z.strictObject({
          path: absolutePath,
          displayPath: displayPathSchema.optional(),
          displayPathEnv: z
            .string()
            .regex(/^DAYR_DISPLAY_[A-Z0-9_]+$/)
            .optional(),
        }),
      )
      .min(1)
      .max(100),
  );

function contains(root: string, path: string, format: typeof posix) {
  const child = format.relative(root, path);
  return child !== '..' && !child.startsWith(`..${format.sep}`) && !format.isAbsolute(child);
}

export function containsPath(root: string, path: string) {
  return contains(root, path, sep === '\\' ? win32 : posix);
}

export const storageEnvSchema = z
  .looseObject({
    APP_DATA_ROOT: absolutePath,
    STORAGE_DIRS: storageDirsEnvSchema,
  })
  .transform(({ APP_DATA_ROOT, STORAGE_DIRS, ...env }) => {
    const displayRoots: Record<string, string> = {};
    for (const { path, displayPath, displayPathEnv } of STORAGE_DIRS) {
      if (displayPath && displayPathEnv) throw new Error('Specify only one display path per root');
      let display = displayPath;
      if (displayPathEnv) {
        const parsed = displayPathSchema.safeParse(env[displayPathEnv]);
        if (!parsed.success) throw new Error(`${displayPathEnv} must be an absolute display path`);
        display = parsed.data;
      }
      if (display) displayRoots[resolve(path)] = displayFormat(display).resolve(display);
    }
    const config = {
      appDataRoot: resolve(APP_DATA_ROOT),
      storageDirs: STORAGE_DIRS.map(({ path }) => resolve(path)),
      ...(Object.keys(displayRoots).length && { displayRoots }),
    };
    for (const [index, root] of config.storageDirs.entries()) {
      if (isTrashPath(root)) throw new Error('Trash directories cannot be storage roots');
      if (containsPath(config.appDataRoot, root)) {
        throw new Error('Storage roots must not be inside APP_DATA_ROOT');
      }
      for (const other of config.storageDirs.slice(0, index)) {
        if (containsPath(root, other) || containsPath(other, root)) {
          throw new Error('Storage roots must not overlap');
        }
        const left = displayRoots[root] ?? root;
        const right = displayRoots[other] ?? other;
        const format = displayFormat(left);
        if (format !== displayFormat(right)) continue;
        if (contains(left, right, format) || contains(right, left, format)) {
          throw new Error('Displayed storage roots must not overlap');
        }
      }
    }
    return config;
  });
export type StorageConfig = z.output<typeof storageEnvSchema>;

// Presentation only. Never use this result for filesystem access or authorization.
export function storageDisplayPath(config: StorageConfig, path: string) {
  if (!config.displayRoots || !isAbsolute(path)) return path;
  const root = config.storageDirs.find((root) => containsPath(root, path));
  const display = root && config.displayRoots[root];
  return root && display
    ? displayFormat(display).join(display, ...relative(root, path).split(sep))
    : path;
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
  const path = config.appDataRoot;
  try {
    return await realpath(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return resolve(path);
    throw error;
  }
}

export async function resolveStorageDirectory(
  config: StorageConfig,
  path: string,
  writable = false,
) {
  if (!isAbsolute(path) || path.includes('\0')) {
    throw new StorageAccessError('invalid', 'An absolute storage path is required');
  }

  const resolvedPath = resolve(path);
  const root = config.storageDirs.find((root) => containsPath(root, resolvedPath));
  if (!root || isTrashPath(resolvedPath) || containsPath(config.appDataRoot, resolvedPath)) {
    throw new StorageAccessError('invalid', 'Directory is outside the available storage roots');
  }

  try {
    const canonicalRoot = await realpath(root);
    let candidate = canonicalRoot;
    const child = relative(root, resolvedPath);
    for (const part of child ? child.split(sep) : []) {
      candidate = join(candidate, part);
      if ((await lstat(candidate)).isSymbolicLink()) {
        throw new StorageAccessError('invalid', 'Symbolic link directories are not supported');
      }
    }

    const canonical = await realpath(candidate);
    if (
      isTrashPath(canonical) ||
      !containsPath(canonicalRoot, canonical) ||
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
  path: string,
  photoDirs: unknown,
) {
  const parsed = z.array(absolutePath).min(1).max(100).safeParse(photoDirs);
  if (!parsed.success || !parsed.data.some((directory) => containsPath(directory, path))) {
    throw new StorageAccessError(
      'invalid',
      'targetDir must be inside a configured photoDirs directory',
    );
  }
  return resolveStorageDirectory(config, path, true);
}

export function getAppDataPaths(appDataRoot: string) {
  if (!isAbsolute(appDataRoot)) {
    throw new Error('Application data must use an absolute path shared by API and worker');
  }
  return {
    root: resolve(appDataRoot),
    uploads: join(appDataRoot, 'uploads'),
    thumbnails: join(appDataRoot, 'thumbnails'),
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
