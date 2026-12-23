import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';

import { createPrismaClient } from '@day-r/db';
import { albumListDtoSchema } from '@day-r/dto';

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
      method: 'GET' | 'POST' | 'PATCH' | 'HEAD' | 'PUT' | 'DELETE',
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
      const sample = 'sample01';
      await db.album.create({
        data: {
          albumId: sample,
          title: 'Sample',
          createdDay: now,
          coverId: photoId,
          featured: true,
          Pins: { create: { userId: 1, pinnedAt: new Date('2026-01-01') } },
          AlbumPhoto: { create: { photoId } },
        },
      });
      const a = await enter();
      const b = await enter();
      const sampleCopy = async (cookie: string) => {
        const list = albumListDtoSchema.parse((await call(cookie, 'GET', '/albums')).json());
        expect(list).toMatchObject({
          total: 1,
          groups: [
            {
              albums: [
                {
                  title: 'Sample',
                  pinned: true,
                  coverId: photoId,
                  featured: true,
                  temporary: true,
                  photosCount: 1,
                },
              ],
            },
          ],
        });
        return list.groups[0].albums[0].albumId;
      };
      const copyA = await sampleCopy(a);
      const copyB = await sampleCopy(b);
      expect(new Set([sample, copyA, copyB]).size).toBe(3);
      const pinnedTitles = async (cookie: string) => {
        const response = await call(cookie, 'GET', '/albums?scope=pinned');
        const list = albumListDtoSchema.parse(response.json());
        return list.groups.flatMap((group) => group.albums.map((album) => album.title));
      };
      expect((await call(a, 'PUT', `/albums/${copyA}`, { pinned: false })).statusCode).toBe(200);
      expect(await pinnedTitles(a)).toEqual([]);
      expect(await pinnedTitles(b)).toEqual(['Sample']);
      expect((await call(a, 'GET', `/albums/${sample}`)).statusCode).toBe(404);
      expect((await call(a, 'PUT', `/albums/${copyA}`, { title: 'My sample' })).statusCode).toBe(
        200,
      );
      expect(
        (await call(a, 'DELETE', `/albums/${copyA}/photos`, { photoIds: [photoId] })).json(),
      ).toEqual({ count: 1 });
      expect(
        (await call(a, 'POST', `/albums/${copyA}/photos`, { photoIds: [photoId] })).json(),
      ).toEqual({ count: 1 });
      const create = async (cookie: string) => {
        const response = await call(cookie, 'POST', '/albums', { title: 'My trip' });
        expect(response.statusCode).toBe(201);
        expect(response.json()).toMatchObject({ temporary: true });
        return response.json<{ albumId: string }>().albumId;
      };
      const id = await create(a);
      const path = `/albums/${id}`;
      const patch = { addPhotoIds: [photoId], removePhotoIds: [] };
      expect((await call(a, 'PATCH', `${path}/photos`, patch)).json()).toEqual({
        added: 1,
        removed: 0,
      });
      expect((await call(a, 'GET', `${path}/photo-picker`)).json()).toMatchObject({
        memberPhotoIds: [photoId],
      });
      expect((await call(a, 'GET', '/albums')).json()).toMatchObject({ total: 2 });
      expect((await call(b, 'GET', '/albums?sort=pinned')).json()).toMatchObject({ total: 1 });
      expect((await call(b, 'GET', path)).statusCode).toBe(404);
      expect((await call(b, 'GET', `${path}/photos`)).statusCode).toBe(404);
      expect((await call(b, 'PATCH', `${path}/photos`, patch)).statusCode).toBe(404);
      expect((await call(a, 'PATCH', `/albums/${sample}/photos`, patch)).statusCode).toBe(404);
      expect((await call(a, 'PUT', `/albums/${sample}`, { title: 'Changed' })).statusCode).toBe(
        404,
      );
      expect((await call(a, 'PUT', `/albums/${sample}/cover`, { photoId })).statusCode).toBe(404);
      expect((await call(a, 'DELETE', '/albums', { albumIds: [id, sample] })).statusCode).toBe(404);
      const other = await create(b);
      expect(other).not.toBe(id);
      expect((await call(a, 'PUT', path, { title: 'New title' })).statusCode).toBe(200);
      expect((await call(b, 'GET', '/photos/search-suggestions?q=New')).json()).toMatchObject({
        albums: [],
      });
      expect((await call(b, 'PUT', path, { pinned: true })).statusCode).toBe(404);
      expect((await call(a, 'PUT', `/albums/${sample}`, { pinned: true })).statusCode).toBe(404);
      expect((await call(a, 'PUT', `/albums/${copyA}`, { pinned: true })).statusCode).toBe(200);
      expect((await call(a, 'DELETE', '/albums', { albumIds: [copyA] })).json()).toEqual({
        count: 1,
      });
      expect((await call(b, 'DELETE', '/albums', { albumIds: [other] })).json()).toEqual({
        count: 1,
      });
      expect(await sampleCopy(b)).toBe(copyB);
      expect((await call(a, 'GET', '/auth/session')).json()).toMatchObject({
        user: { demo: true },
      });
      const attributes = `/photos/${photoId}/attributes`;
      expect((await call(a, 'GET', '/libraries')).json()).toEqual({
        currentId: 1,
        libraries: [{ id: 1, name: 'Default', role: 'VIEWER' }],
      });
      const tag = await call(a, 'POST', '/tags', { name: 'GuestTrip' });
      expect(tag.statusCode).toBe(201);
      expect(tag.json()).toMatchObject({ temporary: true });
      const { tagId } = tag.json<{ tagId: string }>();
      const add = { tags: { operation: 'add', tagIds: [tagId] } };
      expect((await call(a, 'PATCH', attributes, add)).json()).toMatchObject({
        tags: [{ tagId, temporary: true }],
      });
      expect((await call(b, 'PATCH', attributes, add)).statusCode).toBe(404);
      expect((await call(b, 'GET', `/photos/${photoId}`)).json()).toMatchObject({ tags: [] });
      for (const filter of ['tagIds=' + tagId, 'scopeTagId=' + tagId, 'q=GuestTrip']) {
        expect((await call(a, 'GET', `/photos?${filter}`)).json()).toMatchObject({ total: 1 });
        expect((await call(b, 'GET', `/photos?${filter}`)).json()).toMatchObject({ total: 0 });
        expect((await call(b, 'GET', `/photos/timeline?${filter}`)).json()).toEqual([]);
      }
      expect((await call(b, 'GET', '/photos?untagged=true')).json()).toMatchObject({ total: 1 });
      expect((await call(b, 'GET', '/tags')).json()).toMatchObject({ total: 0 });
      expect((await call(b, 'DELETE', `/tags/${tagId}`)).statusCode).toBe(404);
      expect((await call(b, 'POST', '/tags', { name: 'GuestTrip' })).statusCode).toBe(201);
      await db.tag.create({
        data: {
          tagId: 'sample02',
          name: 'Shared',
          normalizedName: 'shared',
          PhotoTag: { create: { photoId } },
        },
      });
      expect((await call(a, 'PATCH', '/tags/sample02', { name: 'Changed' })).statusCode).toBe(404);
      expect((await call(a, 'DELETE', '/tags/sample02')).statusCode).toBe(404);
      expect((await call(a, 'PATCH', `/tags/${tagId}`, { name: 'MyTag' })).statusCode).toBe(200);
      expect(
        (await call(a, 'PATCH', attributes, { tags: { operation: 'clear' } })).json(),
      ).toMatchObject({ tags: [{ tagId: 'sample02' }] });
      expect((await call(a, 'PATCH', attributes, add)).statusCode).toBe(200);
      expect(
        (await call(a, 'PATCH', attributes, { favorite: true, rating: 5 })).json(),
      ).toMatchObject({ favorite: true, rating: 5 });
      expect((await call(a, 'GET', '/photos?favorite=true')).json()).toMatchObject({ total: 1 });
      expect((await call(b, 'GET', '/photos?favorite=true')).json()).toMatchObject({ total: 0 });
      expect((await call(b, 'GET', `/photos/${photoId}`)).json()).toMatchObject({
        rating: null,
        favorite: false,
        files: [{ name: 'demo.jpg', directory: null, sourceLabel: null, fullPath: null }],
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
      expect(await db.album.count({ where: { albumId: id } })).toBe(0);
      expect(await db.albumPhoto.count({ where: { albumId: id } })).toBe(0);
      expect(await db.album.count({ where: { albumId: sample, title: 'Sample' } })).toBe(1);
      expect(await db.photo.count({ where: { photoId } })).toBe(1);
      expect(await db.tag.count({ where: { tagId } })).toBe(0);
      expect(await db.photoTag.count({ where: { photoId } })).toBe(1);
      expect((await call(a, 'GET', '/photos')).statusCode).toBe(401);
      expect((await call(b, 'GET', '/photos')).statusCode).toBe(200);
      expect(await db.photoFavorite.count({ where: { photoId } })).toBe(0);
      expect(await db.photoRating.count({ where: { photoId } })).toBe(0);
      await call(b, 'POST', '/auth/logout');
      await db.album.create({
        data: {
          albumId: 'sample03',
          title: 'Latest pin',
          createdDay: new Date('2020-01-01'),
          Pins: { create: { userId: 1, pinnedAt: new Date('2026-02-01') } },
        },
      });
      const fresh = await enter();
      expect(await pinnedTitles(fresh)).toEqual(['Latest pin', 'Sample']);
      await call(fresh, 'POST', '/auth/logout');
      expect(await db.albumPin.count()).toBe(2);
      expect(await db.album.count({ where: { demoOwnerId: { not: null } } })).toBe(0);
      expect(await db.albumPhoto.count({ where: { albumId: sample, photoId } })).toBe(1);
    } finally {
      await server.close();
      await db.$disconnect();
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true });
    }
  },
  20000,
);
