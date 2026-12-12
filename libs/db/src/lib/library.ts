import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { createConnection } from 'mariadb';

import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';

export type SourcePath = { path: string; runtimePath: string };
export class SourceChangedError extends Error {}

function contains(root: string, file: string) {
  const child = relative(resolve(root), resolve(file));
  return child === '' || (child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child));
}

function configuredPaths(value: string | null | undefined): string[] {
  const paths: unknown = value === undefined ? [] : JSON.parse(value ?? 'null');
  if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string'))
    throw new Error('Stored photoDirs must be a JSON array of paths');
  return paths;
}

export async function pruneOrphanPhotos(tx: Prisma.TransactionClient, photoIds?: string[]) {
  const thumbnails: string[] = [];
  let removed = 0;
  if (photoIds?.length === 0) return { removed, thumbnails };
  for (;;) {
    const photos = await tx.photo.findMany({
      where: { PhotoFile: { none: {} }, ...(photoIds ? { photoId: { in: photoIds } } : {}) },
      select: { photoId: true, Thumbnail: { select: { filePath: true } } },
      take: 200,
    });
    if (!photos.length) return { removed, thumbnails };
    const ids = photos.map((photo) => photo.photoId);
    thumbnails.push(...photos.flatMap((photo) => photo.Thumbnail.map((item) => item.filePath)));
    await tx.album.updateMany({ where: { coverId: { in: ids } }, data: { coverId: null } });
    const deleted = await tx.photo.deleteMany({
      where: { photoId: { in: ids }, PhotoFile: { none: {} } },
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

  async function assertSources(paths: string[]) {
    const configured = configuredPaths(
      (await client.setting.findUnique({ where: { key: 'photoDirs' } }))?.value,
    );
    if (!paths.length || paths.some((path) => !configured.includes(path)))
      throw new SourceChangedError('Content source changed; submit the operation again');
  }

  return {
    exclusive,
    assertSources,
    async configureSources(
      sources: SourcePath[],
      values: Record<string, string>,
      runtimePath: (path: string) => string | Promise<string>,
    ) {
      const files = await client.$transaction(
        async (tx) => {
          const previous = configuredPaths(
            (await tx.setting.findUnique({ where: { key: 'photoDirs' } }))?.value,
          );
          const removed = previous.filter(
            (path) => !sources.some((source) => source.path === path),
          );
          for (const path of removed) {
            const prefix = await runtimePath(path);
            const candidates = await tx.photoFile.findMany({
              where: { filePath: { startsWith: prefix.endsWith(sep) ? prefix : prefix + sep } },
              select: { id: true, filePath: true },
            });
            const ids = candidates
              .filter(
                (file) => !sources.some((source) => contains(source.runtimePath, file.filePath)),
              )
              .map((file) => file.id);
            for (let index = 0; index < ids.length; index += 200)
              await tx.photoFile.deleteMany({
                where: { id: { in: ids.slice(index, index + 200) } },
              });
          }
          const orphans = await pruneOrphanPhotos(tx);
          for (const [key, value] of Object.entries(values))
            await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
          return orphans.thumbnails;
        },
        { timeout: 60_000 },
      );
      for (const file of files) remember('thumbnail', file);
    },
    async reconcile(sources: string[], paths: string[]) {
      await assertSources(sources);
      const files = await client.$transaction(
        async (tx) => {
          for (let index = 0; index < paths.length; index += 200)
            await tx.photoFile.deleteMany({
              where: { filePath: { in: paths.slice(index, index + 200) } },
            });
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
        const task = await client.queueTask.findUnique({ where: { taskId: filePath } });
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
