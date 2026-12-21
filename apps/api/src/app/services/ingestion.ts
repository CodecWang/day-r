import { randomBytes } from 'node:crypto';
import { lstat, open, realpath, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { libraryId, type createDaos, type SourceVersion } from '@day-r/db';
import { taskDtoSchema, type TaskAccepted, type TaskDto, type TaskListQuery } from '@day-r/dto';
import {
  containsPath,
  getAppDataPaths,
  imageFormat,
  resolveWithin,
  uploadName,
  type IngestionJob,
  type IngestionQueue,
  type createTaskSubscriber,
} from '@day-r/queue';

import type { Database } from '../database.ts';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../http-errors.ts';
import { previewVersion } from './photo-preview.ts';
import type { StorageService } from './storage.ts';

export interface IngestionOptions {
  queue: IngestionQueue;
  publish?: () => Promise<void>;
  listen?: ReturnType<typeof createTaskSubscriber>['listen'];
  daos: Pick<ReturnType<typeof createDaos>, 'queueTask' | 'thumbnail'>;
}

export function createIngestionService(
  database: Database,
  options: IngestionOptions,
  storage: StorageService,
  dataRoot: string,
) {
  const paths = getAppDataPaths(dataRoot);
  const tasks = options.daos.queueTask;
  function serializeTask(
    task: NonNullable<Awaited<ReturnType<typeof tasks.findByTaskId>>>,
  ): TaskDto {
    return taskDtoSchema.parse({
      taskId: task.taskId,
      type: task.type,
      ...(task.scanTrigger && { scanTrigger: task.scanTrigger }),
      status: task.status,
      ...(task.errorCode && { errorCode: task.errorCode }),
      ...(task.errorItem && { errorItem: task.errorItem }),
      total: task.total,
      processed: task.processed,
      success: task.success,
      failed: task.failed,
      skipped: task.skipped,
      phase: task.phase,
      unchanged: task.unchanged,
      duplicates: task.duplicates,
      updated: task.updated,
      removed: task.removed,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    });
  }
  async function scope(selected?: string[]) {
    const sources = (await database.library.sources()).filter(
      (source) => source.enabled && (!selected || selected.includes(source.path)),
    );
    if (
      !sources.length ||
      selected?.some((path) => !sources.some((source) => source.path === path))
    )
      throw new BadRequestError('Select enabled content sources');
    return {
      libraryId: libraryId(),
      photoDirs: sources.map((source) => source.path),
      sourceVersions: sources.map(({ id, revision }) => ({ id, revision })),
    };
  }
  async function uploadSource(targetDir: string) {
    const source = (await database.library.sources()).find(
      (row) =>
        row.enabled &&
        storage.sourceContains(row.path, targetDir) &&
        !row.exclusions.some((child) => containsPath(join(row.path, child), targetDir)),
    );
    if (!source) throw new BadRequestError('Select an enabled, non-ignored upload directory');
    const directory = await storage.uploadTarget(targetDir, [source.path]);
    return { source, directory };
  }
  async function enqueue(data: IngestionJob): Promise<TaskAccepted> {
    try {
      const { jobId } = await options.queue.add(data);
      return { taskId: data.taskId, jobId };
    } catch (error) {
      await tasks.update(data.taskId, { status: 'failed', errorCode: 'queue' });
      throw new ServiceUnavailableError('Task could not be queued', { cause: error });
    } finally {
      void options.publish?.();
    }
  }
  return {
    async list({ skip, take, type }: TaskListQuery) {
      const where = type ? { type } : {};
      const [total, records] = await Promise.all([
        tasks.count(where),
        tasks.list({ where, skip, take, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      ]);
      return { total, skip, take, tasks: records.map(serializeTask) };
    },

    async activity(since?: string) {
      const observedAt = new Date();
      // QueueTask.updatedAt has second precision; don't skip a first completion
      // committed later in the same second as an empty baseline.
      observedAt.setMilliseconds(0);
      const status = { in: ['completed', 'partial', 'failed', 'cancelled'] };
      let boundary = since ? new Date(since) : undefined;
      if (!boundary) {
        const [lastFinished] = await tasks.list({
          where: { status },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: 1,
        });
        boundary = lastFinished?.updatedAt ?? observedAt;
      }
      // Include the boundary timestamp so simultaneous completions cannot be skipped.
      const finished = await tasks.list({
        where: { status, updatedAt: { gte: boundary } },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      });
      const active = await tasks.list({
        where: { status: { in: ['pending', 'running'] } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return {
        tasks: active.map(serializeTask),
        finished: finished.map(serializeTask),
        completionCursor: (finished.at(-1)?.updatedAt ?? boundary).toISOString(),
      };
    },

    async maintain(type: 'metadata-refresh' | 'preview', force?: boolean): Promise<TaskAccepted> {
      const configured = await scope();
      const taskId = randomBytes(6).toString('base64url');
      await tasks.create({ taskId, type });
      return enqueue({ type, taskId, ...configured, force });
    },

    async scan(
      selectedDirs?: string[],
      confirmEmpty = false,
      deep?: boolean,
    ): Promise<TaskAccepted> {
      const configured = await scope(selectedDirs);
      await storage.validatePhotoDirs(configured.photoDirs, false);
      const taskId = randomBytes(6).toString('base64url');
      await tasks.create({ taskId, type: 'scan', scanTrigger: 'manual' });
      return enqueue({ type: 'scan', taskId, ...configured, confirmEmpty, deep });
    },

    async uploadPreflight(targetDir: string, names: string[]) {
      const { directory } = await uploadSource(targetDir);
      const seen = new Set<string>();
      const conflicts: number[] = [];
      for (const [index, name] of names.entries()) {
        const filename = uploadName(name);
        if (!filename) continue;
        if (seen.has(filename)) {
          conflicts.push(index);
          continue;
        }
        seen.add(filename);
        if (!imageFormat(filename)) continue;
        try {
          await lstat(resolveWithin(directory, filename));
          conflicts.push(index);
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
        }
      }
      return { conflicts };
    },

    async upload(
      taskId: string,
      files: Extract<IngestionJob, { type: 'upload' }>['files'],
      albumIds: string[],
      targetDir: string,
    ): Promise<TaskAccepted> {
      let version: SourceVersion;
      try {
        const { source } = await uploadSource(targetDir);
        version = { id: source.id, revision: source.revision };
        for (const albumId of albumIds) {
          if (!(await database.daos.album.findByAlbumId(albumId))) throw new NotFoundError('Album');
        }
        await tasks.create({ taskId, type: 'upload', total: files.length });
      } catch (error) {
        await rm(resolveWithin(paths.uploads, taskId), { recursive: true, force: true });
        throw error;
      }
      return enqueue({
        libraryId: libraryId(),
        type: 'upload',
        taskId,
        files,
        albumIds,
        targetDir: resolve(targetDir),
        sourceVersions: [version],
      });
    },

    async status(taskId: string, type?: 'scan' | 'upload'): Promise<TaskDto> {
      const task = await tasks.findByTaskId(taskId);
      if (!task || (type && task.type !== type)) throw new NotFoundError('Task');
      return serializeTask(task);
    },

    async thumbnail(photoId: string, type: string | { trash: string }, ifNoneMatch?: string) {
      const thumbnail =
        typeof type === 'string'
          ? await options.daos.thumbnail.findByPhotoIdAndType(photoId, type)
          : await options.daos.thumbnail.findTrashPreview(photoId, type.trash);
      const tier = typeof type === 'string' ? type : type.trash;
      const format = thumbnail?.format;
      if (!thumbnail || (tier === 'an' ? format !== 'webp' && format !== 'gif' : format !== 'avif'))
        throw new NotFoundError('Thumbnail');
      try {
        const root = await realpath(paths.thumbnails);
        const file = await realpath(resolveWithin(root, thumbnail.filePath));
        resolveWithin(root, file);
        const version = previewVersion(photoId, thumbnail.filePath);
        const immutable =
          /^(?:[a-f0-9]{32}|[a-f0-9]{64})\/(?:(?:sm|md|lg|xl)-[a-f0-9]{16}\.avif|an-[a-f0-9]{16}\.(?:webp|gif))$/.test(
            thumbnail.filePath,
          );
        // Only worker-generated content-addressed names guarantee immutable bytes.
        let tag = `"${version}"`;
        if (!immutable) {
          const info = await stat(file, { bigint: true });
          tag = `"${version}-${info.size}-${info.mtimeNs}-${info.ctimeNs}"`;
        }
        const etag = immutable ? tag : `W/${tag}`;
        const cache = { etag, contentType: `image/${format}` };
        if (
          ifNoneMatch?.trim() === '*' ||
          ifNoneMatch?.split(',').some((candidate) => candidate.trim().replace(/^W\//, '') === tag)
        )
          return cache;
        const handle = await open(file, 'r');
        return { ...cache, stream: handle.createReadStream() };
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
          throw new NotFoundError('Thumbnail file');
        }
        throw error;
      }
    },
  };
}

export type IngestionService = ReturnType<typeof createIngestionService>;
