import { lstat } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';

import { SourceChangedError } from '@day-r/db';
import {
  getAppDataPaths,
  resolveDataDirectory,
  resolveStorageDirectory,
  resolveUploadDirectory,
  resolveWithin,
  type StorageConfig,
  type IngestionJob,
  type IngestionResult,
  type JobContext,
  cleanupResources,
  StorageAccessError,
} from '@day-r/queue';

import { collectImages, eligible, missingFiles } from './files.ts';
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

    if (
      ['completed', 'partial', 'failed'].includes(task.status) &&
      task.processed === task.total &&
      (task.total > 0 || task.status === 'completed')
    ) {
      const pending = await cleanup();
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
      const sourcePaths =
        data.type === 'upload'
          ? (await repository.library.sources())
              .filter((source) => eligible(source, data.targetDir))
              .map((source) => source.path)
          : data.photoDirs;
      if (data.type === 'upload' && !sourcePaths.length)
        throw new SourceChangedError('Upload target is outside eligible content sources');
      const assertSources = () =>
        repository.library.assertSources(sourcePaths, data.sourceVersions);
      const selected = await repository.library.exclusive(assertSources);
      if (data.type === 'metadata-refresh') {
        const candidates = await repository.metadataCandidates(selected.map(({ id }) => id));
        counts.total = candidates.length;
        await repository.updateTask(data.taskId, { ...counts, status: 'running' });
        for (const photo of candidates) {
          try {
            const updated = await repository.library.exclusive(async () => {
              await assertSources();
              let metadata: Awaited<ReturnType<typeof readImageMetadata>> | undefined;
              const errors: unknown[] = [];
              for (const { filePath } of photo.PhotoFile) {
                try {
                  if (!selected.some((source) => eligible(source, filePath)))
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
              await assertSources();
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
        await assertSources();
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
      await repository.updateTask(data.taskId, { ...counts, status: 'running' });
      const targetDirectory =
        data.type === 'upload'
          ? await resolveUploadDirectory(storageConfig, data.targetDir, sourcePaths)
          : undefined;
      const sources = await Promise.all(
        selected.map(async (source) => {
          const path = await resolveStorageDirectory(storageConfig, source.path);
          const identity = await lstat(path);
          return {
            ...source,
            path,
            async checkIdentity() {
              const current = await lstat(path);
              if (current.dev !== identity.dev || current.ino !== identity.ino)
                throw new SourceChangedError('Source identity changed during ingestion');
            },
          };
        }),
      );
      if (targetDirectory && !sources.some((source) => eligible(source, targetDirectory)))
        throw new SourceChangedError('Upload target is no longer eligible');
      const directories = sources.map(({ path }) => path);
      const appData = await resolveDataDirectory(storageConfig);
      const scan =
        data.type === 'scan'
          ? await collectImages(directories, [
              appData,
              ...sources.flatMap(({ path, exclusions }) =>
                exclusions.map((item) => resolveWithin(path, item)),
              ),
            ])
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
          const result = await repository.library.exclusive(async () => {
            await assertSources();
            const source = sources.find((source) => eligible(source, targetDirectory ?? file));
            if (!source) throw new SourceChangedError('File is no longer eligible');
            await source.checkIdentity();
            await resolveStorageDirectory(
              storageConfig,
              targetDirectory ?? dirname(file),
              !!targetDirectory,
            );
            const image = await prepareImage(file, targetDirectory);
            await assertSources();
            await source.checkIdentity();
            return repository.saveImage(image, data.type === 'upload' ? data.albumIds : [], {
              sourceId: source.id,
              relativePath: relative(source.path, image.filePath).split(sep).join('/'),
            });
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
          await assertSources();
          const absent = await missingFiles(
            sources,
            repository,
            appData,
            data.type === 'scan' && data.confirmEmpty,
          );
          for (const source of sources) await source.checkIdentity();
          await repository.library.reconcile(sourcePaths, absent, data.sourceVersions);
        });
      } else {
        await assertSources();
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
      const stale = error instanceof SourceChangedError;
      if (!stale) await cleanup();
      try {
        await repository.updateTask(data.taskId, {
          status: !stale && context.attempt < context.maxAttempts ? 'pending' : 'failed',
        });
      } catch (statusError) {
        throw new AggregateError([error, statusError], 'Import and task status update both failed');
      }
      // BullMQ recognizes this name across package boundaries and suppresses retries.
      if (stale) error.name = 'UnrecoverableError';
      throw error;
    }
  };
}
