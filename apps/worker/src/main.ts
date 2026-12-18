#!/usr/bin/env node
// @nx-target-name: serve
import { mkdir } from 'node:fs/promises';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { z } from 'zod';

import { createLibrary, PrismaClient, utcDatabaseUrl, withLibrary } from '@day-r/db';
import {
  createFaceWorker,
  createIngestionQueue,
  createTaskPublisher,
  createIngestionWorker,
  ingestionJobSchema,
  getAppDataPaths,
  storageEnvSchema,
} from '@day-r/queue';

import { startAutomation } from './automation.ts';
import { startDeletions } from './deletion.ts';
import { createFaceScanner } from './face-scanner.ts';
import { checkMediaTools } from './media.ts';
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
  const redisError = (error: Error) => logger.error(error, 'Worker Redis error');
  await checkMediaTools(logger);
  const events = createTaskPublisher(config.REDIS_URL, redisError);
  const queue = createIngestionQueue({ redisUrl: config.REDIS_URL }, redisError);
  let automation: ReturnType<typeof startAutomation> | undefined;
  let deletions: ReturnType<typeof startDeletions> | undefined;
  const updateTask = repository.updateTask;
  repository.updateTask = async (id, update) => {
    await updateTask(id, update);
    await events.publish();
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
    createFaceScanner(prisma, config.storage, logger, () => stopping, events.publish),
    () =>
      prisma.faceIndex.findMany({
        where: { error: null, OR: [{ enabled: true }, { uninstall: true }] },
        select: { id: true },
      }),
    (error) => logger.error(error, 'Face worker error'),
  );
  for (const worker of runner.workers) {
    worker.on('completed', (job) => {
      if (!stopping && ['scan', 'upload'].includes(job.data.type))
        void faces
          .wake(job.data.libraryId)
          .catch((error) => logger.error(error, 'Face scan scheduling failed'));
    });
    worker.on('failed', (job, error) => {
      logger.error(error, `Job ${job?.id} failed`);
      if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
        const payload = ingestionJobSchema.safeParse(job.data);
        if (!payload.success) {
          logger.error(payload.error, 'Failed job has an invalid payload');
          return;
        }

        const { libraryId, taskId, type } = payload.data;
        const update = withLibrary(libraryId, async () => {
          if (await repository.findTask(taskId, type))
            await repository.updateTask(taskId, { status: 'failed' });
        }).catch((statusError: unknown) =>
          logger.error(statusError, 'Could not persist final task failure'),
        );
        pending.add(update);
        void update.finally(() => pending.delete(update));
      }
    });
  }

  async function close() {
    stopping = true;
    try {
      await Promise.all([automation?.close(), deletions?.close()]);
      await Promise.all([runner.close(), faces.close(), queue.close()]);
      await Promise.all(pending);
    } finally {
      await Promise.all([events.close(), prisma.$disconnect()]);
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
    if (stopping) return;
    deletions = startDeletions(prisma, createLibrary(prisma), config.storage, (error) =>
      logger.error(error, 'File deletion worker failed'),
    );
    await Promise.all([events.ready(), queue.ready()]);
    await runner.ready();
    await faces.ready();
    if (stopping) return;
    automation = startAutomation(prisma, config.storage, queue, (error) =>
      logger.error(error, 'Background scheduler failed'),
    );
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
