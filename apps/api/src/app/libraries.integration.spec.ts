import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';

import { createPrismaClient } from '@day-r/db';

import { app } from './app.ts';
import { installAuth } from './auth.ts';
import { createDatabase } from './database.ts';

const url = process.env['MEMBERS_TEST_DATABASE_URL'];

it.skipIf(!url)(
  'isolates memberships, private sources and session choices, including after revocation',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('_members_test'))
      throw new Error('Use a fresh disposable database ending in _members_test');
    const db = createPrismaClient(url);
    vi.stubEnv('DATABASE_URL', url);
    const server = Fastify();
    const root = await realpath(await mkdtemp(join(tmpdir(), 'dayr-members-')));
    const disk = join(root, 'photos');
    const other = join(root, 'other');
    const storage = { appDataRoot: join(root, '.day-r'), storageDirs: [disk, other] };
    const call = (
      cookie: string,
      method: 'POST' | 'GET' | 'PATCH' | 'DELETE' | 'PUT',
      path: string,
      payload?: object,
    ) =>
      server.inject({
        method,
        url: `/api/v1${path}`,
        headers: { cookie, 'x-dayr-request': '1' },
        payload,
      });
    const code = randomBytes(16).toString('hex');
    const credentials = { username: 'guest', password: randomUUID() };
    try {
      await mkdir(disk);
      await mkdir(other);
      expect(await db.user.count()).toBe(1);
      expect(await db.authUser.count()).toBe(0);
      const membership = await installAuth(server, db, storage);
      await server.register(app, {
        client: db,
        storage,
        database: createDatabase(db, membership, storage, async () => new Float32Array()),
      });
      await db.adminSetup.create({
        data: {
          userId: 1,
          digest: createHash('sha256').update(code).digest('hex'),
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const setup = await call('', 'POST', '/auth/setup', {
        code,
        username: 'parent',
        password: randomUUID(),
      });
      expect(setup.statusCode).toBe(200);
      const owner = setup.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
      const invite = async () => {
        const result = await call(owner, 'POST', '/libraries/invitations', { role: 'VIEWER' });
        expect(result.statusCode).toBe(200);
        return result.json<{ token: string }>().token;
      };
      const token = await invite();
      const joined = await call('', 'POST', '/auth/join', { token, registration: credentials });
      expect(joined.statusCode).toBe(200);
      const guest = joined.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
      const { userId } = joined.json<{ user: { userId: number } }>().user;
      expect((await call(guest, 'POST', '/auth/join', { token })).statusCode).toBe(404);
      expect((await call(guest, 'GET', '/libraries/members')).statusCode).toBe(403);
      expect(
        (await call(guest, 'POST', '/libraries/invitations', { role: 'EDITOR' })).statusCode,
      ).toBe(403);
      const revoked = await invite();
      const pending = (await call(owner, 'GET', '/libraries/members')).json<{
        invitations: { id: string }[];
      }>();
      expect(
        (await call(owner, 'DELETE', `/libraries/invitations/${pending.invitations[0].id}`))
          .statusCode,
      ).toBe(200);
      expect((await call('', 'POST', '/auth/invitation', { token: revoked })).statusCode).toBe(404);
      const expired = await invite();
      await db.libraryInvitation.updateMany({ data: { expiresAt: new Date(0) } });
      expect((await call(guest, 'POST', '/auth/join', { token: expired })).statusCode).toBe(404);
      expect(
        (await call(owner, 'PATCH', '/libraries/members/1', { role: 'EDITOR' })).statusCode,
      ).toBe(404);
      const path = `/libraries/members/${userId}`;
      expect((await call(owner, 'PATCH', path, { role: 'EDITOR' })).statusCode).toBe(200);
      expect((await call(guest, 'GET', '/auth/session')).json()).toMatchObject({
        user: { role: 'EDITOR' },
      });
      const second = await call('', 'POST', '/auth/login', credentials);
      const otherDevice = second.cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
      expect((await call(owner, 'POST', '/libraries/transfer', { userId })).statusCode).toBe(403);
      expect(
        (await call(owner, 'DELETE', '/libraries/current', { name: 'Default' })).statusCode,
      ).toBe(403);
      expect((await call(guest, 'GET', '/storage/locations')).statusCode).toBe(403);
      expect(
        (await call(guest, 'POST', '/libraries', { name: 'Invalid', paths: [disk] })).statusCode,
      ).toBe(403);
      expect(
        (await call(guest, 'POST', '/libraries', { name: 'Invalid', root: disk })).statusCode,
      ).toBe(403);
      expect(
        (await call(guest, 'POST', '/libraries', { name: 'Needs default' })).json(),
      ).toMatchObject({ error: { code: 'DEFAULT_ROOT_REQUIRED' } });
      expect((await call(owner, 'PUT', '/storage/locations', { path: disk })).statusCode).toBe(200);
      const created = await call(guest, 'POST', '/libraries', { name: 'Private' });
      expect(created.statusCode).toBe(200);
      const { libraryId } = created.json<{ libraryId: number }>();
      expect(libraryId).toBeGreaterThan(1);
      expect((await call(guest, 'GET', '/libraries')).json()).toMatchObject({
        currentId: libraryId,
        libraries: [
          { id: 1, memberInitials: ['PA', 'GU'] },
          { id: libraryId, memberInitials: ['GU'] },
        ],
      });
      expect((await call(otherDevice, 'GET', '/libraries')).json()).toMatchObject({ currentId: 1 });
      expect((await call(owner, 'POST', '/libraries/switch', { libraryId })).statusCode).toBe(403);
      expect((await call(guest, 'GET', '/content-sources')).json()).toMatchObject({
        sources: [{ enabled: true }],
      });
      expect((await call(owner, 'GET', '/content-sources')).json()).toMatchObject({ sources: [] });
      const directory = (await db.library.findUniqueOrThrow({ where: { id: libraryId } }))
        .managedPath;
      if (!directory) throw new Error('Managed path not assigned');
      expect(directory.startsWith(join(disk, '.dayr-private', 'Private-'))).toBe(true);
      await writeFile(join(directory, 'kept.jpg'), 'original');
      expect(
        (await call(guest, 'PATCH', '/libraries/current', { name: 'Renamed' })).statusCode,
      ).toBe(200);
      expect((await db.library.findUniqueOrThrow({ where: { id: libraryId } })).managedPath).toBe(
        directory,
      );
      expect((await call(owner, 'PUT', '/storage/locations', { path: other })).statusCode).toBe(
        200,
      );
      const source = await db.contentSource.create({ data: { path: join(disk, 'family') } });
      const subfolder = join(source.path, 'trips');
      await mkdir(subfolder, { recursive: true });
      const foreign = await db.contentSource.create({
        data: { libraryId, path: other, enabled: false },
      });
      const nested = join(other, 'a');
      await mkdir(nested);
      const checkSource = (path: string) =>
        call(owner, 'GET', `/storage/directories?path=${encodeURIComponent(path)}`);
      expect((await checkSource(nested)).json()).toMatchObject({
        sourceInUse: true,
        sourceConflict: 'inside',
      });
      expect((await checkSource(disk)).json()).toMatchObject({ sourceInUse: false });
      const blocked = await call(owner, 'PUT', '/content-sources', {
        sourceVersions: [{ id: source.id, revision: source.revision }],
        sources: [
          {
            id: source.id,
            revision: source.revision,
            path: source.path,
            enabled: true,
            exclusions: [],
          },
          { path: nested, enabled: true, exclusions: [] },
        ],
      });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json()).toMatchObject({ error: { code: 'SOURCE_IN_USE' } });
      await db.contentSource.delete({ where: { id: foreign.id } });
      for (const [folder, conflictType] of [
        [disk, 'contains'],
        [source.path, 'exact'],
        [subfolder, 'inside'],
      ]) {
        const browse = await call(
          owner,
          'GET',
          `/storage/directories?path=${encodeURIComponent(folder)}&newLibrary=1`,
        );
        expect(browse.json()).toMatchObject({ sourceInUse: true, sourceConflict: conflictType });
        const conflict = await call(owner, 'POST', '/libraries', {
          name: 'Conflict',
          paths: [folder],
        });
        expect(conflict.statusCode).toBe(409);
        expect(conflict.json()).toMatchObject({ error: { code: 'SOURCE_IN_USE' } });
      }
      const now = new Date();
      const photoId = 'photo001';
      await db.photo.create({
        data: {
          photoId,
          hash: 'a'.repeat(32),
          ratio: 1,
          blurHash: '',
          timelineAt: now,
          timelineLocal: now,
          modifiedTime: now,
          PhotoFile: {
            create: {
              filePath: join(source.path, 'test.jpg'),
              fileName: 'test.jpg',
              relativePath: 'test.jpg',
              sourceId: source.id,
            },
          },
          Thumbnail: {
            create: {
              filePath: 'preview.avif',
              format: 'avif',
              size: 5,
              type: 'md',
              width: 10,
              height: 10,
            },
          },
        },
      });
      await mkdir(join(storage.appDataRoot, 'thumbnails'), { recursive: true });
      await writeFile(join(storage.appDataRoot, 'thumbnails', 'preview.avif'), 'photo');
      await db.album.create({
        data: {
          albumId: 'album001',
          title: 'Family',
          createdDay: now,
          AlbumPhoto: { create: { photoId } },
        },
      });
      const favorites = '/photos?favorite=true';
      const attributes = `/photos/${photoId}/attributes`;
      expect((await call(guest, 'PATCH', attributes, { favorite: true })).statusCode).toBe(404);
      expect(
        (await call(otherDevice, 'PATCH', attributes, { favorite: true })).json(),
      ).toMatchObject({ favorite: true });
      expect((await call(otherDevice, 'GET', favorites)).json()).toMatchObject({ total: 1 });
      expect((await call(owner, 'GET', favorites)).json()).toMatchObject({ total: 0 });
      const notFavorites = '/photos?favorite=false';
      expect((await call(otherDevice, 'GET', notFavorites)).json()).toMatchObject({ total: 0 });
      expect((await call(owner, 'GET', notFavorites)).json()).toMatchObject({ total: 1 });
      const overview = '/photos/library-stats';
      expect((await call(otherDevice, 'GET', overview)).json()).toMatchObject({
        photos: 1,
        albums: 1,
        inAlbums: 1,
        favorites: 1,
      });
      expect((await call(owner, 'GET', overview)).json()).toMatchObject({ favorites: 0 });
      expect((await call(guest, 'GET', overview)).json()).toMatchObject({
        photos: 0,
        albums: 0,
        favorites: 0,
      });
      const shares = '/albums/album001/shares';
      expect((await call(otherDevice, 'POST', shares, { days: 7 })).statusCode).toBe(403);
      expect((await call(owner, 'DELETE', path)).statusCode).toBe(200);
      expect((await call(otherDevice, 'GET', '/photos')).statusCode).toBe(403);
      expect((await call(guest, 'POST', '/libraries/switch', { libraryId: 1 })).statusCode).toBe(
        403,
      );
      const grant = (await call(owner, 'POST', shares, { username: credentials.username })).json<{
        id: string;
      }>();
      const link = (await call(owner, 'POST', shares, { days: 7 })).json<{
        id: string;
        token: string;
      }>();
      const gallery = { title: 'Family', photos: [photoId] };
      expect((await call(guest, 'GET', `/shared/${grant.id}`)).json()).toEqual(gallery);
      expect((await call('', 'GET', `/shared/${grant.id}`)).statusCode).toBe(401);
      expect((await call('', 'POST', '/public/shared', { token: link.token })).json()).toEqual(
        gallery,
      );
      const preview = `/public/shared/${photoId}/preview`;
      expect((await call('', 'POST', preview, { token: link.token })).body).toBe('photo');
      for (const { id } of [grant, link])
        expect((await call(owner, 'DELETE', `${shares}/${id}`)).statusCode).toBe(204);
      expect((await call('', 'POST', preview, { token: link.token })).statusCode).toBe(404);
      expect((await call(guest, 'GET', `/shared/${grant.id}`)).statusCode).toBe(404);
      const next = await invite();
      const results = await Promise.all(
        [guest, otherDevice].map((cookie) => call(cookie, 'POST', '/auth/join', { token: next })),
      );
      expect(results.map((result) => result.statusCode).sort()).toEqual([200, 404]);
      expect((await call(guest, 'POST', '/libraries/switch', { libraryId })).statusCode).toBe(200);
      const manageInvite = (
        await call(guest, 'POST', '/libraries/invitations', { role: 'EDITOR' })
      ).json<{ token: string }>();
      expect(
        (await call(owner, 'POST', '/auth/join', { token: manageInvite.token })).statusCode,
      ).toBe(200);
      expect((await call(guest, 'POST', '/libraries/transfer', { userId: 1 })).statusCode).toBe(
        200,
      );
      expect(
        (await call(guest, 'DELETE', '/libraries/current', { name: 'Renamed' })).statusCode,
      ).toBe(403);
      expect((await call(guest, 'POST', '/libraries/leave', {})).statusCode).toBe(200);
      expect((await call(guest, 'GET', '/photos')).statusCode).toBe(403);
      expect((await call(owner, 'GET', '/libraries/deletion-preview')).json()).toMatchObject({
        name: 'Renamed',
        managed: true,
        busy: false,
        members: 1,
      });
      expect(
        (await call(owner, 'DELETE', '/libraries/current', { name: 'Wrong' })).statusCode,
      ).toBe(409);
      const task = await db.queueTask.create({
        data: { libraryId, taskId: 'active01', type: 'scan', status: 'running' },
      });
      expect(
        (await call(owner, 'DELETE', '/libraries/current', { name: 'Renamed' })).statusCode,
      ).toBe(409);
      await db.queueTask.delete({ where: { id: task.id } });
      const trash = join(disk, '.dayr-trash');
      await writeFile(trash, 'blocked');
      expect(
        (await call(owner, 'DELETE', '/libraries/current', { name: 'Renamed' })).statusCode,
      ).toBeGreaterThanOrEqual(400);
      expect(await readFile(join(directory, 'kept.jpg'), 'utf8')).toBe('original');
      expect(await db.library.count({ where: { id: libraryId } })).toBe(1);
      await rm(trash);
      expect(
        (await call(owner, 'DELETE', '/libraries/current', { name: 'Renamed' })).statusCode,
      ).toBe(200);
      expect((await call(owner, 'GET', '/auth/session')).json()).toMatchObject({
        user: { libraryId: 1 },
      });
      expect((await call(owner, 'GET', '/storage/locations')).json()).not.toHaveProperty(
        'retained',
      );
      expect(
        (await call(owner, 'POST', '/storage/locations/restore', { id: libraryId })).statusCode,
      ).toBe(404);
      expect(await db.retainedLibrary.count({ where: { id: libraryId } })).toBe(0);
      await expect(readFile(join(directory, 'kept.jpg'))).rejects.toMatchObject({ code: 'ENOENT' });
      expect(
        (await readdir(join(disk, '.dayr-trash'), { recursive: true })).some((file) =>
          file.endsWith('kept.jpg'),
        ),
      ).toBe(true);
      const paths = [join(other, 'one', '2026'), join(other, 'two', '2026')];
      for (const path of paths) await mkdir(path, { recursive: true });
      await writeFile(join(paths[0], 'outside.jpg'), 'external');
      expect(
        (await call(owner, 'POST', '/libraries', { name: 'External', paths })).statusCode,
      ).toBe(200);
      expect((await call(owner, 'GET', '/content-sources')).json().sources).toHaveLength(2);
      expect((await call(owner, 'GET', '/libraries')).json().libraries).toMatchObject([
        { sources: [{ label: 'family' }] },
        { sources: [{ label: 'one › 2026' }, { label: 'two › 2026' }] },
      ]);
      expect(
        (
          await call(owner, 'DELETE', '/libraries/current', {
            name: 'External',
            deleteManaged: true,
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (await call(owner, 'DELETE', '/libraries/current', { name: 'External' })).statusCode,
      ).toBe(200);
      expect(await readFile(join(paths[0], 'outside.jpg'), 'utf8')).toBe('external');
    } finally {
      await server.close();
      await db.$disconnect();
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true });
    }
  },
  20000,
);
