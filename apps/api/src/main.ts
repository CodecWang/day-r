#!/usr/bin/env node
// @nx-target-name: serve
import { PrismaClient } from '@day-r/db';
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
    })
    .parse(process.env);
  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb(config.DATABASE_URL),
  });
  const server = Fastify({ logger: true });
  server.addHook('onClose', () => prisma.$disconnect());

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      server.close().catch((error: unknown) => {
        server.log.error(error, 'Shutdown failed');
        process.exitCode = 1;
      });
    });
  }

  try {
    await server.register(app, { database: createDatabase(prisma) });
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
