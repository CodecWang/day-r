import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';

import { createPrismaClient } from '@day-r/db';

import { app } from './app.ts';
import { installAuth } from './auth.ts';
import { createDatabase } from './database.ts';

const url = process.env['DEMO_TEST_DATABASE_URL'];

it.skipIf(!url)(
  'isolates demo visitors and removes their personal data on logout',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('_demo_test'))
      throw new Error('Use a disposable database ending in _demo_test');
    const db = createPrismaClient(url);
    const root = await realpath(await mkdtemp(join(tmpdir(), 'dayr-demo-')));
    const disk = join(root, 'photos');
    const storage = { appDataRoot: join(root, 'data'), storageDirs: [disk] };
    const server = Fastify();
    vi.stubEnv('DATABASE_URL', url);
    vi.stubEnv('DAYR_DEMO_MODE', 'true');
    const call = (
      cookie: string,
      method: 'GET' | 'POST' | 'PATCH' | 'HEAD',
      path: string,
      payload?: object,
    ) =>
      server.inject({
        method,
        url: `/api/v1${path}`,
        headers: { cookie, 'x-dayr-request': '1' },
        payload,
      });
    try {
      await mkdir(disk);
      const membership = await installAuth(server, db, storage);
      await server.register(app, {
        storage,
        client: db,
        database: createDatabase(db, membership, storage, async () => new Float32Array()),
      });
      const source = await db.contentSource.create({ data: { path: disk } });
      const now = new Date();
      const photoId = 'demo0001';
      await db.photo.create({
        data: {
          photoId,
          hash: 'd'.repeat(32),
          ratio: 1,
          blurHash: '',
          timelineAt: now,
          timelineLocal: now,
          modifiedTime: now,
          PhotoFile: {
            create: {
              sourceId: source.id,
              filePath: join(disk, 'demo.jpg'),
              relativePath: 'demo.jpg',
              fileName: 'demo.jpg',
            },
          },
        },
      });
      expect((await call('', 'GET', '/auth/session')).json()).toMatchObject({
        demo: true,
        user: null,
        setupRequired: false,
      });
      const enter = async () => {
        const result = await call('', 'POST', '/auth/demo');
        expect(result.statusCode).toBe(200);
        expect(Date.parse(result.json().expiresAt) - Date.now()).toBeLessThanOrEqual(3600_000);
        expect(result.json()).toMatchObject({
          user: { demo: true, role: 'VIEWER', libraryId: 1, systemAdmin: false },
        });
        return result.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
      };
      const a = await enter();
      const b = await enter();
      expect((await call(a, 'GET', '/auth/session')).json()).toMatchObject({
        user: { demo: true },
      });
      const attributes = `/photos/${photoId}/attributes`;
      expect(
        (await call(a, 'PATCH', attributes, { favorite: true, rating: 5 })).json(),
      ).toMatchObject({ favorite: true, rating: 5 });
      expect((await call(a, 'GET', '/photos?favorite=true')).json()).toMatchObject({ total: 1 });
      expect((await call(b, 'GET', '/photos?favorite=true')).json()).toMatchObject({ total: 0 });
      expect((await call(b, 'GET', `/photos/${photoId}`)).json()).toMatchObject({
        rating: null,
        favorite: false,
      });
      for (const path of [
        '/auth/login',
        '/auth/setup',
        '/auth/join',
        '/libraries',
        '/photos/upload',
        '/downloads',
      ])
        expect((await call(a, 'POST', path)).statusCode).toBe(403);
      for (const path of [
        `/photos/${photoId}/download`,
        '/downloads/abcd/file',
        '/libraries/members',
      ]) {
        expect((await call(a, 'GET', path)).statusCode).toBe(403);
        expect((await call(a, 'HEAD', path)).statusCode).toBe(403);
      }
      for (let i = 0; i < 30; i++)
        expect((await call(a, 'GET', '/photos?mode=hybrid&q=dogs')).statusCode).toBe(200);
      expect((await call(b, 'GET', '/photos?mode=hybrid&q=dogs')).statusCode).toBe(429);
      expect((await call(a, 'POST', '/auth/logout')).statusCode).toBe(204);
      expect((await call(a, 'GET', '/photos')).statusCode).toBe(401);
      expect((await call(b, 'GET', '/photos')).statusCode).toBe(200);
      expect(await db.photoFavorite.count({ where: { photoId } })).toBe(0);
      expect(await db.photoRating.count({ where: { photoId } })).toBe(0);
      await call(b, 'POST', '/auth/logout');
    } finally {
      await server.close();
      await db.$disconnect();
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true });
    }
  },
  20000,
);
