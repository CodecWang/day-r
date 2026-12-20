#!/usr/bin/env node
// @nx-target-name: serve
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import Fastify from 'fastify';
import { z } from 'zod';

import { createDaos, PrismaClient, utcDatabaseUrl } from '@day-r/db';
import {
  createIngestionQueue,
  createSemanticClient,
  createTaskPublisher,
  createTaskSubscriber,
  storageEnvSchema,
} from '@day-r/queue';

import { app } from './app/app.ts';
import { installAuth } from './app/auth.ts';
import { createDatabase } from './app/database.ts';

async function main() {
  const config = z
    .object({
      DATABASE_URL: z.url().startsWith('mysql://'),
      HOST: z.string().min(1).default('127.0.0.1'),
      API_PORT: z.coerce.number().int().min(1).max(65535).default(1225),
      REDIS_URL: z.url().default('redis://127.0.0.1:6379'),
    })
    .and(storageEnvSchema.transform((storage) => ({ storage })))
    .parse(process.env);

  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(utcDatabaseUrl(config.DATABASE_URL)),
  });
  const server = Fastify({ logger: true });
  const queue = createIngestionQueue({ redisUrl: config.REDIS_URL }, (error) =>
    server.log.error(error, 'Queue Redis error'),
  );
  const onEventError = (error: Error) => server.log.warn(error, 'Task notifications unavailable');
  const publisher = createTaskPublisher(config.REDIS_URL, onEventError);
  const semantic = createSemanticClient(config.REDIS_URL, (error) =>
    server.log.error(error, 'Semantic Redis error'),
  );
  const subscriber = createTaskSubscriber(config.REDIS_URL, onEventError);
  server.addHook('onClose', async () => {
    semantic.close();
    try {
      await Promise.all([queue.close(), publisher.close(), subscriber.close()]);
    } finally {
      await prisma.$disconnect();
    }
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      server.close().catch((error: unknown) => {
        server.log.error(error, 'Shutdown failed');
        process.exitCode = 1;
      });
    });
  }

  try {
    await queue.ready();
    await semantic.ready();
    void publisher.ready().catch(onEventError);
    void subscriber.ready().catch(onEventError);
    const membership = await installAuth(server, prisma, config.storage.appDataRoot);
    await server.register(app, {
      database: createDatabase(prisma, membership, config.storage, semantic.encode),
      storage: config.storage,
      ingestion: {
        queue,
        daos: createDaos(prisma),
        publish: publisher.publish,
        listen: subscriber.listen,
      },
    });
    await server.listen({ host: config.HOST, port: config.API_PORT });
    if (process.env.NX_READY_SIGNAL_SOCKET) {
      const { emitReadySignal } = await import('@nx/js/ready-signal');
      emitReadySignal(server.server);
    }
  } catch (error) {
    await server.close();
    throw error;
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
