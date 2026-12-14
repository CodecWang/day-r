import { randomBytes } from 'node:crypto';
import { open, realpath, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

import type { createDaos } from '@day-r/db';
import {
  photoDirectoriesSchema,
  taskDtoSchema,
  type TaskAccepted,
  type TaskDto,
  type TaskListQuery,
} from '@day-r/dto';
import {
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
  async function readPhotoDirs(): Promise<unknown> {
    const setting = await database.daos.setting.findByKey('photoDirs');
    if (!setting?.value) throw new BadRequestError('Configure photoDirs before ingestion');
    try {
      return JSON.parse(setting.value);
    } catch (error) {
      throw new BadRequestError('photoDirs must contain a JSON array', { cause: error });
    }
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
      const configured = photoDirectoriesSchema.safeParse(await readPhotoDirs());
      if (!configured.success)
        throw new BadRequestError('Configure photoDirs before refreshing metadata');
      const taskId = randomBytes(6).toString('base64url');
      await tasks.create({ taskId, type: 'metadata-refresh' });
      return enqueue({ type: 'metadata-refresh', taskId, photoDirs: configured.data });
    },

    async scan(selectedDirs?: string[], confirmEmpty = false): Promise<TaskAccepted> {
      const configured = photoDirectoriesSchema.safeParse(await readPhotoDirs());
      if (!configured.success) throw new BadRequestError('Configure photoDirs before scanning');
      if (selectedDirs?.some((path) => !configured.data.includes(path))) {
        throw new BadRequestError('Scan directories must be configured content sources');
      }
      const photoDirs = await storage.validatePhotoDirs(selectedDirs ?? configured.data, false);
      const taskId = randomBytes(6).toString('base64url');
      await tasks.create({ taskId, type: 'scan' });
      return enqueue({ type: 'scan', taskId, photoDirs, confirmEmpty });
    },

    async upload(
      taskId: string,
      files: Extract<IngestionJob, { type: 'upload' }>['files'],
      albumIds: string[],
      targetDir: string,
    ): Promise<TaskAccepted> {
      try {
        await storage.uploadTarget(targetDir, await readPhotoDirs());
        for (const albumId of albumIds) {
          if (!(await database.daos.album.findByAlbumId(albumId))) throw new NotFoundError('Album');
        }
        await tasks.create({ taskId, type: 'upload', total: files.length });
      } catch (error) {
        await rm(resolveWithin(paths.uploads, taskId), { recursive: true, force: true });
        throw error;
      }
      return enqueue({ type: 'upload', taskId, files, albumIds, targetDir: resolve(targetDir) });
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
