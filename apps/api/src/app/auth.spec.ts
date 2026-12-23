import { randomUUID } from 'node:crypto';

import Fastify from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';

import { createPrismaClient } from '@day-r/db';

import { installAuth } from './auth.ts';

afterEach(() => vi.unstubAllEnvs());

it.each([
  ['development', 'dev-https/192.168.1.20', 204],
  ['development', undefined, 403],
  ['production', 'dev-https/192.168.1.20', 403],
] as const)('limits localhost access in %s with TLS prefix %s', async (mode, prefix, expected) => {
  const lan = 'https://192.168.1.20:4124';
  vi.stubEnv('NODE_ENV', mode);
  vi.stubEnv('BETTER_AUTH_URL', lan);
  vi.stubEnv('BETTER_AUTH_SECRET', randomUUID());
  vi.stubEnv('DAYR_DEV_TLS_PREFIX', prefix);
  const db = createPrismaClient('postgresql://localhost/dayr_test');
  const server = Fastify();
  try {
    await installAuth(server, db, { appDataRoot: '.', storageDirs: [] });
    server.post('/check', (_, reply) => reply.code(204).send());
    const post = async (origin: string) =>
      (
        await server.inject({
          method: 'POST',
          url: '/check',
          headers: { origin, 'x-dayr-request': '1' },
        })
      ).statusCode;
    expect(await post(lan)).toBe(204);
    expect(await post('https://localhost:4124')).toBe(expected);
    expect(await post('https://localhost:4125')).toBe(403);
    expect(await post('http://localhost:4124')).toBe(403);
  } finally {
    await server.close();
    await db.$disconnect();
  }
});
