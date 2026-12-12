import { lstat, realpath, rm } from 'node:fs/promises';
import { relative, sep } from 'node:path';

import { getAppDataPaths, resolveWithin } from './storage.js';

export interface CleanupStore {
  exclusive<T>(work: () => Promise<T>): Promise<T>;
  pending(): Promise<{ id: number; kind: string; filePath: string }[]>;
  referenced(kind: string, filePath: string): Promise<boolean>;
  completeDeletion(id: number): Promise<unknown>;
}

async function managedPath(root: string, filePath: string) {
  const target = resolveWithin(root, filePath);
  const canonical = await realpath(root);
  const resolved = resolveWithin(canonical, relative(root, target));
  let parent = canonical;
  for (const component of relative(canonical, resolved).split(sep)) {
    parent = resolveWithin(parent, component);
    try {
      if ((await lstat(parent)).isSymbolicLink())
        throw new Error('Cleanup must not traverse symbolic links');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return resolved;
      throw error;
    }
  }
  return resolved;
}

export async function cleanupResources(
  store: CleanupStore,
  dataRoot: string,
  warn: (error: unknown, message: string) => void,
  failedThisOperation = new Set<number>(),
): Promise<number> {
  return store.exclusive(async () => {
    const paths = getAppDataPaths(dataRoot);
    let remaining = 0;
    for (const entry of await store.pending()) {
      if (failedThisOperation.has(entry.id)) {
        remaining++;
        continue;
      }
      try {
        if (await store.referenced(entry.kind, entry.filePath)) {
          if (entry.kind === 'thumbnail') await store.completeDeletion(entry.id);
          else remaining++;
          continue;
        }
        if (!['thumbnail', 'temporary', 'upload'].includes(entry.kind))
          throw new Error('Unknown cleanup resource kind');
        if (entry.kind === 'temporary' && !entry.filePath.endsWith('.tmp'))
          throw new Error('Temporary cleanup requires an exact encoder temporary file');
        if (entry.kind === 'upload' && !/^[A-Za-z0-9_-]{8}$/.test(entry.filePath))
          throw new Error('Upload cleanup requires an exact task directory');
        const file = await managedPath(
          entry.kind === 'upload' ? paths.uploads : paths.thumbnails,
          entry.filePath,
        );
        await rm(file, { recursive: entry.kind === 'upload', force: true });
        await store.completeDeletion(entry.id);
      } catch (error) {
        failedThisOperation.add(entry.id);
        remaining++;
        warn(error, `Resource cleanup failed: ${entry.kind}/${entry.filePath}`);
      }
    }
    return remaining;
  });
}
