import { lstat } from 'node:fs/promises';
import { dirname, relative, sep } from 'node:path';
import { Readable } from 'node:stream';

import { SourceChangedError, type SourceRecord } from '@day-r/db';
import {
  getAppDataPaths,
  resolveStorageDirectory,
  resolveWithin,
  type IngestionJob,
  type IngestionResult,
  type JobContext,
  type StorageConfig,
} from '@day-r/queue';

import { discoverImages, eligible, missingFiles } from './files.ts';
import {
  createImageProcessor,
  hashOriginal,
  ImageInputError,
  ImagePixelLimitError,
  type WorkerLogger,
} from './image.ts';
import type { WorkerRepository } from './repository.ts';
import { taskIssue } from './task-error.ts';

type Source = SourceRecord & { checkIdentity(): Promise<void> };
type ScanJob = Extract<IngestionJob, { type: 'scan' }>;

export async function fileStamp(path: string) {
  const file = await lstat(path, { bigint: true }).catch((cause: unknown) => {
    throw new ImageInputError('Could not inspect original', { cause });
  });
  if (!file.isFile() || file.nlink !== 1n)
    throw new ImageInputError('Expected a single regular image file');
  return { indexedSize: file.size, indexedMtimeNs: file.mtimeNs };
}

export async function verifyStamp(path: string, before: Awaited<ReturnType<typeof fileStamp>>) {
  const after = await fileStamp(path);
  if (after.indexedSize !== before.indexedSize || after.indexedMtimeNs !== before.indexedMtimeNs)
    throw new ImageInputError('File changed during processing; retry required');
}

async function intact(root: string, previews: { filePath: string; size: number }[]) {
  if (!previews.length) return false;
  for (const preview of previews) {
    try {
      const file = await lstat(resolveWithin(root, preview.filePath));
      if (!file.isFile() || file.size !== preview.size) return false;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
      throw error;
    }
  }
  return true;
}

export async function scanFiles(
  job: ScanJob,
  sources: Source[],
  appData: string,
  config: StorageConfig,
  repo: WorkerRepository,
  logger: WorkerLogger,
  context: JobContext,
  counts: IngestionResult,
  cleanup: () => Promise<number>,
) {
  const { taskId, sourceVersions, photoDirs } = job;
  const check = () => repo.library.assertSources(photoDirs, sourceVersions);
  const prepare = createImageProcessor(appData, logger, repo.library.rememberPreviews);
  const thumbnails = getAppDataPaths(appData).thumbnails;
  const seen = new Set<string>();
  let discovered = false;
  async function* discover() {
    // A storage root and its separately authorized managed source must both be scanned.
    for (const { path, exclusions } of sources) {
      const ignored = [appData, ...exclusions.map((x) => resolveWithin(path, x))];
      for await (const file of discoverImages([path], ignored, config.managedRoot)) {
        counts.total++;
        yield file;
      }
    }
    discovered = true;
  }
  const stats = { unchanged: 0, duplicates: 0, updated: 0, removed: 0 };
  let pixelLimitFailures = 0;
  let issue: ReturnType<typeof taskIssue> | undefined;
  let last = 0;
  async function progress(phase: string, force = false) {
    if (!force && Date.now() - last < 750) return;
    last = Date.now();
    const snapshot = { ...counts, total: phase === 'discovering' ? 0 : counts.total };
    await repo.updateTask(taskId, { ...snapshot, ...stats, phase });
    await context.progress(snapshot);
  }

  async function batch(files: string[]) {
    await check();
    const index = new Map((await repo.lookupFiles(files)).map((row) => [row.filePath, row]));
    const pending = new Map<string, Promise<void>>();
    async function processFile(file: string) {
      const source = sources.find((s) => eligible(s, file));
      if (!source) throw new SourceChangedError('File is no longer eligible');
      await resolveStorageDirectory(config, dirname(file));
      const fingerprint = await fileStamp(file);
      const old = index.get(file);
      if (old && !old.Photo.trashedAt && !(await intact(thumbnails, old.Photo.Thumbnail)))
        await repo.invalidatePreviews(old.Photo.hash);
      const matches =
        old &&
        !old.missingSince &&
        old.sourceId === source.id &&
        old.indexedSize === fingerprint.indexedSize &&
        old.indexedMtimeNs === fingerprint.indexedMtimeNs;
      if (matches && !job.deep) {
        stats.unchanged++;
        counts.skipped++;
        return;
      }
      const hash = await hashOriginal(file);
      if (matches && old.Photo.hash === hash) {
        await verifyStamp(file, fingerprint);
        stats.unchanged++;
        counts.skipped++;
        return;
      }
      const location = {
        sourceId: source.id,
        relativePath: relative(source.path, file).split(sep).join('/'),
      };
      const commit = async () => {
        const publish: Array<() => Promise<void>> = [];
        const state = await repo.photoState(hash);
        const image =
          state !== 'new'
            ? { hash }
            : await prepare(file, undefined, {
                hash,
                basic: true,
                defer: (fn) => publish.push(fn),
              });
        const result = await repo.library.exclusive(async () => {
          await check();
          await source.checkIdentity();
          await resolveStorageDirectory(config, dirname(file));
          await verifyStamp(file, fingerprint);
          for (const write of publish) await write();
          return repo.saveImage(image, [], { ...location, filePath: file, fingerprint });
        });
        if (!result) {
          counts.skipped++;
          return;
        }
        if (old && old.Photo.hash !== hash) stats.updated++;
        else if (old) stats.unchanged++;
        else if (!result.created) stats.duplicates++;
        if (result.created) counts.success++;
        else counts.skipped++;
      };
      // Equal content discovered concurrently must not be encoded a second time.
      const current = (pending.get(hash) ?? Promise.resolve()).then(commit);
      pending.set(hash, current);
      await current;
    }
    for (let i = 0; i < files.length; i += 2) {
      const results = await Promise.allSettled(files.slice(i, i + 2).map(processFile));
      for (const [offset, result] of results.entries()) {
        if (result.status === 'rejected') {
          if (!(result.reason instanceof ImageInputError)) throw result.reason;
          if (result.reason instanceof ImagePixelLimitError) pixelLimitFailures++;
          issue ??= taskIssue(result.reason, 'image', files[i + offset]);
          logger.error(result.reason, `Image import failed: ${files[i + offset]}`);
          counts.failed++;
        }
        counts.processed++;
      }
      await progress(discovered ? 'indexing' : 'discovering');
    }
    if (pending.size) await cleanup();
  }

  const files: string[] = [];
  await progress('discovering', true);
  // Read ahead while encoders run, with backpressure for very large libraries.
  const paths: AsyncIterable<string> = Readable.from(discover(), { highWaterMark: 4096 });
  for await (const file of paths) {
    seen.add(file);
    files.push(file);
    if (seen.size === 2 || files.length === 64) await batch(files.splice(0));
  }
  if (files.length) await batch(files);
  await progress('reconciling', true);
  if (counts.failed === pixelLimitFailures) {
    await repo.library.exclusive(async () => {
      await check();
      const absent = await missingFiles(
        sources,
        repo,
        appData,
        !job.automatic && job.confirmEmpty,
        seen,
        job.automatic,
      );
      for (const source of sources) await source.checkIdentity();
      const remove = job.automatic && absent.length ? await repo.deferMissing(absent) : absent;
      await repo.library.reconcile(photoDirs, remove, sourceVersions);
      stats.removed += remove.length;
    });
  } else await check();
  return { ...stats, ...issue };
}
