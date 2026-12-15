import { constants } from 'node:fs';
import { access, lstat, opendir, realpath } from 'node:fs/promises';
import { extname, relative, sep } from 'node:path';

import type { SourceRecord } from '@day-r/db';
import { containsPath, resolveWithin } from '@day-r/queue';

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

export function eligible(source: SourceRecord, path: string) {
  return (
    source.enabled &&
    containsPath(source.path, path) &&
    !source.exclusions.some((item) => containsPath(resolveWithin(source.path, item), path))
  );
}

export async function collectImages(directories: string[], excludedDirectories: string[] = []) {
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
    if (excludedDirectories.some((parent) => containsPath(parent, directory))) return;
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

export async function missingFiles(
  sources: SourceRecord[],
  repository: WorkerRepository,
  appDataRoot: string,
  confirmEmpty = false,
) {
  const missing: string[] = [];
  for (const source of sources) {
    const root = source.path;
    await access(root, constants.R_OK | constants.X_OK);
    const records = (await repository.filesWithin(source.id)).filter(
      ({ filePath }) => eligible(source, filePath) && !containsPath(appDataRoot, filePath),
    );
    const absent: string[] = [];
    const checked = new Set<string>();
    for (const { filePath } of records) {
      try {
        // Do not follow a formerly indexed directory that became a symlink.
        let path = root;
        for (const part of relative(root, filePath).split(sep)) {
          path = resolveWithin(path, part);
          if (checked.has(path)) continue;
          const entry = await lstat(path);
          if (entry.isSymbolicLink()) throw new Error('Indexed path became a symbolic link');
          if (path === filePath && !entry.isFile()) absent.push(filePath);
          if (entry.isDirectory() && path !== filePath) checked.add(path);
        }
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !('code' in error) ||
          (error.code !== 'ENOENT' && error.code !== 'ENOTDIR')
        )
          throw error;
        absent.push(filePath);
      }
    }
    if (records.length > 0 && absent.length === records.length && !confirmEmpty)
      throw new Error(
        'All indexed files in a source are missing; verify the mount and rescan with confirmEmpty',
      );
    await access(root, constants.R_OK | constants.X_OK);
    missing.push(...absent);
  }
  return missing;
}
