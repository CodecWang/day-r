import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createPrismaClient } from '@day-r/db';
import {
  albumDtoSchema,
  contentSourcesSchema,
  deletionHistorySchema,
  deletionPreviewSchema,
  deletionResultSchema,
  emptyTrashPreviewSchema,
  duplicatesPageSchema,
  storageSummarySchema,
  trashListSchema,
  photoDetailDtoSchema,
  photoListDtoSchema,
  contentSourcesSaveResultSchema,
  taskAcceptedSchema,
  taskDtoSchema,
} from '@day-r/dto';

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;
if (!databaseUrl || !redisUrl || !new URL(databaseUrl).pathname.startsWith('/day_r_test_')) {
  throw new Error(
    'Provide TEST_DATABASE_URL (database name starting with day_r_test_) and TEST_REDIS_URL',
  );
}
const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const prisma = createPrismaClient(databaseUrl);
const processes: ChildProcess[] = [];
const taskIds: string[] = [];
const albumIds: string[] = [];
let mediaRoot: string;
let scanRoot: string;
let baseUrl: string;
let logs = '';
let cookie = '';
const credentials = { username: 'DayR.Test', password: randomUUID() };

function postAuth(path: string, body: object) {
  return request(`/auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function acceptCookie(response: Response) {
  const value = response.headers
    .getSetCookie()
    .find((item) => item.includes('dayr.session_token='));
  if (!value || !value.includes('HttpOnly')) throw new Error('Missing HTTP-only session cookie');
  cookie = value.split(';')[0];
}

function start(entry: string, env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, [join(workspace, entry)], {
    cwd: workspace,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  processes.push(child);
  child.stdout?.on('data', (data: Buffer) => {
    logs = (logs + data.toString()).slice(-12000);
  });
  child.stderr?.on('data', (data: Buffer) => {
    logs = (logs + data.toString()).slice(-12000);
  });
}

async function waitFor<T>(work: () => Promise<T | undefined>, description: string) {
  const deadline = Date.now() + 20_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    if (processes.some((child) => child.exitCode !== null || child.signalCode !== null)) {
      throw new Error(`API or worker exited before ${description}\n${logs}`);
    }
    try {
      const value = await work();
      if (value !== undefined) return value;
    } catch (error) {
      lastError = error;
    }
    await setTimeout(100);
  }
  throw new Error(`Timed out: ${description}\n${logs}`, { cause: lastError });
}

async function request(path: string, options?: RequestInit) {
  const headers = new Headers(options?.headers);
  if (cookie) headers.set('cookie', cookie);
  headers.set('x-dayr-request', '1');
  return fetch(`${baseUrl}/api/v1${path}`, {
    ...options,
    headers,
    signal: AbortSignal.timeout(10_000),
  });
}

async function finish(
  path: 'scan' | 'upload' | 'metadata-refresh' | 'preview',
  response: Response,
) {
  expect(response.status).toBe(202);
  const accepted = taskAcceptedSchema.parse(await response.json());
  taskIds.push(accepted.taskId);
  return waitFor(async () => {
    const response = await request(
      `/photos/${path === 'scan' || path === 'upload' ? path : 'tasks'}/${accepted.taskId}`,
    );
    expect(response.status).toBe(200);
    const task = taskDtoSchema.parse(await response.json());
    return ['pending', 'running'].includes(task.status) ? undefined : task;
  }, `task ${accepted.taskId}`);
}

beforeAll(async () => {
  mediaRoot = await realpath(await mkdtemp(join(tmpdir(), 'day-r-ingestion-media-')));
  scanRoot = await realpath(await mkdtemp(join(tmpdir(), 'day-r-ingestion-source-')));
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('No available test HTTP port');
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    probe.close((error) => (error ? reject(error) : resolve())),
  );
  baseUrl = `http://127.0.0.1:${port}`;
  const env = {
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    AUTO_SCAN_ENABLED: 'false',
    AUTO_MAINTENANCE_ENABLED: 'false',
    LIBRARY_TIME_ZONE: 'America/New_York',
    TZ: 'Europe/London',
    APP_DATA_ROOT: mediaRoot,
    STORAGE_DIRS: JSON.stringify([{ path: scanRoot }]),
    HOST: '127.0.0.1',
    API_PORT: String(port),
  };
  start('apps/worker/dist/main.js', env);
  start('apps/api/dist/main.js', env);
  await waitFor(async () => {
    const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(500) });
    return response.ok && logs.includes('Photo ingestion worker ready') ? true : undefined;
  }, 'API and worker startup');
});

