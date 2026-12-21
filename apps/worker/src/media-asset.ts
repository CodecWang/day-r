import { randomBytes } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { getAppDataPaths } from '@day-r/queue';

import {
  checkIndexedPath,
  createImageProcessor,
  fallbackTimeline,
  ImageInputError,
  previewVersion,
  type WorkerLogger,
} from './image.ts';
import type { CachedAsset, ImportedImage, WorkerRepository } from './repository.ts';

type Identity = { hash: string; assetId: string };

async function usable(root: string, asset: CachedAsset) {
  const directory = join(root, asset.id);
  const tiers = new Set(asset.thumbnails.map(({ type }) => type));
  if (!tiers.has('sm')) return false;
  if (asset.complete) {
    const edge = Math.max(asset.width, asset.height);
    if (
      (edge > 320 && !tiers.has('md')) ||
      (edge > 640 && !tiers.has('lg')) ||
      (edge > 1280 && !tiers.has('xl'))
    )
      return false;
  }
  try {
    if (!(await lstat(directory)).isDirectory()) throw new Error('Invalid media cache directory');
    for (const preview of asset.thumbnails) {
      const match = /^([a-f0-9]{64})\/(sm|md|lg|xl|an)-([a-f0-9]{16})\.(avif|gif|webp)$/.exec(
        preview.filePath,
      );
      if (
        !match ||
        match[1] !== asset.id ||
        match[2] !== preview.type ||
        match[4] !== preview.format
      )
        return false;
      const path = join(root, preview.filePath);
      const stat = await lstat(path);
      if (!stat.isFile() || stat.size !== preview.size) return false;
      const version = previewVersion(await readFile(path));
      if (version !== match[3]) return false;
    }
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

function fromAsset(
  asset: CachedAsset,
  filePath: string,
  hash: string,
  modifiedTime: Date,
): ImportedImage {
  const {
    id,
    width,
    height,
    fileSize,
    blurHash,
    complete,
    previewVersion,
    animationLimited,
    thumbnails,
    shotLocal,
    ...exif
  } = asset;
  return {
    photoId: randomBytes(6).toString('base64url'),
    filePath,
    hash,
    assetId: id,
    width,
    height,
    fileSize,
    blurHash,
    ratio: width / height,
    modifiedTime,
    timelineAt: exif.shotTime ?? modifiedTime,
    timelineLocal: shotLocal ?? fallbackTimeline(modifiedTime),
    previewVersion: complete ? previewVersion : 0,
    animationLimited,
    thumbnails,
    exif,
  };
}

export async function prepareAsset<T>(
  repo: WorkerRepository,
  file: string,
  appData: string,
  logger: WorkerLogger,
  identity: Identity,
  mode: 'basic' | 'full' | 'force',
  commit: (image: ImportedImage, publish: () => Promise<void>) => Promise<T>,
): Promise<T> {
  checkIndexedPath(file);
  return repo.library.withAssetLock(identity.assetId, async () => {
    let reuse: CachedAsset | undefined;
    const root = getAppDataPaths(appData).thumbnails;
    if (mode !== 'force') {
      const cached = await repo.findAsset(identity.assetId);
      if (cached && (await usable(root, cached))) {
        if (!cached.complete && mode === 'full') {
          reuse = cached;
        } else {
          const stat = await lstat(file);
          if (!stat.isFile() || BigInt(stat.size) !== cached.fileSize)
            throw new ImageInputError('Original changed during import');
          const modified = new Date(Math.floor(stat.mtimeMs / 1000) * 1000);
          // A concurrent purge can remove the last reference between lookup and publication.
          const hit = await repo.library.exclusive(async () => {
            const current = await repo.findAsset(identity.assetId);
            if (
              !current ||
              current.complete !== cached.complete ||
              current.thumbnails.length !== cached.thumbnails.length ||
              !current.thumbnails.every((row) =>
                cached.thumbnails.some((other) => other.filePath === row.filePath),
              )
            )
              return null;
            return {
              result: await commit(
                fromAsset(cached, file, identity.hash, modified),
                async () => {},
              ),
            };
          });
          if (hit) return hit.result;
        }
      }
    }
    const writes: Array<() => Promise<void>> = [];
    const prepare = createImageProcessor(appData, logger, repo.library.rememberPreviews);
    const image = await prepare(file, {
      identity,
      reuse,
      basic: mode === 'basic',
      defer: (fn) => writes.push(fn),
    });
    return commit(image, async () => {
      // The last reference can be purged while larger tiers are encoding.
      if (reuse && !(await usable(root, reuse)))
        throw new Error('Shared poster changed during preview generation; retry required');
      for (const publish of writes) await publish();
    });
  });
}
