import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';

import { z } from 'zod';

import {
  createPrismaClient,
  fileScope,
  withLibrary,
  type PrismaClient,
  type SourceRecord,
} from '@day-r/db';
import {
  cleanupResources,
  getAppDataPaths,
  libraryStorage,
  resolveDataDirectory,
  resolveStorageDirectory,
  storageEnvSchema,
  storageSourceContains,
  type StorageConfig,
} from '@day-r/queue';

import { eligible } from './files.ts';
import { hashOriginal, ImageInputError, type WorkerLogger } from './image.ts';
import { prepareAsset } from './media-asset.ts';
import { createWorkerRepository, type WorkerRepository } from './repository.ts';
import { verifyStamp } from './scan.ts';
import { taskErrorCode } from './task-error.ts';

export function dedupOptions(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      apply: { type: 'boolean', default: false },
      after: { type: 'string', default: '0' },
      limit: { type: 'string', default: '100' },
    },
  });
  const integer = z.string().regex(/^\d+$/).transform(Number);
  return {
    apply: values.apply,
    after: integer.pipe(z.int().max(2147483647)).parse(values.after),
    limit: integer.pipe(z.int().min(1).max(1000)).parse(values.limit),
  };
}

type Candidate = { id: number; libraryId: number; photoId: string; hash: string };
type Copy = {
  id: number;
  sourceId: number;
  filePath: string;
  relativePath: string;
  indexedSize: bigint | null;
  indexedMtimeNs: bigint | null;
};

async function inspect(storage: StorageConfig, source: SourceRecord, copy: Copy) {
  const { filePath, relativePath } = copy;
  if (
    !eligible(source, filePath) ||
    !storageSourceContains(storage, source.path, filePath) ||
    relativePath.includes('\\') ||
    relative(source.path, filePath).split(sep).join('/') !== relativePath
  )
    throw new ImageInputError('Unsafe or excluded original');
  const root = await lstat(await resolveStorageDirectory(storage, source.path), { bigint: true });
  await resolveStorageDirectory(storage, dirname(filePath));
  const file = await lstat(filePath, { bigint: true });
  if (
    !file.isFile() ||
    file.nlink !== 1n ||
    (copy.indexedSize !== null && file.size !== copy.indexedSize) ||
    (copy.indexedMtimeNs !== null && file.mtimeNs !== copy.indexedMtimeNs)
  )
    throw new ImageInputError('Unsafe or changed indexed file');
  return { root, file };
}

async function verifyOriginal(
  db: PrismaClient,
  repo: WorkerRepository,
  storage: StorageConfig,
  photo: Candidate,
  source: SourceRecord,
  copy: Copy,
) {
  const { filePath } = copy;
  const before = await inspect(storage, source, copy);
  const stamp = { indexedSize: before.file.size, indexedMtimeNs: before.file.mtimeNs };
  const identity = await hashOriginal(filePath);
  if (identity.hash !== photo.hash || !/^[a-f0-9]{64}$/.test(identity.assetId))
    throw new ImageInputError('Original content changed');

  async function recheck() {
    const [current] = await repo.library.assertSources([source.path], [source]);
    const indexed = await db.photoFile.findFirst({
      where: {
        ...fileScope([current]),
        ...copy,
        missingSince: null,
        Photo: { ...photo, assetId: null, trashedAt: null },
      },
      select: { id: true },
    });
    if (!indexed) throw new ImageInputError('Indexed photo or copy changed');
    const { root, file } = await inspect(storage, current, copy);
    if (
      root.dev !== before.root.dev ||
      root.ino !== before.root.ino ||
      file.dev !== before.file.dev ||
      file.ino !== before.file.ino ||
      file.ctimeNs !== before.file.ctimeNs
    )
      throw new ImageInputError('Source or original identity changed');
    await verifyStamp(filePath, stamp);
  }
  await recheck();
  return { identity, recheck };
}

async function checkPreviewDirectories(data: string, assetId: string) {
  const { thumbnails } = getAppDataPaths(data);
  for (const path of [thumbnails, join(thumbnails, assetId)]) {
    try {
      if (!(await lstat(path)).isDirectory()) throw new ImageInputError('Unsafe preview directory');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
      throw error;
    }
  }
}