it('claims the existing administrator exactly once with the local setup command', async () => {
  const initial = await request('/auth/session');
  expect(await initial.json()).toEqual({ setupRequired: true, user: null, expiresAt: null });
  const { stdout } = await promisify(execFile)(process.execPath, ['apps/api/src/setup.ts'], {
    cwd: workspace,
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
  const code = stdout.match(/[a-f0-9]{32}/)?.[0];
  if (!code) throw new Error('Setup did not return a code');
  const where = { userId: 1 };
  const original = await prisma.adminSetup.findUniqueOrThrow({ where });
  await prisma.adminSetup.update({ where, data: { expiresAt: new Date(0) } });
  expect((await postAuth('setup', { ...credentials, code })).status).toBe(401);
  await prisma.adminSetup.update({ where, data: { expiresAt: original.expiresAt } });
  const results = await Promise.all([1, 2].map(() => postAuth('setup', { ...credentials, code })));
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect(results.some((result) => [401, 409].includes(result.status))).toBe(true);
  const signedIn = results.find((result) => result.ok);
  if (!signedIn) throw new Error('Setup failed');
  acceptCookie(signedIn);
  expect(await signedIn.json()).toMatchObject({
    setupRequired: false,
    user: { username: credentials.username, role: 'OWNER', systemAdmin: true },
  });
  expect((await postAuth('setup', { ...credentials, code })).status).toBe(409);
});

it('requires an active membership and session, rejects cross-origin writes and invalidates logout', async () => {
  const identity = { userId: 1, libraryId: 1 };
  await prisma.libraryMember.delete({ where: { userId_libraryId: identity } });
  try {
    expect((await request('/photos')).status).toBe(403);
  } finally {
    await prisma.libraryMember.create({ data: { ...identity, role: 'OWNER' } });
  }
  const logout = `${baseUrl}/api/v1/auth/logout`;
  expect((await fetch(logout, { method: 'POST', headers: { cookie } })).status).toBe(403);
  expect(
    (
      await request('/auth/logout', {
        method: 'POST',
        headers: { origin: 'https://other.invalid' },
      })
    ).status,
  ).toBe(403);
  expect((await request('/auth/logout', { method: 'POST' })).status).toBe(204);
  for (const path of [
    '/photos',
    '/photos/private1/thumbnails?type=sm',
    '/photos/tasks/events',
    '/storage/roots',
  ]) {
    expect((await request(path)).status).toBe(401);
  }
  cookie = '';
  expect((await postAuth('login', { ...credentials, password: randomUUID() })).status).toBe(401);
  const login = await postAuth('login', credentials);
  expect(login.status).toBe(200);
  acceptCookie(login);
  expect(await (await request('/auth/session')).json()).toMatchObject({ user: { role: 'OWNER' } });
  await prisma.session.updateMany({
    where: { user: { appUserId: 1 } },
    data: { expiresAt: new Date(0) },
  });
  expect((await request('/photos')).status).toBe(401);
  acceptCookie(await postAuth('login', credentials));
});

it('renames the current account without revoking its session', async () => {
  const change = (newUsername: string, currentPassword = credentials.password) =>
    postAuth('change-username', { currentPassword, newUsername });
  expect((await change('bad name')).status).toBe(400);
  expect((await change(credentials.username)).status).toBe(400);
  const wrong = await change('Renamed', randomUUID());
  expect(await wrong.json()).toMatchObject({ error: { code: 'INVALID_CURRENT_PASSWORD' } });
  const renamed = await change('Renamed');
  expect(renamed.status).toBe(200);
  try {
    expect(await (await request('/auth/session')).json()).toMatchObject({
      user: { username: 'Renamed' },
    });
    expect((await postAuth('login', credentials)).status).toBe(401);
    expect((await postAuth('login', { ...credentials, username: 'renamed' })).status).toBe(200);
  } finally {
    expect((await change(credentials.username)).status).toBe(200);
  }
});

it('verifies the current password and revokes every session on password change', async () => {
  const newPassword = randomUUID();
  const change = (currentPassword: string, next = newPassword) =>
    postAuth('change-password', { currentPassword, newPassword: next });
  expect((await change(credentials.password, credentials.password)).status).toBe(400);
  const wrong = await change(randomUUID());
  expect(wrong.status).toBe(400);
  expect(await wrong.json()).toMatchObject({ error: { code: 'INVALID_CURRENT_PASSWORD' } });
  const previous = cookie;
  acceptCookie(await postAuth('login', credentials));
  const changed = await change(credentials.password);
  expect(changed.status).toBe(204);
  expect((await request('/photos')).status).toBe(401);
  cookie = previous;
  expect((await request('/photos')).status).toBe(401);
  expect(await prisma.session.count({ where: { user: { appUserId: 1 } } })).toBe(0);
  cookie = '';
  expect((await change(newPassword)).status).toBe(401);
  expect((await postAuth('login', credentials)).status).toBe(401);
  credentials.password = newPassword;
  acceptCookie(await postAuth('login', credentials));
});

it('requires local confirmation and preserves the owner and personal pins through recovery', async () => {
  function reset(answer: string) {
    return spawnSync(process.execPath, ['apps/api/src/setup.ts', '--reset'], {
      cwd: workspace,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      input: `${answer}\n`,
      encoding: 'utf8',
      timeout: 10_000,
    });
  }
  const albumId = 'reset001';
  await prisma.album.create({
    data: { albumId, title: 'Recovery', createdDay: new Date(), Pins: { create: { userId: 1 } } },
  });
  try {
    expect(reset('cancel').status).not.toBe(0);
    expect((await request('/photos')).status).toBe(200);
    const confirmed = reset('RESET');
    expect(confirmed.status).toBe(0);
    const code = confirmed.stdout.match(/[a-f0-9]{32}/)?.[0];
    if (!code) throw new Error('Reset did not issue a code');
    expect((await request('/photos')).status).toBe(401);
    expect(await (await request('/auth/session')).json()).toMatchObject({ setupRequired: true });
    expect((await postAuth('login', credentials)).status).toBe(401);
    credentials.password = randomUUID();
    acceptCookie(await postAuth('setup', { ...credentials, code }));
    expect(await (await request(`/albums/${albumId}`)).json()).toMatchObject({ pinned: true });
    expect(await prisma.authUser.count({ where: { appUserId: 1 } })).toBe(1);
  } finally {
    await prisma.album.delete({ where: { albumId } });
  }
});

it('applies role changes on the next request without requiring a new login', async () => {
  const where = { userId_libraryId: { userId: 1, libraryId: 1 } };
  await prisma.libraryMember.update({ where, data: { role: 'VIEWER' } });
  try {
    expect((await request('/photos')).status).toBe(200);
    expect((await request('/photos/scan', { method: 'POST' })).status).toBe(403);
    const edit = (body: object) =>
      request('/albums/absent01', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    expect((await edit({ pinned: true })).status).toBe(404);
    expect((await edit({ pinned: true, title: 'Shared' })).status).toBe(403);
  } finally {
    await prisma.libraryMember.update({ where, data: { role: 'OWNER' } });
  }
});

it('returns a healthy status from the running API', async () => {
  const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(5000) });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok' });
});

async function replaceSources(inputs: { path: string; enabled: boolean; exclusions: string[] }[]) {
  const { sources: current } = contentSourcesSchema.parse(
    await (await request('/content-sources')).json(),
  );
  expect(current.every((row) => row.path === scanRoot || row.path.startsWith(scanRoot + '/'))).toBe(
    true,
  );
  const response = await request('/content-sources', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sources: inputs.map((input) => {
        const previous = current.find((row) => row.path === input.path);
        return previous ? { ...input, id: previous.id, revision: previous.revision } : input;
      }),
      sourceVersions: current.map(({ id, revision }) => ({ id, revision })),
    }),
  });
  expect(response.status).toBe(200);
  return contentSourcesSaveResultSchema.parse(await response.json());
}

function configure(enabled: boolean, exclusions: string[] = []) {
  return replaceSources([{ path: scanRoot, enabled, exclusions }]);
}

it('does not expose another library through IDs, media URLs or client-supplied headers', async () => {
  const { id: libraryId } = await prisma.library.create({ data: { name: 'Private' } });
  const photoId = 'private1';
  const now = new Date();
  const fileName = 'private.jpg';
  const path = join(scanRoot, 'private');
  const preview = join(mediaRoot, 'thumbnails', 'private.avif');
  try {
    await mkdir(dirname(preview), { recursive: true });
    await writeFile(preview, 'private');
    const source = await prisma.contentSource.create({ data: { path, libraryId } });
    await prisma.photo.create({
      data: {
        libraryId,
        photoId,
        hash: 'a'.repeat(32),
        ratio: 1,
        blurHash: '',
        timelineAt: now,
        timelineLocal: now,
        modifiedTime: now,
        PhotoFile: {
          create: {
            sourceId: source.id,
            fileName,
            relativePath: fileName,
            filePath: join(path, fileName),
          },
        },
        Thumbnail: {
          create: {
            filePath: 'private.avif',
            type: 'sm',
            format: 'avif',
            width: 1,
            height: 1,
            size: 7,
          },
        },
      },
    });
    const headers = { 'x-library-id': String(libraryId) };
    expect((await request(`/photos/${photoId}`, { headers })).status).toBe(404);
    expect((await request(`/photos/${photoId}/thumbnails?type=sm`, { headers })).status).toBe(404);
    expect(await (await request('/photos', { headers })).json()).toMatchObject({ total: 0 });
    expect(await (await request('/content-sources', { headers })).json()).toEqual({ sources: [] });
  } finally {
    await prisma.photo.deleteMany({ where: { libraryId } });
    await prisma.contentSource.deleteMany({ where: { libraryId } });
    await prisma.library.delete({ where: { id: libraryId } });
    await rm(preview, { force: true });
  }
});

