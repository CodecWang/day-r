import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { isAbsolute, relative, sep } from 'node:path';

import { createConnection } from 'mariadb';

import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { libraryId } from './scope.js';
import {
  fileScope,
  readSources,
  sameSourceVersions,
  type SourceRecord,
  type SourceVersion,
} from './visibility.js';

type SourceInput = Pick<SourceRecord, 'path' | 'enabled' | 'exclusions' | 'allowFileDeletion'> &
  Partial<SourceVersion>;
export class SourceChangedError extends Error {}

function childPrefix(parent: string, path: string) {
  const child = relative(parent, path);
  if (child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child)) return null;
  return child.split(sep).join('/') + '/';
}

async function replaceSources(tx: Prisma.TransactionClient, inputs: SourceInput[]) {
  const reserved = await tx.contentSource.findMany({
    where: { libraryId: { not: libraryId() } },
    select: { path: true },
  });
  for (const { path } of inputs) {
    if (reserved.some((other) => childPrefix(other.path, path) || childPrefix(path, other.path)))
      throw new SourceChangedError('Directory overlaps an existing content source');
  }
  const previous = await readSources(tx);
  for (const { path, enabled, exclusions, id, revision, allowFileDeletion } of inputs) {
    const current = previous.find((source) => source.path === path);
    if (current?.id !== id || current?.revision !== revision)
      throw new SourceChangedError('Content source changed; reload settings');
    const create = exclusions.map((relativePath) => ({ relativePath }));
    if (!current) {
      await tx.contentSource.create({
        data: {
          libraryId: libraryId(),
          path,
          enabled,
          allowFileDeletion: allowFileDeletion ?? false,
          Exclusions: { create },
        },
      });
    } else {
      const changed =
        exclusions.length !== current.exclusions.length ||
        exclusions.some((path, index) => current.exclusions[index] !== path);
      const deletion = allowFileDeletion ?? current.allowFileDeletion ?? false;
      if (!changed && enabled === current.enabled && deletion === current.allowFileDeletion)
        continue;
      await tx.contentSource.update({
        where: { id: current.id },
        data: {
          enabled,
          allowFileDeletion: deletion,
          revision: { increment: 1 },
          ...(changed && { Exclusions: { deleteMany: {}, create } }),
        },
      });
    }
  }
  const removed = previous.filter((old) => !inputs.some((source) => source.path === old.path));
  if (!removed.length) return [];
  const next = (await readSources(tx)).filter((row) =>
    inputs.some((input) => input.path === row.path),
  );
  for (const old of removed) {
    // A confirmed parent/child replacement retains files still covered by a root.
    for (const source of next) {
      const from = childPrefix(old.path, source.path);
      const to = childPrefix(source.path, old.path);
      if (!from && !to) continue;
      const prefix = from ?? '';
      await tx.$executeRaw`
        UPDATE PhotoFile SET sourceId = ${source.id},
          relativePath = CONCAT(${to ?? ''}, SUBSTRING(relativePath, CHAR_LENGTH(${prefix}) + 1))
        WHERE sourceId = ${old.id} AND BINARY LEFT(relativePath, CHAR_LENGTH(${prefix})) = BINARY ${prefix}`;
    }
  }
  await tx.contentSource.deleteMany({ where: { id: { in: removed.map((row) => row.id) } } });
  return (await pruneOrphanPhotos(tx)).thumbnails;
}

export async function pruneOrphanPhotos(tx: Prisma.TransactionClient, photoIds?: string[]) {
  const thumbnails: string[] = [];
  let removed = 0;
  if (photoIds?.length === 0) return { removed, thumbnails };
  for (;;) {
    const photos = await tx.photo.findMany({
      where: {
        libraryId: libraryId(),
        trashedAt: null,
        PhotoFile: { none: {} },
        ...(photoIds ? { photoId: { in: photoIds } } : {}),
      },
      select: { photoId: true, Thumbnail: { select: { filePath: true } } },
      take: 200,
    });
    if (!photos.length) return { removed, thumbnails };
    const ids = photos.map((photo) => photo.photoId);
    thumbnails.push(...photos.flatMap((photo) => photo.Thumbnail.map((item) => item.filePath)));
    await tx.album.updateMany({
      where: { libraryId: libraryId(), coverId: { in: ids } },
      data: { coverId: null },
    });
    const deleted = await tx.photo.deleteMany({
      where: {
        libraryId: libraryId(),
        trashedAt: null,
        photoId: { in: ids },
        PhotoFile: { none: {} },
      },
    });
    if (!deleted.count) throw new Error('Orphan photo cleanup made no progress');
    removed += deleted.count;
  }
}

