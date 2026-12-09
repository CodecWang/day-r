#!/usr/bin/env node
// @nx-target-name: serve
import { createDaos, PrismaClient } from '@day-r/db';
import { createIngestionQueue, mediaPaths } from '@day-r/queue';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import Fastify from 'fastify';
import { z } from 'zod';
import { app } from './app/app.ts';
import { createDatabase } from './app/database.ts';

async function main() {
  const config = z
    .object({
      DATABASE_URL: z.url().startsWith('mysql://'),
      HOST: z.string().min(1).default('127.0.0.1'),
      PORT: z.coerce.number().int().min(1).max(65535).default(3001),
      REDIS_URL: z.url().default('redis://127.0.0.1:6379'),
      QUEUE_PREFIX: z.string().min(1).default('day-r'),
      MEDIA_ROOT: z.string().min(1),
    })
    .parse(process.env);

  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(config.DATABASE_URL),
  });
  const server = Fastify({ logger: true });
  const paths = mediaPaths(config.MEDIA_ROOT);
  const queue = createIngestionQueue(
    { redisUrl: config.REDIS_URL, prefix: config.QUEUE_PREFIX },
    (error) => server.log.error(error, 'Queue Redis error'),
  );
  server.addHook('onClose', async () => {
    try {
      await queue.close();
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
    await server.register(app, {
      database: createDatabase(prisma),
      ingestion: { queue, mediaRoot: paths.root, daos: createDaos(prisma) },
    });
    await server.listen({ host: config.HOST, port: config.PORT });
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