it('uploads and rescans an invited member’s private library without exposing it to the administrator', async () => {
  const originalCookie = cookie;
  await configure(true);
  const json = (value: object) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(value),
  });
  const invite = await request('/libraries/invitations', json({ role: 'VIEWER' }));
  expect(invite.status).toBe(200);
  const invitation = await invite.json();
  if (
    !invitation ||
    typeof invitation !== 'object' ||
    !('token' in invitation) ||
    typeof invitation.token !== 'string'
  )
    throw new Error('Expected an invitation token');
  cookie = '';
  let libraryId: number | undefined;
  let userId: number | undefined;
  try {
    const joined = await postAuth('join', {
      token: invitation.token,
      registration: { username: 'Private.User', password: randomUUID() },
    });
    expect(joined.status).toBe(200);
    acceptCookie(joined);
    userId = (await prisma.authUser.findUniqueOrThrow({ where: { username: 'private.user' } }))
      .appUserId;
    const created = await request('/libraries', json({ name: 'My photos' }));
    expect(created.status).toBe(200);
    libraryId = (await prisma.libraryMember.findFirstOrThrow({ where: { userId, role: 'OWNER' } }))
      .libraryId;
    expect(await created.json()).toEqual({ libraryId });
    const { sources } = contentSourcesSchema.parse(
      await (await request('/content-sources')).json(),
    );
    expect(sources).toHaveLength(1);
    expect(sources[0].managed).toBe(true);
    expect(dirname(sources[0].path)).toBe(join(scanRoot, '.dayr-private'));
    const bytes = await sharp({
      create: { width: 32, height: 32, channels: 3, background: '#22aa44' },
    })
      .png()
      .toBuffer();
    const body = new FormData();
    body.append('files', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'private.png');
    body.append('targetDir', sources[0].path);
    expect(
      await finish('upload', await request('/photos/upload', { method: 'POST', body })),
    ).toMatchObject({ status: 'completed', success: 1 });
    expect(await finish('scan', await request('/photos/scan', { method: 'POST' }))).toMatchObject({
      status: 'completed',
      total: 1,
    });
    const { groups } = photoListDtoSchema.parse(await (await request('/photos')).json());
    const photoId = groups[0].photos[0].photoId;
    expect((await request(`/photos/${photoId}`)).status).toBe(200);
    const privateCookie = cookie;
    cookie = originalCookie;
    expect((await request(`/photos/${photoId}`)).status).toBe(404);
    expect((await request('/libraries/switch', json({ libraryId }))).status).toBe(403);
    expect(await finish('scan', await request('/photos/scan', { method: 'POST' }))).toMatchObject({
      status: 'completed',
      total: 0,
    });
    cookie = privateCookie;
    const selection = { photoIds: [photoId] };
    expect((await request('/photos', { ...json(selection), method: 'DELETE' })).status).toBe(200);
    const plan = emptyTrashPreviewSchema.parse(
      await (await request('/trash/photos/purge-preview', json(selection))).json(),
    );
    expect(plan.eligible).toBe(1);
    const purge = deletionResultSchema.parse(
      await (
        await request('/trash/photos/purge', json({ ...selection, snapshot: plan.snapshot }))
      ).json(),
    );
    if (!purge.taskId) throw new Error('Expected private file move');
    const taskId = purge.taskId;
    const moved = await waitFor(async () => {
      const record = await prisma.fileDeletion.findFirstOrThrow({ where: { taskId } });
      return record.status === 'pending' ? undefined : record;
    }, 'private file recycling');
    expect(moved.status).toBe('moved');
    expect(moved.movedPath?.startsWith(join(sources[0].path, '.dayr-trash') + '/')).toBe(true);
  } finally {
    cookie = originalCookie;
    await replaceSources([]);
    if (libraryId && libraryId > 1) {
      await prisma.fileDeletion.deleteMany({ where: { libraryId } });
      await prisma.photo.deleteMany({ where: { libraryId } });
      await prisma.queueTask.deleteMany({ where: { libraryId } });
      await prisma.contentSource.deleteMany({ where: { libraryId } });
      await prisma.library.delete({ where: { id: libraryId } });
    }
    if (userId && userId > 1) await prisma.user.delete({ where: { id: userId } });
  }
});

it('refreshes exposure metadata without regenerating previews and preserves failures for retry', async () => {
  await configure(true);
  const bytes = await sharp({
    create: { width: 70, height: 50, channels: 3, background: '#ffaa00' },
  })
    .jpeg()
    .withExif({
      IFD0: { Make: 'Metadata Test' },
      IFD2: {
        ExposureTime: '1/125',
        FNumber: '28/10',
        DateTimeOriginal: '2026:01:01 00:15:00',
        OffsetTimeOriginal: '+09:00',
      },
    })
    .toBuffer();
  const hash = createHash('md5').update(bytes).digest('hex');
  const body = new FormData();
  body.append('files', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), 'metadata.jpg');
  body.append('targetDir', scanRoot);
  expect(
    await finish('upload', await request('/photos/upload', { method: 'POST', body })),
  ).toMatchObject({ status: 'completed', success: 1 });
  const imported = await prisma.photo.findUniqueOrThrow({
    where: { libraryId_hash: { libraryId: 1, hash } },
    include: { Exif: true, Thumbnail: true, PhotoFile: true },
  });
  expect(imported.Exif).toMatchObject({
    exposureTime: 0.008,
    fNumber: 2.8,
    metadataVersion: 3,
    captureTimeSource: 'exif',
  });
  expect(imported.timelineAt.toISOString()).toBe('2025-12-31T15:15:00.000Z');
  expect(Math.abs(Date.now() - imported.createdAt.getTime())).toBeLessThan(60_000);
  const original = { fileSize: BigInt(bytes.length), width: 70, height: 50 };
  expect(imported).toMatchObject(original);
  const photoId = imported.photoId;
  await prisma.photo.update({
    where: { photoId },
    data: {
      Ratings: { create: { userId: 1, rating: 4 } },
      fileSize: null,
      width: null,
      height: null,
    },
  });
  await prisma.exif.update({
    where: { photoId },
    data: {
      exposureTime: null,
      fNumber: null,
      metadataVersion: 2,
      shotTime: null,
      shotOffsetMinutes: null,
      captureTimeSource: 'modified',
    },
  });
  const before = await prisma.photo.findUniqueOrThrow({
    where: { photoId },
    include: { Thumbnail: true, PhotoFile: true, PhotoTag: true },
  });
  const previewBytes = await Promise.all(
    before.Thumbnail.map((thumbnail) =>
      readFile(join(mediaRoot, 'thumbnails', thumbnail.filePath)),
    ),
  );
  await prisma.photo.update({
    where: { photoId },
    data: { timelineAt: before.modifiedTime, timelineLocal: before.modifiedTime },
  });
  const run = async () =>
    finish('metadata-refresh', await request('/photos/metadata-refresh', { method: 'POST' }));
  expect(await run()).toMatchObject({ status: 'completed', total: 1, success: 1, failed: 0 });
  expect(
    await prisma.photo.findUniqueOrThrow({
      where: { photoId },
      include: { Thumbnail: true, PhotoFile: true, PhotoTag: true },
    }),
  ).toEqual({ ...before, ...original });
  expect(
    await Promise.all(
      before.Thumbnail.map((thumbnail) =>
        readFile(join(mediaRoot, 'thumbnails', thumbnail.filePath)),
      ),
    ),
  ).toEqual(previewBytes);
  const detail = await request(`/photos/${photoId}`);
  expect(detail.status).toBe(200);
  expect(photoDetailDtoSchema.parse(await detail.json())).toMatchObject({
    width: 70,
    height: 50,
    fileSize: bytes.length,
    timelineLocal: '2026-01-01T00:15:00',
    exif: {
      exposureTime: 0.008,
      fNumber: 2.8,
      shotOffsetMinutes: 540,
      captureTimeSource: 'exif',
      shotTime: '2025-12-31T15:15:00.000Z',
    },
  });
  const local = await request('/photos?timeline=day&timelineFrom=2026-01-01&timelineTo=2026-01-01');
  expect(photoListDtoSchema.parse(await local.json()).groups[0].title).toBe('2026-01-01');
  const matches = await request(
    '/photos?exposureTimeMin=1/125&exposureTimeMax=1/125&fNumberMin=2.8&fNumberMax=2.8',
  );
  expect(photoListDtoSchema.parse(await matches.json()).total).toBe(1);
  const excluded = await request('/photos?exposureTimeMax=1/1000');
  expect(photoListDtoSchema.parse(await excluded.json()).total).toBe(0);
  expect(await run()).toMatchObject({ status: 'completed', total: 0, success: 0 });

  await prisma.exif.update({ where: { photoId }, data: { metadataVersion: 0 } });
  const previousExif = await prisma.exif.findUniqueOrThrow({ where: { photoId } });
  await writeFile(before.PhotoFile[0].filePath, 'changed original');
  expect(await run()).toMatchObject({ status: 'failed', total: 1, failed: 1, success: 0 });
  expect(await prisma.exif.findUniqueOrThrow({ where: { photoId } })).toEqual(previousExif);
  await writeFile(before.PhotoFile[0].filePath, bytes);
  expect(await run()).toMatchObject({ status: 'completed', total: 1, success: 1 });
  await prisma.photo.delete({ where: { photoId } });
  await rm(before.PhotoFile[0].filePath);
});

