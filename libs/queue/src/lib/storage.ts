import { constants } from 'node:fs';
import { access, lstat, open, realpath } from 'node:fs/promises';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  posix,
  relative,
  resolve,
  sep,
  win32,
} from 'node:path';

import { z } from 'zod';

export const TRASH_DIRECTORY = '.dayr-trash';
export const PRIVATE_DIRECTORY = '.dayr-private';
export const PRIVATE_MARKER = '.dayr-owner';
export const PRIVATE_MARKER_CONTENT = 'day-r:private:v1\n';

export function safeName(name: string) {
  const clean = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/, '');
  if (!clean) return 'Photo';
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(clean) ? `_${clean}` : clean;
}

const imageFormats = new Map([
  ['jpg', 'jpeg'],
  ['jpeg', 'jpeg'],
  ['png', 'png'],
  ['webp', 'webp'],
  ['gif', 'gif'],
  ['heic', 'heif'],
  ['heif', 'heif'],
  ['avif', 'avif'],
  ['tif', 'tiff'],
  ['tiff', 'tiff'],
]);

export function imageFormat(name: string) {
  return imageFormats.get(extname(name).slice(1).toLowerCase());
}

export function uploadName(name: string, format?: string, suffix = '') {
  const clean = safeName(win32.basename(name).replace(/^\.+/, ''));
  const ext = extname(clean);
  const detected = imageFormat(clean);
  if (format && !imageFormats.has(format)) return null;
  const extension = format && format !== detected ? `.${format}` : ext;
  const stem = clean.slice(0, clean.length - ext.length) || 'Photo';
  let base = '';
  let remaining = 255 - Buffer.byteLength(suffix + extension);
  for (const char of stem) {
    remaining -= Buffer.byteLength(char);
    if (remaining < 0) break;
    base += char;
  }
  if (!base) return null;
  return safeName(base + suffix + extension);
}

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

export function isPrivatePath(path: string) {
  return path.split(/[\\/]/).some((part) => part.toLowerCase() === PRIVATE_DIRECTORY);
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
      if (isPrivatePath(path) || isTrashPath(path))
        throw new Error('Reserved directories cannot be storage roots');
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
export type StorageConfig = z.output<typeof storageEnvSchema> & { managedRoot?: string };

export function libraryStorage(
  config: StorageConfig,
  managedPath: string | null | undefined,
): StorageConfig {
  const managedRoot =
    managedPath &&
    isAbsolute(managedPath) &&
    resolve(managedPath) === managedPath &&
    /^[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N}_ -]*-[0-9a-f]{8}$/u.test(basename(managedPath)) &&
    config.storageDirs.some((root) => dirname(managedPath) === join(root, PRIVATE_DIRECTORY))
      ? managedPath
      : undefined;
  return { ...config, managedRoot };
}

export function storageRoot(config: StorageConfig, path: string) {
  if (
    !isAbsolute(path) ||
    path.includes('\0') ||
    resolve(path) !== path ||
    isTrashPath(path) ||
    containsPath(config.appDataRoot, path)
  )
    return;
  const root = config.storageDirs.find((root) => containsPath(root, path));
  if (!root || isPrivatePath(root) || isTrashPath(root)) return;
  if (!isPrivatePath(path)) return root;
  const managed = config.managedRoot;
  if (
    managed &&
    (path === managed || path.startsWith(managed + sep)) &&
    !isPrivatePath(relative(managed, path))
  )
    return managed;
  return undefined;
}

export function storageSourceContains(config: StorageConfig, source: string, path: string) {
  const root = storageRoot(config, source);
  return (
    !!root &&
    (root !== config.managedRoot || source === root) &&
    storageRoot(config, path) === root &&
    containsPath(source, path)
  );
}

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

export async function validatePrivateDirectory(parent: string): Promise<void> {
  try {
    if (
      basename(parent) !== PRIVATE_DIRECTORY ||
      (await realpath(parent)) !== parent ||
      !(await lstat(parent)).isDirectory()
    )
      throw new Error('Invalid private directory');
    const marker = join(parent, PRIVATE_MARKER);
    const stat = await lstat(marker);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size !== Buffer.byteLength(PRIVATE_MARKER_CONTENT)
    )
      throw new Error('Invalid private directory marker');
    const file = await open(
      marker,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      if ((await file.readFile('utf8')) !== PRIVATE_MARKER_CONTENT)
        throw new Error('Invalid private directory marker');
    } finally {
      await file.close();
    }
  } catch (cause) {
    throw new StorageAccessError('invalid', 'Private storage ownership could not be verified', {
      cause,
    });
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

  const root = storageRoot(config, path);
  if (!root) {
    throw new StorageAccessError('invalid', 'Directory is outside the available storage roots');
  }

  try {
    // Walk from the trusted deployment root, including the managed directory itself.
    const base = root === config.managedRoot ? dirname(dirname(root)) : root;
    if ((await realpath(base)) !== base || (await lstat(base)).isSymbolicLink())
      throw new StorageAccessError('invalid', 'Storage roots must be canonical directories');
    if (root === config.managedRoot) await validatePrivateDirectory(dirname(root));
    let candidate = base;
    const child = relative(base, path);
    for (const part of child ? child.split(sep) : []) {
      candidate = join(candidate, part);
      if ((await lstat(candidate)).isSymbolicLink()) {
        throw new StorageAccessError('invalid', 'Symbolic link directories are not supported');
      }
    }

    const canonical = await realpath(candidate);
    if (canonical !== path || containsPath(await resolveDataDirectory(config), canonical)) {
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
  if (
    !parsed.success ||
    !parsed.data.some((directory) => storageSourceContains(config, directory, path))
  ) {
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
