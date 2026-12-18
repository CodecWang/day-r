import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, type FileHandle } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

import {
  containsPath,
  resolveStorageDirectory,
  StorageAccessError,
  type StorageConfig,
} from '@day-r/queue';

import type { ApiDaos } from '../database.ts';
import { NotFoundError } from '../http-errors.ts';

type OriginalDaos = { photo: Pick<ApiDaos['photo'], 'findOriginals'> };

function unchanged(before: BigIntStats, after: BigIntStats) {
  return (
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.size === after.size &&
    before.mtimeNs === after.mtimeNs &&
    before.ctimeNs === after.ctimeNs
  );
}

export async function openOriginal(
  daos: OriginalDaos,
  photoId: string,
  storage: StorageConfig,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const photo = await daos.photo.findOriginals(photoId);
  if (!photo) throw new NotFoundError('Photo');

  for (const file of photo.PhotoFile) {
    signal?.throwIfAborted();
    const { filePath, relativePath, Source, indexedSize, indexedMtimeNs } = file;
    if (
      indexedSize === null ||
      indexedMtimeNs === null ||
      indexedSize <= 0n ||
      !Number.isSafeInteger(Number(indexedSize)) ||
      !relativePath ||
      resolve(Source.path) !== Source.path ||
      !storage.storageDirs.some((root) => containsPath(root, Source.path)) ||
      !containsPath(Source.path, filePath) ||
      containsPath(storage.appDataRoot, filePath) ||
      relativePath.includes('\\') ||
      relative(Source.path, filePath).split(sep).join('/') !== relativePath ||
      resolve(Source.path, relativePath) !== filePath
    )
      continue;

    let handle: FileHandle | undefined;
    try {
      const parent = await resolveStorageDirectory(storage, dirname(filePath));
      const filename = basename(filePath);
      const path = join(parent, filename);
      const before = await lstat(path, { bigint: true });
      if (!before.isFile() || before.size !== indexedSize || before.mtimeNs !== indexedMtimeNs)
        continue;

      handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      if (!unchanged(before, await handle.stat({ bigint: true }))) continue;

      // Positional reads leave the verified descriptor ready to stream from byte zero.
      const digest = createHash('md5');
      const size = Number(indexedSize);
      const chunks = handle.createReadStream({ start: 0, end: size - 1, autoClose: false, signal });
      for await (const chunk of chunks) digest.update(chunk);
      signal?.throwIfAborted();
      if (
        digest.digest('hex') !== photo.hash ||
        !unchanged(before, await handle.stat({ bigint: true })) ||
        (await resolveStorageDirectory(storage, dirname(filePath))) !== parent ||
        !unchanged(before, await lstat(path, { bigint: true }))
      )
        continue;

      const original = { handle, filename, size, hash: photo.hash };
      handle = undefined;
      return original;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof StorageAccessError) continue;
      if (
        error instanceof Error &&
        'code' in error &&
        ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ELOOP', 'ESTALE', 'EIO'].includes(
          String(error.code),
        )
      )
        continue;
      throw error;
    } finally {
      await handle?.close();
    }
  }
  return null;
}
