import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { PrismaClient } from '@day-r/db';
import {
  albumDtoSchema,
  photoDetailDtoSchema,
  photoListDtoSchema,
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
const prisma = new PrismaClient({ adapter: new PrismaMariaDb(databaseUrl) });
const processes: ChildProcess[] = [];
const taskIds: string[] = [];
const albumIds: string[] = [];
let mediaRoot: string;
let scanRoot: string;
let baseUrl: string;
let logs = '';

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
  return fetch(`${baseUrl}/api/v1${path}`, {
    ...options,
    signal: AbortSignal.timeout(10_000),
  });
}

async function finish(path: 'scan' | 'upload' | 'metadata-refresh', response: Response) {
  expect(response.status).toBe(202);
  const accepted = taskAcceptedSchema.parse(await response.json());
  taskIds.push(accepted.taskId);
  return waitFor(async () => {
    const response = await request(
      `/photos/${path === 'metadata-refresh' ? 'tasks' : path}/${accepted.taskId}`,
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

it('refreshes exposure metadata without regenerating previews and preserves failures for retry', async () => {
  expect(
    (
      await request('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoDirs: [scanRoot] }),
      })
    ).status,
  ).toBe(200);
  const bytes = await sharp({
    create: { width: 70, height: 50, channels: 3, background: '#ffaa00' },
  })
    .jpeg()
    .withExif({
      IFD0: { Make: 'Metadata Test' },
      IFD2: { ExposureTime: '1/125', FNumber: '28/10' },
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
    where: { hash },
    include: { Exif: true, Thumbnail: true, PhotoFile: true },
  });
  expect(imported.Exif).toMatchObject({ exposureTime: 0.008, fNumber: 2.8, metadataVersion: 2 });
  const original = { fileSize: BigInt(bytes.length), width: 70, height: 50 };
  expect(imported).toMatchObject(original);
  const photoId = imported.photoId;
  await prisma.photo.update({
    where: { photoId },
    data: { rating: 4, fileSize: null, width: null, height: null },
  });
  await prisma.exif.update({
    where: { photoId },
    data: { exposureTime: null, fNumber: null, metadataVersion: 1 },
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
    exif: { exposureTime: 0.008, fNumber: 2.8 },
  });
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
      await prisma.setting.deleteMany({
        where: { key: 'photoDirs', value: { in: [JSON.stringify([scanRoot]), '[]'] } },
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
  await sharp({ create: { width: 80, height: 40, channels: 3, background: '#ff0000' } })
    .png()
    .toFile(original);
  const bytes = await readFile(original);
  const hash = createHash('md5').update(bytes).digest('hex');
  expect(
    (
      await request('/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoDirs: [scanRoot] }),
      })
    ).status,
  ).toBe(200);
  const scanned = await finish('scan', await request('/photos/scan', { method: 'POST' }));
  expect(scanned).toMatchObject({
    status: 'completed',
    total: 1,
    processed: 1,
    success: 1,
    failed: 0,
    skipped: 0,
  });
  const first = await prisma.photo.findUniqueOrThrow({
    where: { hash },
    include: { Thumbnail: true },
  });
  expect(first.Thumbnail).toHaveLength(3);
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
    where: { hash },
    include: { PhotoFile: true },
  });
  expect(saved.photoId).toBe(first.photoId);
  expect(saved.birthTime).toEqual(first.birthTime);
  expect(saved.PhotoFile).toHaveLength(2);
  expect(await prisma.albumPhoto.count({ where: { albumId: album.albumId } })).toBe(2);
  expect(
    (await prisma.album.findUniqueOrThrow({ where: { albumId: album.albumId } })).coverId,
  ).not.toBeNull();
  expect(await readdir(scanRoot)).toHaveLength(3);
  expect(await readdir(mediaRoot)).not.toContain('originals');
  expect(await readdir(join(mediaRoot, 'uploads'))).toEqual([]);

  const thumbnail = await request(`/photos/${first.photoId}/thumbnails?type=sm`);
  expect(thumbnail.status).toBe(200);
  expect(thumbnail.headers.get('content-type')).toBe('image/avif');
  expect((await sharp(Buffer.from(await thumbnail.arrayBuffer())).metadata()).compression).toBe('av1');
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
    total: 3,
    processed: 3,
    success: 0,
    failed: 1,
    skipped: 2,
  });

  const originals = await readdir(scanRoot);
  const originalBytes = await Promise.all(originals.map((name) => readFile(join(scanRoot, name))));
  const indexed = await prisma.photo.findMany({
    where: { PhotoFile: { some: { filePath: { startsWith: scanRoot + '/' } } } },
    include: { Thumbnail: true },
  });
  const removed = await request('/settings', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ photoDirs: [] }),
  });
  expect(removed.status).toBe(200);
  expect(await removed.json()).toEqual({ settings: { photoDirs: [] }, cleanupPending: 0 });
  expect(await prisma.photo.count({
    where: { photoId: { in: indexed.map((photo) => photo.photoId) } },
  })).toBe(0);
  expect((await prisma.album.findUniqueOrThrow({ where: { albumId: album.albumId } })).coverId).toBeNull();
  for (const photo of indexed) {
    for (const preview of photo.Thumbnail) {
      await expect(readFile(join(mediaRoot, 'thumbnails', preview.filePath)))
        .rejects.toMatchObject({ code: 'ENOENT' });
    }
  }
  expect(await readdir(scanRoot)).toEqual(originals);
  for (const [index, name] of originals.entries())
    expect(await readFile(join(scanRoot, name))).toEqual(originalBytes[index]);
});