afterAll(async () => {
  for (const child of processes) {
    if (child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit');
      child.kill('SIGTERM');
      await stopped;
    }
  }
  try {
    if (mediaRoot && scanRoot) {
      await prisma.authUser.deleteMany({
        where: { appUserId: 1, username: credentials.username.toLowerCase() },
      });
      const photos = await prisma.photo.findMany({
        where: {
          PhotoFile: {
            some: {
              OR: [
                { filePath: { startsWith: mediaRoot + '/' } },
                { filePath: { startsWith: scanRoot + '/' } },
              ],
            },
          },
        },
        select: { photoId: true },
      });
      await prisma.album.deleteMany({ where: { albumId: { in: albumIds } } });
      await prisma.photo.deleteMany({
        where: { photoId: { in: photos.map(({ photoId }) => photoId) } },
      });
      await prisma.queueTask.deleteMany({ where: { taskId: { in: taskIds } } });
      await prisma.contentSource.deleteMany({
        where: {
          OR: [
            { path: scanRoot },
            { path: join(scanRoot, 'first') },
            { path: join(scanRoot, 'second') },
          ],
        },
      });
    }
  } finally {
    await prisma.$disconnect();
    if (mediaRoot) await rm(mediaRoot, { recursive: true, force: true });
    if (scanRoot) await rm(scanRoot, { recursive: true, force: true });
  }
});

