import { lstat } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';

import { SourceChangedError, withLibrary } from '@day-r/db';
import {
  getAppDataPaths,
  libraryStorage,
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

import { eligible } from './files.ts';
import {
  createImageProcessor,
  hashOriginal,
  storeUpload,
  ImageInputError,
  readImageMetadata,
  type WorkerLogger,
} from './image.ts';
import type { WorkerRepository } from './repository.ts';
import { fileStamp, scanFiles, verifyStamp } from './scan.ts';
import { TaskFailure, taskErrorCode, taskIssue } from './task-error.ts';

function blockedUpload() {
  const message = 'Upload matches a trashed photo';
  return new ImageInputError(message, { cause: new TaskFailure('uploadConflict', message) });
}

export function createProcessor(
  repository: WorkerRepository,
  config: StorageConfig,
  logger: WorkerLogger,
) {
  const paths = getAppDataPaths(config.appDataRoot);
  const prepareImage = createImageProcessor(paths.root, logger, (thumbnail, temporary) =>
    repository.library.rememberPreviews(thumbnail, temporary),
  );

  return (data: IngestionJob, context: JobContext) =>
    withLibrary(data.libraryId, () => processJob(data, context));

  async function processJob(data: IngestionJob, context: JobContext): Promise<IngestionResult> {
    const cleanupFailures = new Set<number>();
    const cleanup = () =>
      data.type === 'metadata-refresh'
        ? Promise.resolve(0)
        : cleanupResources(repository.library, paths.root, logger.warn, cleanupFailures);
    const task = await repository.findTask(data.taskId, data.type);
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
    let issue: ReturnType<typeof taskIssue> | undefined;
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
      const storageConfig = libraryStorage(config, selected.find((source) => source.managed)?.path);
      if (data.type === 'metadata-refresh' || data.type === 'preview') {
        const ids = selected.map(({ id }) => id);
        const candidates =
          data.type === 'preview'
            ? await repository.previewCandidates(ids, !!data.force)
            : await repository.metadataCandidates(ids, data.force);
        counts.total = candidates.length;
        await repository.updateTask(data.taskId, { ...counts, status: 'running' });
        let lastProgress = 0;
        const remaining = new Map(candidates.map((photo) => [photo.photoId, photo]));
        let limitedPhoto: string | undefined;
        const order = remaining.keys();
        while (remaining.size) {
          const requested =
            data.type === 'preview' && remaining.size > 1
              ? (await repository.requestedPreviews()).find((id) => remaining.has(id))
              : undefined;
          const next = requested ?? order.next().value;
          const photo = next && remaining.get(next);
          if (!photo) throw new Error('Maintenance candidate missing from work list');
          remaining.delete(photo.photoId);
          try {
            const update = async () => {
              await assertSources();
              const errors: unknown[] = [];
              for (const { filePath } of photo.PhotoFile) {
                try {
                  if (!selected.some((source) => eligible(source, filePath)))
                    throw new ImageInputError('Metadata source is no longer configured');
                  const directory = await resolveStorageDirectory(storageConfig, dirname(filePath));
                  const file = join(directory, basename(filePath));
                  const stamp = await fileStamp(file);
                  const publish: Array<() => Promise<void>> = [];
                  if (data.type === 'preview') {
                    const hash = await hashOriginal(file);
                    if (hash !== photo.hash) throw new ImageInputError('Original hash changed');
                    const image = await prepareImage(file, undefined, {
                      hash: photo.hash,
                      defer: (fn) => publish.push(fn),
                    });
                    return await repository.library.exclusive(async () => {
                      await assertSources();
                      await resolveStorageDirectory(storageConfig, directory);
                      await verifyStamp(file, stamp);
                      for (const write of publish) await write();
                      const saved = await repository.savePreviews(photo.photoId, image);
                      if (saved && image.animationLimited) limitedPhoto ??= photo.photoId;
                      return saved;
                    });
                  }
                  const metadata = await readImageMetadata(file, photo.hash, logger);
                  return await repository.library.exclusive(async () => {
                    await assertSources();
                    await verifyStamp(file, stamp);
                    return data.force
                      ? repository.saveMetadata(photo.photoId, photo.hash, metadata, true)
                      : repository.saveMetadata(photo.photoId, photo.hash, metadata);
                  });
                } catch (error) {
                  if (!(error instanceof ImageInputError) && !(error instanceof StorageAccessError))
                    throw error;
                  errors.push(error);
                  logger.warn(error, `Metadata source could not be read: ${filePath}`);
                }
              }
              throw new ImageInputError(`No readable original for ${photo.photoId}`, {
                cause: new AggregateError(errors),
              });
            };
            const updated = await update();
            if (updated) counts.success++;
            else counts.skipped++;
          } catch (error) {
            if (!(error instanceof ImageInputError)) throw error;
            counts.failed++;
            issue ??= taskIssue(
              error,
              data.type === 'preview' ? 'preview' : 'metadata',
              photo.photoId,
            );
            logger.error(
              error,
              `${data.type === 'preview' ? 'Preview generation' : 'Metadata refresh'} failed: ${photo.photoId}`,
            );
          }
          counts.processed++;
          if (Date.now() - lastProgress >= 750 || counts.processed === counts.total) {
            lastProgress = Date.now();
            await repository.updateTask(data.taskId, { ...counts });
            await context.progress({ ...counts });
          }
          if (counts.processed % 32 === 0) await cleanup();
        }
        await assertSources();
        const pending = await cleanup();
        await repository.updateTask(data.taskId, {
          ...(issue ??
            (limitedPhoto ? { errorCode: 'animationLimit', errorItem: limitedPhoto } : {})),
          status:
            counts.failed === 0
              ? pending || limitedPhoto
                ? 'partial'
                : 'completed'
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
              await resolveStorageDirectory(storageConfig, path);
              const current = await lstat(path);
              if (current.dev !== identity.dev || current.ino !== identity.ino)
                throw new SourceChangedError('Source identity changed during ingestion');
            },
          };
        }),
      );
      if (targetDirectory && !sources.some((source) => eligible(source, targetDirectory)))
        throw new SourceChangedError('Upload target is no longer eligible');
      const appData = await resolveDataDirectory(storageConfig);
      let scanStats: Awaited<ReturnType<typeof scanFiles>> | undefined;
      if (data.type === 'scan') {
        scanStats = await scanFiles(
          data,
          sources,
          appData,
          storageConfig,
          repository,
          logger,
          context,
          counts,
          cleanup,
        );
      } else {
        if (!targetDirectory) throw new SourceChangedError('Upload target is unavailable');
        const uploadDir = resolveWithin(paths.uploads, data.taskId);
        const files = data.files.map((file) => resolveWithin(uploadDir, file.path));
        counts.total = files.length;
        await repository.updateTask(data.taskId, counts);

        for (const [index, file] of files.entries()) {
          try {
            const stamp = await fileStamp(file);
            const hash = await hashOriginal(file);
            const publish: Array<() => Promise<void>> = [];
            const state = await repository.photoState(hash);
            if (state === 'trashed') throw blockedUpload();
            const prepared =
              state === 'active'
                ? { hash }
                : await prepareImage(file, undefined, {
                    hash,
                    basic: true,
                    defer: (fn) => publish.push(fn),
                  });
            const result = await repository.library.exclusive(async () => {
              await assertSources();
              const source = sources.find((source) => eligible(source, targetDirectory));
              if (!source) throw new SourceChangedError('File is no longer eligible');
              await source.checkIdentity();
              await resolveStorageDirectory(storageConfig, targetDirectory, true);
              await verifyStamp(file, stamp);
              return repository.saveImage(prepared, data.albumIds, async () => {
                const filePath = await storeUpload(file, targetDirectory, hash);
                await verifyStamp(file, stamp);
                await assertSources();
                await source.checkIdentity();
                for (const write of publish) await write();
                return {
                  filePath,
                  fingerprint: await fileStamp(filePath),
                  sourceId: source.id,
                  relativePath: relative(source.path, filePath).split(sep).join('/'),
                };
              });
            });
            if (!result) throw blockedUpload();
            if (result.created) counts.success++;
            else counts.skipped++;
          } catch (error) {
            if (!(error instanceof ImageInputError)) throw error;
            counts.failed++;
            issue ??= taskIssue(error, 'image', data.files[index].name);
            logger.error(error, `Image import failed: ${file}`);
          }
          await cleanup();
          counts.processed++;
          await repository.updateTask(data.taskId, counts);
          await context.progress({ ...counts });
        }

        await assertSources();
      }

      const status =
        counts.failed === 0 ? 'completed' : counts.failed === counts.total ? 'failed' : 'partial';
      await repository.updateTask(data.taskId, {
        ...counts,
        ...scanStats,
        ...issue,
        phase: null,
        status,
      });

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
        const retry = !stale && context.attempt < context.maxAttempts;
        const errorCode = taskErrorCode(error);
        await repository.updateTask(data.taskId, {
          status: retry ? 'pending' : 'failed',
          ...(!retry && errorCode && { errorCode }),
        });
      } catch (statusError) {
        throw new AggregateError([error, statusError], 'Import and task status update both failed');
      }
      // BullMQ recognizes this name across package boundaries and suppresses retries.
      if (stale) error.name = 'UnrecoverableError';
      throw error;
    }
  }
}
