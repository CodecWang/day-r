import { createNodeRedisClient, Queue, Worker } from 'bullmq';
import { createClient } from 'redis';
import { z } from 'zod';

import {
  ingestionJobSchema,
  type IngestionJob,
  type IngestionQueue,
  type IngestionResult,
  type JobContext,
  type QueueConfig,
} from './contracts.js';

const queueName = 'photo-ingestion';
const queuePrefix = 'day-r';

// The database owns progress. Redis only wakes the scanner, never stores face data.
export function createFaceWorker(
  config: QueueConfig,
  scan: () => Promise<void>,
  onError: (error: Error) => void,
) {
  const redis = connection(config, true, onError);
  const options = { connection: redis.client, prefix: queuePrefix };
  const queue = new Queue('photo-faces', options);
  const worker = new Worker('photo-faces', scan, { ...options, concurrency: 1 });
  queue.on('error', onError);
  worker.on('error', onError);
  worker.on('failed', (_, error) => onError(error));
  const cleanup = { removeOnComplete: true, removeOnFail: 10 };
  return {
    async ready() {
      await queue.setGlobalConcurrency(1);
      await queue.upsertJobScheduler('reconcile', { every: 5000 }, { opts: cleanup });
      await worker.waitUntilReady();
    },
    async wake() {
      await queue.add('scan', {}, { ...cleanup, jobId: 'ingested' });
    },
    async close() {
      try {
        await worker.close();
        await queue.close();
      } finally {
        await redis.close();
      }
    },
  };
}

function connection(config: QueueConfig, worker: boolean, onError: (error: Error) => void) {
  const url = z
    .url()
    .refine((value) => ['redis:', 'rediss:'].includes(new URL(value).protocol))
    .parse(config.redisUrl);
  const raw = createClient({
    url,
    disableOfflineQueue: !worker,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: worker ? (retries) => Math.min(250 * (retries + 1), 5000) : false,
    },
  });
  const client = createNodeRedisClient(raw);
  client.on('error', onError);
  return {
    client,
    async close() {
      if (raw.isOpen) await raw.close();
    },
  };
}

export function createIngestionQueue(
  config: QueueConfig,
  onError: (error: Error) => void,
): IngestionQueue {
  const redis = connection(config, false, onError);
  const queue = new Queue<IngestionJob, IngestionResult, IngestionJob['type']>(queueName, {
    connection: redis.client,
    prefix: queuePrefix,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { age: 86400, count: 1000 },
      removeOnFail: { age: 604800, count: 1000 },
    },
  });
  queue.on('error', onError);
  return {
    async add(data) {
      const payload = ingestionJobSchema.parse(data);
      await queue.add(payload.type, payload, { jobId: payload.taskId });
      return { jobId: payload.taskId };
    },
    async ready() {
      await queue.waitUntilReady();
    },
    async close() {
      try {
        await queue.close();
      } finally {
        await redis.close();
      }
    },
  };
}

export function createIngestionWorker(
  config: QueueConfig,
  processor: (data: IngestionJob, context: JobContext) => Promise<IngestionResult>,
  onError: (error: Error) => void,
) {
  const redis = connection(config, true, onError);
  const worker = new Worker<IngestionJob, IngestionResult, IngestionJob['type']>(
    queueName,
    (job) =>
      processor(ingestionJobSchema.parse(job.data), {
        attempt: job.attemptsMade + 1,
        maxAttempts: job.opts.attempts ?? 1,
        progress: (value) => job.updateProgress(value),
      }),
    { connection: redis.client, prefix: queuePrefix, concurrency: 1 },
  );
  worker.on('error', onError);
  return {
    worker,
    async ready() {
      await worker.waitUntilReady();
    },
    async close() {
      try {
        await worker.close();
      } finally {
        await redis.close();
      }
    },
  };
}
