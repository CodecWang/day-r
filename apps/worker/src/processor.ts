import { stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import {
  getAppDataPaths,
  resolveStorageDirectory,
  resolveUploadDirectory,
  resolveWithin,
  type StorageConfig,
  type IngestionJob,
  type IngestionResult,
  type JobContext,
  cleanupResources,
  containsPath,
  StorageAccessError,
} from '@day-r/queue';

import { collectImages, missingFiles } from './files.ts';
import {
  createImageProcessor,
  ImageInputError,
  readImageMetadata,
  type WorkerLogger,
} from './image.ts';
import type { WorkerRepository } from './repository.ts';

export function createProcessor(
  repository: WorkerRepository,
  storageConfig: StorageConfig,
  logger: WorkerLogger,
) {
  const paths = getAppDataPaths(storageConfig.appDataRoot);
  const prepareImage = createImageProcessor(
    paths.root,
    logger,
    repository.library.rememberPreviews,
  );

  return async (data: IngestionJob, context: JobContext): Promise<IngestionResult> => {
    const cleanupFailures = new Set<number>();
    const cleanup = () =>
      data.type === 'metadata-refresh'
        ? Promise.resolve(0)
        : cleanupResources(repository.library, paths.root, logger.warn, cleanupFailures);
    const task = await repository.findTask(data.taskId);
    if (!task) throw new Error(`Queue task ${data.taskId} does not exist`);

    const pending = await cleanup();
    if (
      ['completed', 'partial', 'failed'].includes(task.status) &&
      task.processed === task.total &&
      (task.total > 0 || task.status === 'completed')
    ) {
      if (pending && !task.failed) await repository.updateTask(data.taskId, { status: 'partial' });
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
      if (data.type === 'metadata-refresh') {
        const candidates = await repository.metadataCandidates();
        counts.total = candidates.length;
        await repository.updateTask(data.taskId, { ...counts, status: 'running' });
        for (const photo of candidates) {
          try {
            const updated = await repository.library.exclusive(async () => {
              await repository.library.assertSources(data.photoDirs);
              let metadata: Awaited<ReturnType<typeof readImageMetadata>> | undefined;
              const errors: unknown[] = [];
              for (const { filePath } of photo.PhotoFile) {
                try {
                  if (!data.photoDirs.some((source) => containsPath(source, filePath)))
                    throw new ImageInputError('Metadata source is no longer configured');
                  const directory = await resolveStorageDirectory(storageConfig, dirname(filePath));
                  metadata = await readImageMetadata(
                    join(directory, basename(filePath)),
                    photo.hash,
                    logger,
                  );
                  break;
                } catch (error) {
                  if (!(error instanceof ImageInputError) && !(error instanceof StorageAccessError))
                    throw error;
                  errors.push(error);
                  logger.warn(error, `Metadata source could not be read: ${filePath}`);
                }
              }
              if (!metadata)
                throw new ImageInputError(`No readable original for ${photo.photoId}`, {
                  cause: new AggregateError(errors),
                });
              await repository.library.assertSources(data.photoDirs);
              return repository.saveMetadata(photo.photoId, photo.hash, metadata);
            });
            if (updated) counts.success++;
            else counts.skipped++;
          } catch (error) {
            if (!(error instanceof ImageInputError)) throw error;
            counts.failed++;
            logger.error(error, `Metadata refresh failed: ${photo.photoId}`);
          }
          counts.processed++;
          await repository.updateTask(data.taskId, counts);
          await context.progress({ ...counts });
        }
        await repository.updateTask(data.taskId, {
          status:
            counts.failed === 0
              ? 'completed'
              : counts.failed === counts.total
                ? 'failed'
                : 'partial',
        });
        return counts;
      }
      let sourcePaths: string[];
      if (data.type === 'scan') sourcePaths = data.photoDirs;
      else {
        const value: unknown = JSON.parse((await repository.findPhotoDirs()) ?? 'null');
        if (!Array.isArray(value) || !value.every((path) => typeof path === 'string'))
          throw new Error('Configure photoDirs before uploading');
        sourcePaths = value.filter((path) => containsPath(path, data.targetDir));
      }

      await repository.library.exclusive(() => repository.library.assertSources(sourcePaths));
      await repository.updateTask(data.taskId, { ...counts, status: 'running' });
      let targetDirectory: string | undefined;

      if (data.type === 'upload') {
        const setting = await repository.findPhotoDirs();
        if (setting === null) throw new Error('Configure photoDirs before uploading');
        targetDirectory = await resolveUploadDirectory(
          storageConfig,
          data.targetDir,
          JSON.parse(setting),
        );
      }

      const directories =
        data.type === 'scan'
          ? await Promise.all(
              data.photoDirs.map((path) => resolveStorageDirectory(storageConfig, path)),
            )
          : [];
      const identities = await Promise.all(directories.map((path) => stat(path)));
      const scan = data.type === 'scan' ? await collectImages(directories, [paths.root]) : null;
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
          const result = await repository.library.exclusive(async () => {
            await repository.library.assertSources(sourcePaths);
            const image = await prepareImage(file, targetDirectory);
            await repository.library.assertSources(sourcePaths);
            return repository.saveImage(image, data.type === 'upload' ? data.albumIds : []);
          });
          if (result.created) counts.success++;
          else counts.skipped++;
        } catch (error) {
          if (!(error instanceof ImageInputError)) throw error;
          counts.failed++;
          logger.error(error, `Image import failed: ${file}`);
        }
        await cleanup();
        counts.processed++;
        await repository.updateTask(data.taskId, counts);
        await context.progress({ ...counts });
      }

      if (scan && counts.failed === 0) {
        await repository.library.exclusive(async () => {
          await repository.library.assertSources(sourcePaths);
          for (const [index, root] of directories.entries()) {
            const current = await stat(root);
            if (current.dev !== identities[index].dev || current.ino !== identities[index].ino)
              throw new Error(
                'Source identity changed during scan; index cleanup was not performed',
              );
          }
          const absent = await missingFiles(
            scan.roots,
            repository,
            data.type === 'scan' && data.confirmEmpty,
          );
          await repository.library.reconcile(sourcePaths, absent);
        });
      }

      const status =
        counts.failed === 0 ? 'completed' : counts.failed === counts.total ? 'failed' : 'partial';
      await repository.updateTask(data.taskId, { ...counts, status });

      if (data.type === 'upload' && status === 'completed') {
        await repository.library.scheduleUploadDeletion(data.taskId);
      }

      const cleanupPending = await cleanup();
      await repository.updateTask(data.taskId, {
        status: cleanupPending && status === 'completed' ? 'partial' : status,
      });
      return counts;
    } catch (error) {
      await cleanup();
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
