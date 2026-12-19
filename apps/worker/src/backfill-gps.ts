import { basename, dirname, join } from 'node:path';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import sharp from 'sharp';
import { z } from 'zod';

import {
  createLibrary,
  fileScope,
  type Library,
  libraryId,
  PrismaClient,
  utcDatabaseUrl,
  withLibrary,
} from '@day-r/db';
import {
  resolveStorageDirectory,
  StorageAccessError,
  type StorageConfig,
  storageEnvSchema,
} from '@day-r/queue';

import { eligible } from './files.ts';
import { ImageInputError, readImageMetadata, type WorkerLogger } from './image.ts';
import { fileStamp, verifyStamp } from './scan.ts';

export async function backfillGps(
  client: PrismaClient,
  library: Pick<Library, 'sources' | 'assertSources' | 'exclusive'>,
  storage: StorageConfig,
  logger: WorkerLogger,
) {
  const sources = (await library.sources()).filter((source) => source.enabled);
  const paths = sources.map((source) => source.path);
  const files = fileScope(sources);
  const missing = {
    libraryId: libraryId(),
    trashedAt: null,
    PhotoFile: { some: files },
    OR: [{ Exif: null }, { Exif: { gpsLatitude: null, gpsLongitude: null } }],
  };
  const counts = { updated: 0, skipped: 0, failed: 0 };
  let after = 0;
  while (sources.length) {
    const photos = await client.photo.findMany({
      where: { ...missing, id: { gt: after } },
      orderBy: { id: 'asc' },
      take: 100,
      select: {
        id: true,
        hash: true,
        photoId: true,
        PhotoFile: { where: files, select: { filePath: true, sourceId: true } },
      },
    });
    if (!photos.length) break;
    for (const { id, photoId, hash, PhotoFile } of photos) {
      after = id;
      await library.assertSources(paths, sources);
      let outcome: keyof typeof counts = 'failed';
      for (const { filePath, sourceId } of PhotoFile) {
        try {
          if (!sources.some((source) => source.id === sourceId && eligible(source, filePath)))
            throw new ImageInputError('Original outside eligible source');
          const directory = await resolveStorageDirectory(storage, dirname(filePath));
          const file = join(directory, basename(filePath));
          const stamp = await fileStamp(file);
          const { exif } = await readImageMetadata(file, hash, logger);
          const { gpsLatitude, gpsLongitude } = exif;
          if (gpsLatitude === null || gpsLongitude === null) {
            outcome = 'skipped';
            break;
          }
          const gps = { gpsLatitude, gpsLongitude };
          outcome = await library.exclusive(async () => {
            await library.assertSources(paths, sources);
            await verifyStamp(file, stamp);
            const where = { ...missing, photoId, hash };
            if (!(await client.photo.findUnique({ where, select: { id: true } }))) return 'skipped';
            await client.photo.update({
              where,
              data: { Exif: { upsert: { create: gps, update: gps } } },
            });
            return 'updated';
          });
          break;
        } catch (error) {
          if (!(error instanceof ImageInputError) && !(error instanceof StorageAccessError))
            throw error;
          logger.warn(error, `GPS source could not be read for ${photoId}: ${filePath}`);
        }
      }
      counts[outcome]++;
    }
  }
  return counts;
}

async function main() {
  const [id] = z
    .tuple([z.coerce.number().int().positive().max(2147483647)])
    .parse(process.argv.slice(2));
  const storage = storageEnvSchema.parse(process.env);
  const url = z.url().startsWith('mysql://').parse(process.env.DATABASE_URL);
  const client = new PrismaClient({ adapter: new PrismaMariaDb(utcDatabaseUrl(url)) });
  sharp.cache(false);
  try {
    const counts = await withLibrary(id, () =>
      backfillGps(client, createLibrary(client), storage, {
        warn: (error, message) => console.warn(message, error),
        error: (error, message) => console.error(message, error),
      }),
    );
    console.log('GPS backfill', { libraryId: id, ...counts });
    if (counts.failed) process.exitCode = 1;
  } finally {
    await client.$disconnect();
  }
}

if (import.meta.main) await main();
