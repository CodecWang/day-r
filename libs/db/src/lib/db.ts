import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../../generated/prisma/client.js';

export const libraryTimeZone = new Intl.DateTimeFormat('en', {
  timeZone: process.env['LIBRARY_TIME_ZONE'] ?? 'Asia/Shanghai',
}).resolvedOptions().timeZone;

export function databaseConfig(connectionString: string) {
  const url = URL.parse(connectionString);
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol) || url.pathname.length < 2)
    throw new Error('DATABASE_URL must specify a PostgreSQL database');
  return { connectionString, options: '-c timezone=UTC' };
}

export function createPrismaClient(url: string) {
  return new PrismaClient({ adapter: new PrismaPg(databaseConfig(url)) });
}

export function db(): string {
  return 'db';
}
