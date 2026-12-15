#!/usr/bin/env node
// @nx-target-name: serve
import { mkdir } from 'node:fs/promises';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { z } from 'zod';

import { PrismaClient, utcDatabaseUrl } from '@day-r/db';
import {
  createFaceWorker,
  createIngestionWorker,
  ingestionJobSchema,
  getAppDataPaths,
  storageEnvSchema,
} from '@day-r/queue';

import { createFaceScanner } from './face-scanner.ts';
import { createProcessor } from './processor.ts';
import { createWorkerRepository } from './repository.ts';

async function main() {
  const config = z
    .object({
      DATABASE_URL: z.url().startsWith('mysql://'),
      REDIS_URL: z.url().default('redis://127.0.0.1:6379'),
    })
    .and(storageEnvSchema.transform((storage) => ({ storage })))
    .parse(process.env);

  const paths = getAppDataPaths(config.storage.appDataRoot);
  for (const directory of [paths.uploads, paths.thumbnails]) {
    await mkdir(directory, { recursive: true });
  }

  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(utcDatabaseUrl(config.DATABASE_URL)),
  });
  const repository = createWorkerRepository(prisma);
  const logger = {
    error: (error: unknown, message: string) => console.error(message, error),
    warn: (error: unknown, message: string) => console.warn(message, error),
  };
  const runner = createIngestionWorker(
    { redisUrl: config.REDIS_URL },
    createProcessor(repository, config.storage, logger),
    (error) => logger.error(error, 'Worker Redis error'),
  );
  const pending = new Set<Promise<void>>();
  let stopping = false;
  const faces = createFaceWorker(
    { redisUrl: config.REDIS_URL },
    createFaceScanner(prisma, config.storage, logger, () => stopping),
    (error) => logger.error(error, 'Face worker error'),
  );
  runner.worker.on('completed', (job) => {
    if (!stopping && job.data.type !== 'metadata-refresh')
      void faces.wake().catch((error) => logger.error(error, 'Face scan scheduling failed'));
  });
  runner.worker.on('failed', (job, error) => {
    logger.error(error, `Job ${job?.id} failed`);
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      const payload = ingestionJobSchema.safeParse(job.data);
      if (!payload.success) {
        logger.error(payload.error, 'Failed job has an invalid payload');
        return;
      }

      const update = repository
        .updateTask(payload.data.taskId, { status: 'failed' })
        .catch((statusError: unknown) =>
          logger.error(statusError, 'Could not persist final task failure'),
        );
      pending.add(update);
      void update.finally(() => pending.delete(update));
    }
  });

  async function close() {
    stopping = true;
    try {
      await Promise.all([runner.close(), faces.close()]);
      await Promise.all(pending);
    } finally {
      await prisma.$disconnect();
    }
  }

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      close().catch((error: unknown) => {
        logger.error(error, 'Worker shutdown failed');
        process.exitCode = 1;
      });
    });
  }

  try {
    await prisma.$connect();
    await runner.ready();
    await faces.ready();
    console.log('Photo ingestion worker ready');
  } catch (error) {
    await close();
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