it('scans, uploads, deduplicates, associates albums, serves thumbnails and reconciles stale paths', async () => {
  const original = join(scanRoot, 'source.png');
  await sharp({ create: { width: 800, height: 400, channels: 3, background: '#ff0000' } })
    .png()
    .toFile(original);
  const bytes = await readFile(original);
  const hash = createHash('md5').update(bytes).digest('hex');
  await configure(true);
  const scanned = await finish('scan', await request('/photos/scan', { method: 'POST' }));
  expect(scanned).toMatchObject({
    status: 'completed',
    total: 1,
    processed: 1,
    success: 1,
    failed: 0,
    skipped: 0,
  });
  const initial = await prisma.photo.findUniqueOrThrow({
    where: { libraryId_hash: { libraryId: 1, hash } },
    include: { Thumbnail: true },
  });
  expect(initial.Thumbnail.map((t) => t.type)).toEqual(['sm']);
  expect(
    await finish('preview', await request('/photos/preview', { method: 'POST' })),
  ).toMatchObject({ status: 'completed', success: 1 });
  const first = await prisma.photo.findUniqueOrThrow({
    where: { libraryId_hash: { libraryId: 1, hash } },
    include: { Thumbnail: true },
  });
  expect(first.photoId).toBe(initial.photoId);
  expect(first.Thumbnail).toHaveLength(3);
  expect(await finish('scan', await request('/photos/scan', { method: 'POST' }))).toMatchObject({
    unchanged: 1,
    success: 0,
  });
  expect(
    await prisma.thumbnail.findMany({ where: { photoId: first.photoId }, orderBy: { id: 'asc' } }),
  ).toEqual([...first.Thumbnail].sort((a, b) => a.id - b.id));
  expect(await readFile(original)).toEqual(bytes);

  const albumResponse = await request('/albums', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Ingestion E2E' }),
  });
  expect(albumResponse.status).toBe(201);
  const album = albumDtoSchema.parse(await albumResponse.json());
  albumIds.push(album.albumId);
  const blue = await sharp({
    create: { width: 40, height: 80, channels: 3, background: '#0000ff' },
  })
    .png()
    .toBuffer();
  const body = new FormData();
  body.append(
    'files',
    new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
    '../../escape.png',
  );
  body.append('files', new Blob([new Uint8Array(blue)], { type: 'image/png' }), 'blue.png');
  body.append('albumIds', JSON.stringify([album.albumId]));
  body.append('targetDir', scanRoot);
  const uploaded = await finish(
    'upload',
    await request('/photos/upload', { method: 'POST', body }),
  );
  expect(uploaded).toMatchObject({
    status: 'completed',
    total: 2,
    processed: 2,
    success: 1,
    failed: 0,
    skipped: 1,
  });
  const saved = await prisma.photo.findUniqueOrThrow({
    where: { libraryId_hash: { libraryId: 1, hash } },
    include: { PhotoFile: true },
  });
  expect(saved.photoId).toBe(first.photoId);
  expect(saved.timelineAt).toEqual(first.timelineAt);
  expect(saved.PhotoFile).toHaveLength(2);
  expect(await prisma.albumPhoto.count({ where: { albumId: album.albumId } })).toBe(2);
  expect(
    (await prisma.album.findUniqueOrThrow({ where: { albumId: album.albumId } })).coverId,
  ).not.toBeNull();
  const sourceFiles = async () =>
    (await readdir(scanRoot)).filter((name) => name !== '.dayr-private');
  expect(await sourceFiles()).toHaveLength(3);
  expect(await readdir(mediaRoot)).not.toContain('originals');
  expect(await readdir(join(mediaRoot, 'uploads'))).toEqual([]);

  const thumbnail = await request(`/photos/${first.photoId}/thumbnails?type=sm`);
  expect(thumbnail.status).toBe(200);
  expect(thumbnail.headers.get('cache-control')).toBe('private, no-cache');
  const listed = photoDetailDtoSchema.parse(
    await (await request(`/photos/${first.photoId}`)).json(),
  );
  const version = listed.thumbnails.find((t) => t.type === 'sm')!.version;
  const url = `/photos/${first.photoId}/thumbnails?type=sm&v=${version}`;
  const cached = await request(url);
  expect(cached.status).toBe(200);
  expect(cached.headers.get('cache-control')).toBe('private, no-cache');
  expect(cached.headers.get('etag')).toBe(`"${version}"`);
  await cached.arrayBuffer();
  const headers = { 'If-None-Match': `"old", W/"${version}"` };
  const validated = await request(url, { headers });
  expect(validated.status).toBe(304);
  expect(validated.headers.get('etag')).toBe(`"${version}"`);
  expect(validated.headers.get('cache-control')).toBe('private, no-cache');
  expect((await validated.arrayBuffer()).byteLength).toBe(0);
  const staleVersion = version === '0000000000000000' ? '1111111111111111' : '0000000000000000';
  const stale = await request(`/photos/${first.photoId}/thumbnails?type=sm&v=${staleVersion}`, {
    headers: { 'If-None-Match': `"${staleVersion}"` },
  });
  expect(stale.status).toBe(200);
  expect(stale.headers.get('cache-control')).toBe('private, no-cache');
  expect(stale.headers.get('etag')).toBe(`"${version}"`);
  await stale.arrayBuffer();
  expect(thumbnail.headers.get('content-type')).toBe('image/avif');
  expect((await sharp(Buffer.from(await thumbnail.arrayBuffer())).metadata()).compression).toBe(
    'av1',
  );
  const taskCount = await prisma.queueTask.count();
  await configure(false);
  const hidden = await request(url, { headers });
  expect(hidden.status).toBe(404);
  expect(hidden.headers.get('cache-control')).toBe('private, no-store');
  expect(hidden.headers.has('etag')).toBe(false);
  expect((await request(`/photos/${first.photoId}`)).status).toBe(404);
  expect((await request(`/photos/${first.photoId}/thumbnails?type=sm`)).status).toBe(404);
  expect(photoListDtoSchema.parse(await (await request('/photos')).json()).total).toBe(0);
  await configure(true);
  expect((await request(`/photos/${first.photoId}`)).status).toBe(200);
  expect(await prisma.queueTask.count()).toBe(taskCount);
  const ignored = join(scanRoot, 'temp_1%');
  await mkdir(ignored);
  const copy = join(ignored, 'copy.png');
  await writeFile(copy, bytes);
  await finish('scan', await request('/photos/scan', { method: 'POST' }));
  await configure(true, ['temp_1%']);
  const detail = photoDetailDtoSchema.parse(
    await (await request(`/photos/${first.photoId}`)).json(),
  );
  expect(detail.files).toHaveLength(2);
  await rm(copy);
  await finish('scan', await request('/photos/scan', { method: 'POST' }));
  expect(await prisma.photoFile.findUnique({ where: { filePath: copy } })).not.toBeNull();
  await configure(true);
  expect(
    photoDetailDtoSchema.parse(await (await request(`/photos/${first.photoId}`)).json()).files,
  ).toHaveLength(3);
  await rm(ignored, { recursive: true });
  await rm(original);
  const reconciled = await finish('scan', await request('/photos/scan', { method: 'POST' }));
  expect(reconciled).toMatchObject({ status: 'completed', total: 2, processed: 2, skipped: 2 });
  expect(await prisma.photoFile.findUnique({ where: { filePath: original } })).toBeNull();
  expect(await prisma.photo.findUnique({ where: { photoId: first.photoId } })).not.toBeNull();
  expect(await prisma.photoFile.count({ where: { photoId: first.photoId } })).toBe(1);

  await writeFile(join(scanRoot, 'broken.jpg'), 'invalid image bytes');
  const failed = await finish('scan', await request('/photos/scan', { method: 'POST' }));
  expect(failed).toMatchObject({
    status: 'partial',
    errorCode: 'image',
    errorItem: 'broken.jpg',
    total: 3,
    processed: 3,
    success: 0,
    failed: 1,
    skipped: 2,
  });

  const originals = await sourceFiles();
  const originalBytes = await Promise.all(originals.map((name) => readFile(join(scanRoot, name))));
  const indexed = await prisma.photo.findMany({
    where: { PhotoFile: { some: { filePath: { startsWith: scanRoot + '/' } } } },
    include: { Thumbnail: true },
  });
  expect(await replaceSources([])).toEqual({
    sources: [],
    cleanupPending: 0,
  });
  expect(
    await prisma.photo.count({
      where: { photoId: { in: indexed.map((photo) => photo.photoId) } },
    }),
  ).toBe(0);
  expect(
    (await prisma.album.findUniqueOrThrow({ where: { albumId: album.albumId } })).coverId,
  ).toBeNull();
  for (const photo of indexed) {
    for (const preview of photo.Thumbnail) {
      await expect(readFile(join(mediaRoot, 'thumbnails', preview.filePath))).rejects.toMatchObject(
        { code: 'ENOENT' },
      );
    }
  }
  expect(await sourceFiles()).toEqual(originals);
  for (const [index, name] of originals.entries())
    expect(await readFile(join(scanRoot, name))).toEqual(originalBytes[index]);
});

it('restores duplicate photos from independent sources and retains files when replacing roots', async () => {
  const first = { path: join(scanRoot, 'first'), enabled: true, exclusions: [] };
  const second = { path: join(scanRoot, 'second'), enabled: true, exclusions: [] };
  const bytes = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#cfc' } })
    .png()
    .toBuffer();
  for (const source of [first, second]) {
    await mkdir(source.path);
    await writeFile(join(source.path, 'copy.png'), bytes);
  }
  await replaceSources([first, second]);
  expect(await finish('scan', await request('/photos/scan', { method: 'POST' }))).toMatchObject({
    status: 'completed',
    total: 2,
    success: 1,
    skipped: 1,
  });
  const { photoId } = await prisma.photoFile.findUniqueOrThrow({
    where: { filePath: join(first.path, 'copy.png') },
  });
  const files = async () =>
    photoDetailDtoSchema.parse(await (await request(`/photos/${photoId}`)).json()).files;
  await replaceSources([{ ...first, enabled: false }, second]);
  expect(await files()).toMatchObject([{ fullPath: join(second.path, 'copy.png') }]);
  await configure(true, ['second']);
  expect(await files()).toMatchObject([{ fullPath: join(first.path, 'copy.png') }]);
  await configure(true);
  expect(await files()).toHaveLength(2);
  await replaceSources([second]);
  expect(await files()).toMatchObject([{ fullPath: join(second.path, 'copy.png') }]);
  await replaceSources([]);
});

