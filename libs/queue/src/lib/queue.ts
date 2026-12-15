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
const lanes = [queueName, 'photo-uploads', 'photo-maintenance'] as const;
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
  const queues = lanes.map(
    (name) =>
      new Queue<IngestionJob, IngestionResult, IngestionJob['type']>(name, {
        connection: redis.client,
        prefix: queuePrefix,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: { age: 86400, count: 1000 },
          removeOnFail: { age: 604800, count: 1000 },
        },
      }),
  );
  for (const queue of queues) queue.on('error', onError);
  return {
    async add(data) {
      const payload = ingestionJobSchema.parse(data);
      const queue = queues[payload.type === 'scan' ? 0 : payload.type === 'upload' ? 1 : 2];
      await queue.add(payload.type, payload, { jobId: payload.taskId });
      return { jobId: payload.taskId };
    },
    async ready() {
      await Promise.all(queues.map((queue) => queue.waitUntilReady()));
      await queues[0].setGlobalConcurrency(1);
      await queues[2].setGlobalConcurrency(1);
    },
    async close() {
      try {
        await Promise.all(queues.map((queue) => queue.close()));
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
  const workers = lanes.map(
    (name) =>
      new Worker<IngestionJob, IngestionResult, IngestionJob['type']>(
        name,
        (job) =>
          processor(ingestionJobSchema.parse(job.data), {
            attempt: job.attemptsMade + 1,
            maxAttempts: job.opts.attempts ?? 1,
            progress: (value) => job.updateProgress(value),
          }),
        { connection: redis.client, prefix: queuePrefix, concurrency: 1 },
      ),
  );
  for (const worker of workers) worker.on('error', onError);
  return {
    workers,
    async ready() {
      await Promise.all(workers.map((worker) => worker.waitUntilReady()));
    },
    async close() {
      try {
        await Promise.all(workers.map((worker) => worker.close()));
      } finally {
        await redis.close();
      }
    },
  };
}
