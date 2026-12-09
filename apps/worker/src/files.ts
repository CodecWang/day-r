import { opendir, realpath, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { resolveWithin } from '@day-r/queue';
import type { WorkerRepository } from './repository.ts';

const imageExtensions = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.avif',
  '.heif',
  '.heic',
  '.tif',
  '.tiff',
  '.gif',
]);

export async function collectImages(directories: string[], excludedDirectories: string[] = []) {
  const excluded = await Promise.all(
    excludedDirectories.map(async (directory) => {
      try {
        return await realpath(directory);
      } catch (error) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
        return resolve(directory);
      }
    }),
  );
  const canonical = [
    ...new Set(await Promise.all(directories.map((directory) => realpath(directory)))),
  ].sort((a, b) => a.length - b.length);
  const roots = canonical.filter(
    (directory, index) =>
      !canonical
        .slice(0, index)
        .some((parent) => directory.startsWith(parent.endsWith(sep) ? parent : parent + sep)),
  );
  const files: string[] = [];
  async function visit(directory: string) {
    if (excluded.some((parent) => directory === parent || directory.startsWith(parent + sep)))
      return;
    const entries = await opendir(directory);
    for await (const entry of entries) {
      const path = resolveWithin(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile() && imageExtensions.has(extname(entry.name).toLowerCase()))
        files.push(path);
    }
  }
  for (const root of roots) await visit(root);
  return { roots, files };
}

export async function reconcileFiles(roots: string[], repository: WorkerRepository) {
  for (const root of roots) {
    const prefix = root.endsWith(sep) ? root : root + sep;
    const records = await repository.filesWithin(prefix);
    for (const { filePath } of records) {
      try {
        await stat(filePath);
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !('code' in error) ||
          (error.code !== 'ENOENT' && error.code !== 'ENOTDIR')
        )
          throw error;
        await repository.removeFile(filePath);
      }
    }
  }
}
