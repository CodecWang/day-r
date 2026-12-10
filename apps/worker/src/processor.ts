import { rm } from 'node:fs/promises';
import {
  mediaPaths,
  createStorageConfig,
  resolveStorageDirectory,
  resolveUploadDirectory,
  resolveWithin,
  type StorageConfig,
  type IngestionJob,
  type IngestionResult,
  type JobContext,
} from '@day-r/queue';
import { collectImages, reconcileFiles } from './files.ts';
import { createImageProcessor, ImageInputError, type WorkerLogger } from './image.ts';
import type { WorkerRepository } from './repository.ts';

export function createProcessor(
  repository: WorkerRepository,
  config: StorageConfig,
  logger: WorkerLogger,
) {
  const storage = createStorageConfig(config);
  const paths = mediaPaths(storage.data.mountPath ?? storage.data.path);
  const prepareImage = createImageProcessor(paths.root, logger);

  return async (data: IngestionJob, context: JobContext): Promise<IngestionResult> => {
    const task = await repository.findTask(data.taskId);
    if (!task) throw new Error(`Queue task ${data.taskId} does not exist`);
    if (
      ['completed', 'partial', 'failed'].includes(task.status) &&
      task.processed === task.total &&
      (task.total > 0 || task.status === 'completed')
    ) {
      return {
        total: task.total,
        processed: task.processed,
        success: task.success,
        failed: task.failed,
        skipped: task.skipped,
      };
    }
    const counts: IngestionResult = { total: 0, processed: 0, success: 0, failed: 0, skipped: 0 };
    try {
      await repository.updateTask(data.taskId, { ...counts, status: 'running' });
      let targetDirectory: string | undefined;
      if (data.type === 'upload') {
        const setting = await repository.findPhotoDirs();
        if (setting === null) throw new Error('Configure photoDirs before uploading');
        targetDirectory = await resolveUploadDirectory(
          storage,
          data.targetDir,
          JSON.parse(setting),
        );
      }
      const scan =
        data.type === 'scan'
          ? await collectImages(
              await Promise.all(
                data.photoDirs.map((path) => resolveStorageDirectory(storage, path)),
              ),
              [paths.root],
            )
          : null;
      const uploadDir = resolveWithin(paths.uploads, data.taskId);
      const files = scan
        ? scan.files
        : data.type === 'upload'
          ? data.files.map((file) => resolveWithin(uploadDir, file.path))
          : [];
      counts.total = files.length;
      await repository.updateTask(data.taskId, counts);
      for (const file of files) {
        try {
          const image = await prepareImage(file, targetDirectory);
          const result = await repository.saveImage(
            image,
            data.type === 'upload' ? data.albumIds : [],
          );
          if (result.created) counts.success++;
          else counts.skipped++;
        } catch (error) {
          if (!(error instanceof ImageInputError)) throw error;
          counts.failed++;
          logger.error(error, `Image import failed: ${file}`);
        }
        counts.processed++;
        await repository.updateTask(data.taskId, counts);
        await context.progress({ ...counts });
      }
      if (scan) await reconcileFiles(scan.roots, repository);
      const status =
        counts.failed === 0 ? 'completed' : counts.failed === counts.total ? 'failed' : 'partial';
      await repository.updateTask(data.taskId, { ...counts, status });
      if (data.type === 'upload' && status === 'completed') {
        try {
          await rm(uploadDir, { recursive: true, force: true });
        } catch (error) {
          logger.warn(error, `Import succeeded but upload staging cleanup failed: ${uploadDir}`);
        }
      }
      return counts;
    } catch (error) {
      try {
        await repository.updateTask(data.taskId, {
          status: context.attempt < context.maxAttempts ? 'pending' : 'failed',
        });
      } catch (statusError) {
        throw new AggregateError([error, statusError], 'Import and task status update both failed');
      }
      throw error;
    }
  };
}