it('keeps trash across source changes and purges only the selected writable copy', async () => {
  const first = {
    path: join(scanRoot, 'first', 'trash'),
    enabled: true,
    exclusions: [],
  };
  const second = { path: join(scanRoot, 'second', 'trash'), enabled: true, exclusions: [] };
  const bytes = await sharp({ create: { width: 57, height: 39, channels: 3, background: '#5dc' } })
    .png()
    .toBuffer();
  const hash = createHash('md5').update(bytes).digest('hex');
  const original = join(first.path, 'copy.png');
  const backup = join(second.path, 'copy.png');
  const scan = async () => {
    const task = await finish('scan', await request('/photos/scan', { method: 'POST' }));
    expect(task.status).toBe('completed');
  };
  const mutate = (path: string, body: object, method = 'POST') =>
    request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const waitMoved = async (taskId: string | null, root = first.path) => {
    if (!taskId) throw new Error('Expected a move task');
    const files = await waitFor(async () => {
      const { items } = deletionHistorySchema.parse(await (await request('/deletions')).json());
      const item = items.find((row) => row.taskId === taskId);
      return item?.files.some((file) => file.status === 'pending') ? undefined : item?.files;
    }, 'deletion worker');
    expect(files).toMatchObject([{ status: 'moved', error: null }]);
    expect(await (await request(`/deletions/${taskId}`)).json()).toEqual({ pending: 0, failed: 0 });
    const { movedPath } = await prisma.fileDeletion.findUniqueOrThrow({
      where: { id: files[0].id },
    });
    if (!movedPath) throw new Error('Moved file has no recorded destination');
    expect(movedPath.startsWith(join(root, '.dayr-trash') + '/')).toBe(true);
    expect(movedPath).toContain(`/${taskId}/`);
    expect(await readFile(movedPath)).toEqual(bytes);
    return movedPath;
  };
  try {
    for (const source of [first, second]) {
      await mkdir(source.path, { recursive: true });
      await writeFile(join(source.path, 'copy.png'), bytes);
    }
    await replaceSources([first, second]);
    await scan();
    const { photoId } = await prisma.photoFile.findUniqueOrThrow({
      where: { filePath: original },
    });
    const selection = { photoIds: [photoId] };
    const summary = async () =>
      storageSummarySchema.parse(await (await request('/storage/summary')).json());
    const duplicates = async () =>
      duplicatesPageSchema.parse(await (await request('/storage/duplicates?take=1')).json());
    expect(await summary()).toMatchObject({
      files: 2,
      bytes: 2 * bytes.length,
      duplicateFiles: 1,
      duplicateBytes: bytes.length,
      movableBytes: bytes.length,
    });
    const page = await duplicates();
    expect(page.hasMore).toBe(false);
    expect(page.items).toHaveLength(1);
    expect(page.items[0].photo.photoId).toBe(photoId);
    expect(page.items[0].files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: original, reason: null }),
        expect.objectContaining({ path: backup, reason: null }),
      ]),
    );
    await replaceSources([first, { ...second, enabled: false }]);
    expect(await summary()).toMatchObject({ files: 1, duplicateBytes: 0, movableBytes: 0 });
    expect((await duplicates()).items).toEqual([]);
    await replaceSources([first, second]);
    const preview = async () => {
      const { files } = deletionPreviewSchema.parse(
        await (await mutate('/trash/photos/deletion-preview', selection)).json(),
      );
      const copy = files.find((file) => file.path === original);
      if (!copy) throw new Error('Missing indexed copy');
      expect(copy.reason).toBeNull();
      return {
        ...selection,
        deleteFileIds: [copy.id],
        sourceVersions: [{ id: copy.sourceId, revision: copy.revision }],
      };
    };
    const copyTask = deletionResultSchema.parse(
      await (await mutate('/photos/delete-copies', await preview())).json(),
    );
    const duplicatePath = await waitMoved(copyTask.taskId);
    await scan();
    expect(await summary()).toMatchObject({ files: 1, bytes: bytes.length, duplicateFiles: 0 });
    await expect(readFile(original)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await request(`/photos/${photoId}`)).status).toBe(200);
    await rename(duplicatePath, original);
    await prisma.photoRating.create({ data: { photoId, userId: 1, rating: 5 } });
    const album = albumDtoSchema.parse(
      await (await mutate('/albums', { title: 'Trash E2E' })).json(),
    );
    albumIds.push(album.albumId);
    const albumPath = `/albums/${album.albumId}`;
    await mutate(`${albumPath}/photos`, selection);
    expect(await (await request(albumPath)).json()).toMatchObject({ coverId: photoId });
    expect((await mutate('/photos', selection, 'DELETE')).status).toBe(200);
    expect(await (await request(albumPath)).json()).toMatchObject({ coverId: null });
    await replaceSources([]);
    expect((await mutate('/trash/photos/restore', selection)).status).toBe(409);
    await replaceSources([first, second]);
    await scan();
    expect((await request(`/photos/${photoId}`)).status).toBe(404);
    expect(await summary()).toMatchObject({
      files: 0,
      bytes: 0,
      duplicateFiles: 0,
      movableBytes: 0,
    });
    expect((await request(`/photos/${photoId}/thumbnails?type=sm`)).status).toBe(404);
    expect(
      trashListSchema.parse(await (await request('/trash/photos')).json()).items,
    ).toMatchObject([{ photoId, available: true }]);
    expect((await mutate('/trash/photos/restore', selection)).status).toBe(200);
    expect(await (await request(`/photos/${photoId}`)).json()).toMatchObject({ rating: 5 });
    expect(await (await request(albumPath)).json()).toMatchObject({ coverId: photoId });
    expect((await mutate('/albums', { albumIds: [album.albumId] }, 'DELETE')).status).toBe(200);
    expect((await request(`/photos/${photoId}`)).status).toBe(200);
    await mutate('/photos', selection, 'DELETE');
    const pausedBackup = { ...second, enabled: false };
    await replaceSources([first, pausedBackup]);
    const purgePreview = async () =>
      emptyTrashPreviewSchema.parse(
        await (await mutate('/trash/photos/purge-preview', selection)).json(),
      );
    const stale = await purgePreview();
    const emptyPreview = async () =>
      emptyTrashPreviewSchema.parse(await (await mutate('/trash/photos/empty-preview', {})).json());
    const oldPlan = await emptyPreview();
    expect(oldPlan).toMatchObject({ count: 1, eligible: 1, skipped: 1 });
    await replaceSources([{ ...first, enabled: false }, pausedBackup]);
    expect((await mutate('/trash/photos/empty', { snapshot: oldPlan.snapshot })).status).toBe(409);
    expect(
      (await mutate('/trash/photos/purge', { ...selection, snapshot: stale.snapshot })).status,
    ).toBe(409);
    const blocked = await purgePreview();
    expect(blocked).toMatchObject({ eligible: 0, skipped: 2, orphaned: 0 });
    expect(
      (await mutate('/trash/photos/purge', { ...selection, snapshot: blocked.snapshot })).status,
    ).toBe(409);
    await replaceSources([first, pausedBackup]);
    const plan = await emptyPreview();
    const emptyTask = deletionResultSchema.parse(
      await (await mutate('/trash/photos/empty', { snapshot: plan.snapshot })).json(),
    );
    const movedPath = await waitMoved(emptyTask.taskId);
    await expect(readFile(original)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(backup)).toEqual(bytes);
    await replaceSources([first, second]);
    const where = { libraryId: 1, hash };
    await scan();
    const partial = await prisma.photo.findFirstOrThrow({
      where,
      include: { PhotoFile: true, Ratings: true },
    });
    expect(partial.trashedAt).not.toBeNull();
    expect(partial.PhotoFile.map((file) => file.filePath)).toEqual([backup]);
    expect(partial.Ratings).toMatchObject([{ rating: 5 }]);
    expect((await mutate('/trash/photos/restore', selection)).status).toBe(200);
    expect(await (await request(`/photos/${photoId}`)).json()).toMatchObject({ rating: 5 });
    expect((await mutate('/photos', selection, 'DELETE')).status).toBe(200);
    const remaining = await purgePreview();
    expect(remaining).toMatchObject({ eligible: 1, skipped: 0, orphaned: 0 });
    // A blocked destination must not cost the last original or the trash record.
    const obstacle = join(second.path, '.dayr-trash');
    await writeFile(obstacle, 'not a directory');
    const failedTask = deletionResultSchema.parse(
      await (
        await mutate('/trash/photos/purge', { ...selection, snapshot: remaining.snapshot })
      ).json(),
    );
    if (!failedTask.taskId) throw new Error('Expected a move task');
    const failedTaskId = failedTask.taskId;
    const failure = await waitFor(async () => {
      const job = await prisma.fileDeletion.findFirstOrThrow({ where: { taskId: failedTaskId } });
      return job.status === 'pending' ? undefined : job;
    }, 'blocked move');
    expect(failure.status).toBe('failed');
    expect(await readFile(backup)).toEqual(bytes);
    expect(await prisma.photo.count({ where: { ...where, trashedAt: { not: null } } })).toBe(1);
    expect(await prisma.photoRating.count({ where: { photoId } })).toBe(1);
    await rm(obstacle);
    expect(await (await request(`/deletions/${failedTaskId}`)).json()).toEqual({
      pending: 0,
      failed: 1,
    });
    const retry = deletionResultSchema.parse(
      await (
        await mutate('/deletions/retry', { taskId: failedTaskId, fileIds: [failure.id] })
      ).json(),
    );
    await waitMoved(retry.taskId, second.path);
    await expect(readFile(backup)).rejects.toMatchObject({ code: 'ENOENT' });
    await scan();
    expect(await prisma.photo.count({ where })).toBe(0);
    await rename(movedPath, original);
    await scan();
    const reimported = await prisma.photo.findFirstOrThrow({
      where,
      include: { PhotoFile: true, Ratings: true },
    });
    expect(reimported.photoId).not.toBe(photoId);
    expect(reimported.Ratings).toEqual([]);
    expect(reimported.PhotoFile.map((file) => file.filePath)).toEqual([original]);
  } finally {
    await replaceSources([]);
    await prisma.fileDeletion.deleteMany({
      where: { libraryId: 1, hash, filePath: { in: [original, backup] } },
    });
    await prisma.photo.deleteMany({ where: { libraryId: 1, hash } });
  }
});