async function migratePhoto(
  db: PrismaClient,
  repo: WorkerRepository,
  config: StorageConfig,
  photo: Candidate,
  apply: boolean,
  logger: WorkerLogger,
) {
  const sources = (await repo.library.sources()).filter((source) => source.enabled);
  const storage = libraryStorage(config, sources.find((source) => source.managed)?.path);
  let after = 0;
  while (sources.length) {
    const copies = await db.photoFile.findMany({
      where: {
        ...fileScope(sources),
        id: { gt: after },
        missingSince: null,
        Photo: { ...photo, assetId: null, trashedAt: null },
      },
      orderBy: { id: 'asc' },
      take: 50,
      select: {
        id: true,
        sourceId: true,
        filePath: true,
        relativePath: true,
        indexedSize: true,
        indexedMtimeNs: true,
      },
    });
    if (!copies.length) break;
    for (const copy of copies) {
      after = copy.id;
      const source = sources.find((item) => item.id === copy.sourceId);
      if (!source) continue;
      let verified;
      try {
        verified = await verifyOriginal(db, repo, storage, photo, source, copy);
      } catch (error) {
        if (
          !(error instanceof ImageInputError) &&
          !['permission', 'storage', 'sourceChanged'].includes(taskErrorCode(error) ?? '')
        )
          throw error;
        logger.warn(error, `Skipped photo ${photo.id} copy ${copy.id}`);
        continue;
      }
      if (!apply) return 'verified';
      const { identity, recheck } = verified;
      const data = await resolveDataDirectory(storage);
      await checkPreviewDirectories(data, identity.assetId);
      const saved = await prepareAsset(
        repo,
        copy.filePath,
        data,
        logger,
        identity,
        'full',
        (image, publish) =>
          repo.library.exclusive(async () => {
            await recheck();
            await checkPreviewDirectories(data, identity.assetId);
            await publish();
            return repo.savePreviews(photo.photoId, image);
          }),
      );
      if (!saved) throw new ImageInputError('Photo changed before save');
      return 'updated';
    }
    if (copies.length < 50) break;
  }
  logger.warn(null, `Skipped photo ${photo.id}: no readable eligible original`);
  return 'skipped';
}

export async function dedupMedia(
  db: PrismaClient,
  repo: WorkerRepository,
  storage: StorageConfig,
  options: ReturnType<typeof dedupOptions>,
  logger: WorkerLogger,
) {
  const counts = {
    verified: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    cleanupFailed: 0,
    after: options.after,
  };
  const photos = await db.photo.findMany({
    where: { assetId: null, trashedAt: null, id: { gt: options.after } },
    select: { id: true, libraryId: true, photoId: true, hash: true },
    orderBy: { id: 'asc' },
    take: options.limit,
  });
  for (const photo of photos) {
    await withLibrary(photo.libraryId, async () => {
      try {
        const result = await migratePhoto(db, repo, storage, photo, options.apply, logger);
        counts[result]++;
        if (result !== 'updated') return;
      } catch (error) {
        if (error instanceof ImageInputError || taskErrorCode(error) === 'sourceChanged') {
          logger.warn(error, `Skipped photo ${photo.id}`);
          counts.skipped++;
        } else {
          logger.error(error, `Failed photo ${photo.id}`);
          counts.failed++;
        }
        return;
      }
      // savePreviews queues obsolete thumbnails. Only accept this library's legacy keys.
      const directory =
        photo.libraryId === 1
          ? photo.hash
          : createHash('md5').update(`${photo.libraryId}:${photo.hash}`).digest('hex');
      const library = repo.library;
      counts.cleanupFailed += await cleanupResources(
        {
          ...library,
          pending: async () =>
            (await library.pending()).filter(
              ({ kind, filePath }) =>
                kind === 'thumbnail' &&
                filePath.startsWith(directory + '/') &&
                /^[a-f0-9]{32}\/(sm|md|lg|xl|an)-[a-f0-9]{16}\.(avif|gif|webp)$/.test(filePath),
            ),
        },
        storage.appDataRoot,
        logger.warn,
      );
    });
    counts.after = photo.id;
  }
  return { ...counts, done: photos.length < options.limit };
}

if (import.meta.main) {
  const options = dedupOptions(process.argv.slice(2));
  const storage = storageEnvSchema.parse(process.env);
  const db = createPrismaClient(z.url().parse(process.env.DATABASE_URL));
  try {
    const counts = await dedupMedia(db, createWorkerRepository(db), storage, options, {
      warn: (error, message) => console.warn(message, error),
      error: (error, message) => console.error(message, error),
    });
    console.log(options.apply ? 'Media deduplication' : 'Dry run', counts);
    if (counts.failed || counts.cleanupFailed) process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
