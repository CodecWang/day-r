import { isAbsolute, join, resolve } from 'node:path';

import { currentMember, sameSourceVersions, SourceChangedError } from '@day-r/db';
import { storagePathContains, type ContentSourcesUpdate } from '@day-r/dto';
import { cleanupResources, isPrivatePath, isTrashPath } from '@day-r/queue';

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
    const { systemAdmin, managedPath } = currentMember();
    const all = await database.library.sources();
    const sources = (systemAdmin ? all : all.filter(storage.eligibleSource)).map(
      ({ lastScannedAt, id, path, revision, enabled, exclusions }) => ({
        id,
        ...(path === managedPath && { managed: true }),
        ...storage.location(path),
        revision,
        enabled,
        exclusions: systemAdmin ? exclusions : [],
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
        const { managedPath } = currentMember();
        if (managedPath) {
          const managed = current.find((row) => row.path === managedPath);
          const kept = sources.filter((source) => source.path === managedPath);
          if (
            !managed ||
            kept.length !== 1 ||
            !kept[0].enabled ||
            !('id' in kept[0]) ||
            kept[0].id !== managed.id ||
            kept[0].revision !== managed.revision
          )
            throw new BadRequestError('Managed storage cannot be removed, moved or disabled');
        }
        for (const source of sources) {
          if (
            !isAbsolute(source.path) ||
            source.path !== resolve(source.path) ||
            (source.path !== managedPath &&
              (isPrivatePath(source.path) || isTrashPath(source.path)))
          )
            throw new BadRequestError('Expected an absolute, non-reserved source path');
          const previous = current.find((row) => row.path === source.path);
          if (!previous) await storage.source(source.path);
          for (const child of source.exclusions) {
            if (
              isPrivatePath(child) ||
              isTrashPath(child) ||
              child.includes('\\') ||
              child.includes('\0') ||
              isAbsolute(child) ||
              child.split('/').some((part) => !part || part === '.' || part === '..')
            )
              throw new BadRequestError('Expected a relative subdirectory');
            if (!previous?.exclusions.includes(child))
              await storage.exclusion(join(source.path, child));
          }
          validateDisjoint(source.exclusions.map((child) => join(source.path, child)));
        }
        validateDisjoint(
          sources.map((source) => source.path).filter((path) => path !== managedPath),
        );
        await database.library.configureSources(sources);
        const cleanupPending = await cleanupResources(database.library, dataRoot, warn);
        return { ...(await list()), cleanupPending };
      });
    },
  };
}

export type ContentSourceService = ReturnType<typeof createContentSourceService>;