// Root can bypass directory mode bits, unlike the normal deployment user.
it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')(
  'excludes read-only directories from move previews and movable bytes',
  async () => {
    const path = await mkdtemp(join(scanRoot, 'read-only-'));
    const image = await sharp({
      create: { width: 21, height: 18, channels: 3, background: '#5cd' },
    })
      .png()
      .toBuffer();
    await writeFile(join(path, 'one.png'), image);
    await writeFile(join(path, 'two.png'), image);
    try {
      await replaceSources([{ path, enabled: true, exclusions: [] }]);
      await finish('scan', await request('/photos/scan', { method: 'POST' }));
      await chmod(path, 0o555);
      const summary = storageSummarySchema.parse(await (await request('/storage/summary')).json());
      expect(summary).toMatchObject({ duplicateFiles: 1, movableBytes: 0 });
      const page = duplicatesPageSchema.parse(await (await request('/storage/duplicates')).json());
      expect(page.items[0].files).toMatchObject([
        { reason: expect.stringContaining('EACCES') },
        { reason: expect.stringContaining('EACCES') },
      ]);
      const photoIds = [page.items[0].photo.photoId];
      const action = (url: string, method: string, body: object) =>
        request(url, {
          method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
      expect((await action('/photos', 'DELETE', { photoIds })).status).toBe(200);
      const plan = emptyTrashPreviewSchema.parse(
        await (await action('/trash/photos/purge-preview', 'POST', { photoIds })).json(),
      );
      expect(plan).toMatchObject({ eligible: 0, skipped: 2, orphaned: 0 });
      expect(
        (await action('/trash/photos/purge', 'POST', { photoIds, snapshot: plan.snapshot })).status,
      ).toBe(409);
      expect((await action('/trash/photos/restore', 'POST', { photoIds })).status).toBe(200);
    } finally {
      await chmod(path, 0o700);
      await replaceSources([]);
    }
  },
);

it('purges a manually removed original without a scan only while its parent stays accessible', async () => {
  const path = await mkdtemp(join(scanRoot, 'manual-removal-'));
  const parent = join(path, 'album');
  const file = join(parent, 'original.png');
  const bytes = await sharp({ create: { width: 32, height: 27, channels: 3, background: '#a4e' } })
    .png()
    .toBuffer();
  const hash = createHash('md5').update(bytes).digest('hex');
  const where = { libraryId: 1, hash };
  await mkdir(parent);
  await writeFile(file, bytes);
  try {
    await replaceSources([{ path, enabled: true, exclusions: [] }]);
    await finish('scan', await request('/photos/scan', { method: 'POST' }));
    const { photoId } = await prisma.photoFile.findUniqueOrThrow({ where: { filePath: file } });
    const action = (url: string, body: object, method = 'POST') =>
      request(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ photoIds: [photoId], ...body }),
      });
    const preview = async () =>
      emptyTrashPreviewSchema.parse(await (await action('/trash/photos/purge-preview', {})).json());
    await rm(file);
    expect((await action('/photos', {}, 'DELETE')).status).toBe(200);
    const plan = await preview();
    expect(plan).toMatchObject({ eligible: 0, skipped: 0, orphaned: 1 });
    await rename(parent, `${parent}-offline`);
    expect(await preview()).toMatchObject({ skipped: 1, orphaned: 0 });
    expect((await action('/trash/photos/purge', { snapshot: plan.snapshot })).status).toBe(409);
    await mkdir(parent);
    expect((await action('/trash/photos/purge', { snapshot: plan.snapshot })).status).toBe(409);
    const renewed = await preview();
    await writeFile(file, bytes);
    expect((await action('/trash/photos/purge', { snapshot: renewed.snapshot })).status).toBe(409);
    expect(await readFile(file)).toEqual(bytes);
    await rm(file);
    const confirmed = await preview();
    const result = await action('/trash/photos/purge', { snapshot: confirmed.snapshot });
    expect(await result.json()).toEqual({ count: 1, taskId: null });
    expect(await prisma.photo.count({ where })).toBe(0);
    expect(await prisma.fileDeletion.count({ where })).toBe(0);
  } finally {
    await replaceSources([]);
    await prisma.photo.deleteMany({ where });
  }
});

