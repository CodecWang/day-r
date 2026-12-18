import { isAbsolute, join, resolve } from 'node:path';

import { sameSourceVersions, SourceChangedError } from '@day-r/db';
import { storagePathContains, type ContentSourcesUpdate } from '@day-r/dto';
import { cleanupResources } from '@day-r/queue';

import type { Database } from '../database.ts';
import { BadRequestError } from '../http-errors.ts';
import type { StorageService } from './storage.ts';

function validateDisjoint(paths: string[]) {
  for (const [index, path] of paths.entries()) {
    if (
      paths
        .slice(0, index)
        .some((other) => storagePathContains(other, path) || storagePathContains(path, other))
    )
      throw new BadRequestError('Directories must not overlap');
  }
}

export function createContentSourceService(
  database: Database,
  storage: StorageService,
  dataRoot: string,
  warn: (error: unknown, message: string) => void,
) {
  async function list() {
    const sources = (await database.library.sources()).map(
      ({ lastScannedAt, id, path, revision, enabled, allowFileDeletion, exclusions }) => ({
        id,
        path,
        revision,
        enabled,
        allowFileDeletion,
        exclusions,
        lastScannedAt: lastScannedAt?.toISOString() ?? null,
      }),
    );
    return { sources };
  }

  return {
    list,
    async save({ sources, sourceVersions }: ContentSourcesUpdate) {
      return database.library.exclusive(async () => {
        const current = await database.library.sources();
        if (!sameSourceVersions(current, sourceVersions))
          throw new SourceChangedError('Content sources changed; reload the source list');
        for (const source of sources) {
          if (!isAbsolute(source.path)) throw new BadRequestError('Expected absolute source path');
          source.path = resolve(source.path);
          const previous = current.find((row) => row.path === source.path);
          if (!previous) await storage.source(source.path);
          for (const child of source.exclusions) {
            if (
              child.includes('\\') ||
              child.includes('\0') ||
              isAbsolute(child) ||
              child.split('/').some((part) => !part || part === '.' || part === '..')
            )
              throw new BadRequestError('Expected a relative subdirectory');
            if (!previous?.exclusions.includes(child))
              await storage.source(join(source.path, child));
          }
          validateDisjoint(source.exclusions.map((child) => join(source.path, child)));
        }
        validateDisjoint(sources.map((source) => source.path));
        await database.library.configureSources(sources);
        const cleanupPending = await cleanupResources(database.library, dataRoot, warn);
        return { ...(await list()), cleanupPending };
      });
    },
  };
}

export type ContentSourceService = ReturnType<typeof createContentSourceService>;
