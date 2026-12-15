import { randomBytes } from 'node:crypto';
import { open, realpath, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { createDaos, SourceVersion } from '@day-r/db';
import { taskDtoSchema, type TaskAccepted, type TaskDto, type TaskListQuery } from '@day-r/dto';
import {
  containsPath,
  getAppDataPaths,
  resolveWithin,
  type IngestionJob,
  type IngestionQueue,
} from '@day-r/queue';

import type { Database } from '../database.ts';
import { BadRequestError, NotFoundError, ServiceUnavailableError } from '../http-errors.ts';
import type { StorageService } from './storage.ts';

export interface IngestionOptions {
  queue: IngestionQueue;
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
      status: task.status,
      total: task.total,
      processed: task.processed,
      success: task.success,
      failed: task.failed,
      skipped: task.skipped,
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
      photoDirs: sources.map((source) => source.path),
      sourceVersions: sources.map(({ id, revision }) => ({ id, revision })),
    };
  }
  async function enqueue(data: IngestionJob): Promise<TaskAccepted> {
    try {
      const { jobId } = await options.queue.add(data);
      return { taskId: data.taskId, jobId };
    } catch (error) {
      await tasks.update(data.taskId, { status: 'failed' });
      throw new ServiceUnavailableError('Task could not be queued', { cause: error });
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

    async refreshMetadata(): Promise<TaskAccepted> {
      const configured = await scope();
      const taskId = randomBytes(6).toString('base64url');
      await tasks.create({ taskId, type: 'metadata-refresh' });
      return enqueue({ type: 'metadata-refresh', taskId, ...configured });
    },

    async scan(selectedDirs?: string[], confirmEmpty = false): Promise<TaskAccepted> {
      const configured = await scope(selectedDirs);
      await storage.validatePhotoDirs(configured.photoDirs, false);
      const taskId = randomBytes(6).toString('base64url');
      await tasks.create({ taskId, type: 'scan' });
      return enqueue({ type: 'scan', taskId, ...configured, confirmEmpty });
    },

    async upload(
      taskId: string,
      files: Extract<IngestionJob, { type: 'upload' }>['files'],
      albumIds: string[],
      targetDir: string,
    ): Promise<TaskAccepted> {
      let version: SourceVersion;
      try {
        const source = (await database.library.sources()).find(
          (row) =>
            row.enabled &&
            containsPath(row.path, targetDir) &&
            !row.exclusions.some((child) => containsPath(join(row.path, child), targetDir)),
        );
        if (!source) throw new BadRequestError('Select an enabled, non-ignored upload directory');
        await storage.uploadTarget(targetDir, [source.path]);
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

    async thumbnail(photoId: string, type: string) {
      const thumbnail = await options.daos.thumbnail.findByPhotoIdAndType(photoId, type);
      if (!thumbnail) throw new NotFoundError('Thumbnail');
      try {
        const root = await realpath(paths.thumbnails);
        const file = await realpath(resolveWithin(root, thumbnail.filePath));
        resolveWithin(root, file);
        const handle = await open(file, 'r');
        return { stream: handle.createReadStream(), contentType: `image/${thumbnail.format}` };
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