it('clears orphaned records across batches but retains offline files and rejects stale confirmation', async () => {
  const now = new Date();
  const photos = Array.from({ length: 1001 }, (_, i) => ({
    photoId: `emp${String(i).padStart(5, '0')}`,
    hash: createHash('md5').update(`empty-${i}`).digest('hex'),
    ratio: 1,
    blurHash: '',
    timelineAt: now,
    timelineLocal: now,
    modifiedTime: now,
    trashedAt: now,
    trashedById: 1,
  }));
  const post = (path: string, body: object) =>
    request(`/trash/photos/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const preview = async () =>
    emptyTrashPreviewSchema.parse(await (await post('empty-preview', {})).json());
  const where = { libraryId: 1, hash: { in: photos.map((photo) => photo.hash) } };
  const path = await mkdtemp(join(scanRoot, 'empty-trash-'));
  const filePath = join(path, 'retained.jpg');
  expect(await prisma.photo.count({ where: { libraryId: 1, trashedAt: { not: null } } })).toBe(0);
  try {
    await prisma.photo.createMany({ data: photos.slice(0, 1000) });
    await writeFile(filePath, 'empty-0');
    const stamp = await lstat(filePath, { bigint: true });
    const source = await prisma.contentSource.create({ data: { path } });
    await prisma.photoFile.create({
      data: {
        sourceId: source.id,
        photoId: photos[0].photoId,
        fileName: 'retained.jpg',
        relativePath: 'retained.jpg',
        filePath,
        indexedSize: stamp.size,
        indexedMtimeNs: stamp.mtimeNs,
      },
    });
    const old = await preview();
    await rename(path, `${path}-offline`);
    await prisma.photo.create({ data: photos[1000] });
    expect((await post('empty', { snapshot: old.snapshot })).status).toBe(409);
    expect(await prisma.photo.count({ where })).toBe(1001);
    const plan = await preview();
    expect(plan).toMatchObject({ count: 1001, eligible: 0, skipped: 1, orphaned: 1000 });
    const result = await post('empty', { snapshot: plan.snapshot });
    expect(await result.json()).toEqual({ count: 1000, taskId: null });
    expect(await prisma.fileDeletion.count({ where })).toBe(0);
    expect(await prisma.photo.count({ where })).toBe(1);
    expect(await readFile(join(`${path}-offline`, 'retained.jpg'), 'utf8')).toBe('empty-0');
  } finally {
    await prisma.photo.deleteMany({ where });
    await prisma.contentSource.deleteMany({ where: { path } });
  }
});

it('shares cached previews across libraries but keeps photo URLs and file dates private', async () => {
  const bytes = await sharp({
    create: { width: 800, height: 450, channels: 3, background: '#4b7281' },
  })
    .png()
    .toBuffer();
  const assetId = createHash('sha256').update(bytes).digest('hex');
  const hash = createHash('md5').update(bytes).digest('hex');
  const switchTo = async (libraryId: number) => {
    const response = await request('/libraries/switch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ libraryId }),
    });
    expect(response.status).toBe(200);
  };
  const load = (libraryId: number) =>
    prisma.photo.findUniqueOrThrow({
      where: { libraryId_hash: { libraryId, hash } },
      include: { PhotoFile: true, Thumbnail: { orderBy: { type: 'asc' } } },
    });
  const scan = async (libraryId: number, modifiedTime: Date) => {
    const path = join(scanRoot, `shared-${libraryId}`);
    const filePath = join(path, 'copy.png');
    await mkdir(path);
    await writeFile(filePath, bytes);
    await utimes(filePath, modifiedTime, modifiedTime);
    await replaceSources([{ path, enabled: true, exclusions: [] }]);
    expect(await finish('scan', await request('/photos/scan', { method: 'POST' }))).toMatchObject({
      status: 'completed',
      success: 1,
    });
    const photo = await load(libraryId);
    expect(photo).toMatchObject({
      assetId,
      modifiedTime,
      timelineAt: modifiedTime,
      PhotoFile: [{ filePath }],
    });
    return photo;
  };
  const preview = (photoId: string) => request(`/photos/${photoId}/thumbnails?type=lg`);
  const summary = async () =>
    storageSummarySchema.parse(await (await request('/storage/summary')).json());
  const { id: other } = await prisma.library.create({
    data: { name: 'Shared bytes', Members: { create: { userId: 1, role: 'OWNER' } } },
  });
  try {
    const baseline = (await summary()).previews;
    await scan(1, new Date('2022-01-01T12:00:00Z'));
    expect(
      await finish('preview', await request('/photos/preview', { method: 'POST' })),
    ).toMatchObject({ status: 'completed', success: 1 });
    const first = await load(1);
    expect(first.timelineLocal).toEqual(new Date('2022-01-01T07:00:00Z'));
    expect(first.Thumbnail.map((t) => t.type)).toEqual(['lg', 'md', 'sm']);
    const previewBytes = first.Thumbnail.reduce((sum, t) => sum + t.size, 0);
    expect((await preview(first.photoId)).status).toBe(200);
    const files = first.Thumbnail.map((t) => join(mediaRoot, 'thumbnails', t.filePath));
    const stamps = () =>
      Promise.all(
        files.map(async (file) => {
          const { ino, mtimeNs } = await lstat(file, { bigint: true });
          return { ino, mtimeNs };
        }),
      );
    // Backdate the cache so even a same-tick in-place rewrite is observable.
    for (const file of files) await utimes(file, 1_600_000_000, 1_600_000_000);
    const before = await stamps();

    await switchTo(other);
    const second = await scan(other, new Date('2024-07-01T12:00:00Z'));
    expect(second.timelineLocal).toEqual(new Date('2024-07-01T08:00:00Z'));
    expect(second.photoId).not.toBe(first.photoId);
    expect(second.PhotoFile[0].id).not.toBe(first.PhotoFile[0].id);
    expect(second.Thumbnail).toMatchObject(
      first.Thumbnail.map(({ type, filePath }) => ({ type, filePath })),
    );
    expect(await stamps()).toEqual(before);
    expect(await summary()).toMatchObject({
      bytes: bytes.length,
      previews: {
        libraryLogicalBytes: previewBytes,
        installationLogicalBytes: baseline.installationLogicalBytes + 2 * previewBytes,
        installationIndexedBytes: baseline.installationIndexedBytes + previewBytes,
        installationSavedBytes: baseline.installationSavedBytes + previewBytes,
      },
    });
    expect((await preview(first.photoId)).status).toBe(404);
    expect((await preview(second.photoId)).status).toBe(200);

    await switchTo(1);
    expect((await preview(second.photoId)).status).toBe(404);
    await replaceSources([]);
    expect(await prisma.photo.count({ where: { assetId } })).toBe(1);
    expect(await prisma.mediaAsset.count({ where: { id: assetId } })).toBe(1);
    expect(await stamps()).toEqual(before);

    await switchTo(other);
    expect((await preview(second.photoId)).status).toBe(200);
    await replaceSources([]);
    expect(await prisma.photo.count({ where: { assetId } })).toBe(0);
    expect(await prisma.mediaAsset.count({ where: { id: assetId } })).toBe(0);
    for (const file of files) await expect(lstat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await switchTo(1);
    await replaceSources([]);
    await prisma.photo.deleteMany({ where: { libraryId: other } });
    await prisma.queueTask.deleteMany({ where: { libraryId: other } });
    await prisma.contentSource.deleteMany({ where: { libraryId: other } });
    await prisma.library.delete({ where: { id: other } });
    for (const id of [1, other])
      await rm(join(scanRoot, `shared-${id}`), { recursive: true, force: true });
  }
});