export function createLibrary(client: PrismaClient) {
  const ownership = new AsyncLocalStorage<boolean>();
  // First-version retries are deliberately process-local, not a durable GC queue.
  const pending = new Map<
    string,
    { id: number; kind: string; filePath: string; createdAt: Date }
  >();
  let nextId = 0;
  function remember(kind: string, filePath: string) {
    const key = `${kind}:${filePath}`;
    if (!pending.has(key))
      pending.set(key, { id: ++nextId, kind, filePath, createdAt: new Date() });
  }

  async function exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (ownership.getStore()) return work();
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is required for library mutation locking');
    if (!URL.canParse(url)) throw new Error('DATABASE_URL must be a valid MySQL URL');
    const connectionUrl = new URL(url);
    if (!['mysql:', 'mariadb:'].includes(connectionUrl.protocol))
      throw new Error('DATABASE_URL must use MySQL or MariaDB');
    connectionUrl.protocol = 'mariadb:';
    // Keep one session across the index commit and subsequent filesystem cleanup.
    const connection = await createConnection(connectionUrl.href).catch((error: unknown) => {
      const code =
        error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
          ? ` (${error.code})`
          : '';
      throw new Error(`Could not establish library coordination connection${code}`);
    });
    const errors: unknown[] = [];
    let key: string | undefined;
    let result: { value: T } | undefined;
    try {
      const databases = await connection.query<{ name: string }[]>('SELECT DATABASE() AS name');
      const name = `day-r:${createHash('sha256').update(databases[0].name).digest('hex').slice(0, 40)}`;
      const locks = await connection.query<{ acquired: number | bigint | null }[]>(
        'SELECT GET_LOCK(?, 30) AS acquired',
        [name],
      );
      if (Number(locks[0]?.acquired) !== 1) throw new Error('Library mutation lock is unavailable');
      key = name;
      result = { value: await ownership.run(true, work) };
    } catch (error) {
      errors.push(error);
    }
    if (key) {
      try {
        const released = await connection.query<{ released: number | bigint | null }[]>(
          'SELECT RELEASE_LOCK(?) AS released',
          [key],
        );
        if (Number(released[0]?.released) !== 1)
          throw new Error('Library mutation lock could not be released');
      } catch (error) {
        errors.push(error);
      }
    }
    try {
      await connection.end();
    } catch (error) {
      errors.push(error);
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length) throw new AggregateError(errors, 'Library mutation or lock cleanup failed');
    if (!result) throw new Error('Library mutation did not complete');
    return result.value;
  }

  async function assertSources(paths: string[], versions: SourceVersion[]) {
    const selected = await readSources(client, { enabled: true, path: { in: paths } });
    if (
      !paths.length ||
      selected.length !== paths.length ||
      selected.some((source) => !source.enabled || !paths.includes(source.path)) ||
      !sameSourceVersions(selected, versions)
    )
      throw new SourceChangedError('Content source changed; submit the operation again');
    return selected;
  }

  return {
    exclusive,
    assertSources,
    sources: () => readSources(client),
    async configureSources(sources: SourceInput[]) {
      const files = await client.$transaction((tx) => replaceSources(tx, sources), {
        timeout: 60_000,
      });
      for (const file of files) remember('thumbnail', file);
    },
    async reconcile(sources: string[], paths: string[], versions: SourceVersion[]) {
      const selected = await assertSources(sources, versions);
      const files = await client.$transaction(
        async (tx) => {
          for (let index = 0; index < paths.length; index += 200)
            await tx.photoFile.deleteMany({
              where: { ...fileScope(selected), filePath: { in: paths.slice(index, index + 200) } },
            });
          const lastScannedAt = new Date();
          for (const { id, revision } of selected) {
            await tx.contentSource.update({
              where: { id, libraryId: libraryId(), revision },
              data: { lastScannedAt, lastScannedRevision: revision },
            });
          }
          // Replacements may have detached photos that moved elsewhere in this scan.
          return (await pruneOrphanPhotos(tx)).thumbnails;
        },
        { timeout: 60_000 },
      );
      for (const file of files) remember('thumbnail', file);
    },
    async pending() {
      return [...pending.values()];
    },
    async referenced(kind: string, filePath: string) {
      if (kind === 'thumbnail') return (await client.thumbnail.count({ where: { filePath } })) > 0;
      if (kind === 'temporary') return false;
      if (kind === 'upload') {
        const task = await client.queueTask.findUnique({
          where: { taskId: filePath, libraryId: libraryId() },
        });
        return (
          !task ||
          !['completed', 'partial'].includes(task.status) ||
          task.failed > 0 ||
          task.processed !== task.total
        );
      }
      throw new Error('Unknown pending-deletion resource kind');
    },
    async completeDeletion(id: number) {
      for (const [key, entry] of pending) if (entry.id === id) pending.delete(key);
    },
    async scheduleUploadDeletion(taskId: string) {
      remember('upload', taskId);
    },
    async rememberThumbnails(paths: string[]) {
      for (const file of paths) remember('thumbnail', file);
    },
    async rememberPreviews(thumbnail: string, temporary: string) {
      pending.delete(`thumbnail:${thumbnail}`);
      remember('thumbnail', thumbnail);
      remember('temporary', temporary);
    },
  };
}

export type Library = ReturnType<typeof createLibrary>;
