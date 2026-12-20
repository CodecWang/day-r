import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { SourceChangedError } from '@day-r/db';
import { StorageAccessError } from '@day-r/queue';

import { BadRequestError, NotFoundError } from '../http-errors.ts';
import { createMapPackages } from './map-packages.ts';

const root = resolve(`.maps-${randomUUID()}`);
const dir = join(root, 'maps');
const meta = {
  id: 'town',
  name: 'Town',
  version: '1',
  kind: 'tiles',
  bytes: 4,
  attribution: 'Test',
} as const;
const sha = (data: string) => createHash('sha256').update(data).digest('hex');
const entry = {
  ...meta,
  version: '2',
  sha256: sha('next'),
  url: 'https://maps.example/town.pmtiles',
};
const validate = async () => undefined;
async function* chunks() {
  yield Buffer.from('da');
  yield Buffer.from('ta');
}
async function catalog(...items: unknown[]) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'catalog.json'), JSON.stringify(items));
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true });
});

it('starts lazily, imports offline and persists independent tile and boundary selections', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  const maps = await createMapPackages(root, validate);
  const status = await maps.status();
  expect(status.catalogSource).toBe('builtin');
  expect(status.installed).toEqual([]);
  expect(status.catalog.map(({ id }) => id)).toEqual(
    expect.arrayContaining(['world-relief', 'japan', 'cn-310000', 'gb-chn', 'gb-jpn']),
  );
  await expect(readdir(root)).rejects.toMatchObject({ code: 'ENOENT' });
  await maps.importFile(meta, chunks());
  await maps.importFile({ ...meta, id: 'city' }, chunks());
  await maps.importFile({ ...meta, id: 'areas', kind: 'boundaries' }, chunks());
  expect(maps.installed().map((item) => item.active)).toEqual([true, false, true]);
  await expect(maps.importFile(meta, chunks())).rejects.toThrow(SourceChangedError);
  await expect(maps.select('areas')).rejects.toThrow(BadRequestError);
  await maps.select('city');
  await maps.close();

  const reopened = await createMapPackages(root, validate);
  expect(reopened.installed().map((item) => item.active)).toEqual([false, true, true]);
  expect(reopened.installed()[0]).toEqual({ ...meta, sha256: sha('data'), active: false });
  await reopened.select(null);
  expect(reopened.installed().map((item) => item.active)).toEqual([false, false, true]);
  const path = reopened.path('city');
  await reopened.remove('city');
  expect(() => reopened.path('city')).toThrow(NotFoundError);
  await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps an explicit empty allowlist offline instead of substituting defaults', async () => {
  await catalog();
  const maps = await createMapPackages(root, validate);
  expect(await maps.status()).toMatchObject({ catalogSource: 'custom', catalog: [] });
  await expect(maps.download('japan', 'a'.repeat(64))).rejects.toThrow(NotFoundError);
});

it('only follows the public GitHub release CDN for built-in downloads', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.redirect('https://other.example/file', 302))
    .mockResolvedValueOnce(
      Response.redirect('https://release-assets.githubusercontent.com/release?sig=temp', 302),
    )
    .mockResolvedValueOnce(new Response('incorrect bytes'));
  vi.stubGlobal('fetch', fetch);
  const maps = await createMapPackages(root, validate);
  const world = (await maps.status()).catalog.find((item) => item.id === 'world-relief')!;
  await maps.download(world.id, world.sha256, world);
  await vi.waitFor(() => expect(maps.progress()?.error).toBe('Unexpected release download host'));
  expect(fetch).toHaveBeenCalledTimes(1);
  await maps.download(world.id, world.sha256, world);
  await vi.waitFor(() => expect(maps.progress()?.error).toBe('Incomplete map package'));
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(maps.installed()).toEqual([]);
});

it('rejects invalid metadata, size mismatches and insufficient space before validation', async () => {
  const check = vi.fn<typeof validate>(validate);
  const maps = await createMapPackages(root, check);
  await expect(maps.importFile({ ...meta, id: '../bad' }, chunks())).rejects.toThrow(
    BadRequestError,
  );
  await expect(
    maps.importFile({ ...meta, bytes: Number.MAX_SAFE_INTEGER }, chunks()),
  ).rejects.toThrow(StorageAccessError);
  for (const bytes of [3, 5]) {
    await expect(maps.importFile({ ...meta, bytes }, chunks())).rejects.toThrow(BadRequestError);
    expect(maps.progress()).toBeNull();
  }
  expect(check).not.toHaveBeenCalled();
  expect(await readdir(dir)).toEqual([]);
});

it('rejects unsafe or ambiguous catalogs and stale consent without fetching', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  const maps = await createMapPackages(root, validate);
  await expect(maps.download(meta.id, entry.sha256)).rejects.toThrow(NotFoundError);
  for (const url of [
    'http://example.org',
    'https://u:p@example.org',
    `${entry.url}?key=a`,
    `${entry.url}#a`,
  ]) {
    await catalog({ ...entry, url });
    await expect(maps.status()).rejects.toThrow(StorageAccessError);
  }
  await catalog(entry, entry);
  await expect(maps.download(meta.id, entry.sha256)).rejects.toThrow(StorageAccessError);
  await catalog(entry);
  expect((await maps.status()).catalog).toEqual([entry]);
  for (const change of [{ bytes: 5 }, { url: 'https://other.example/file' }]) {
    await catalog({ ...entry, ...change });
    await expect(maps.download(meta.id, entry.sha256, entry)).rejects.toThrow(SourceChangedError);
  }
  await catalog({ ...entry, sha256: sha('changed') });
  await expect(maps.download(meta.id, entry.sha256)).rejects.toThrow(SourceChangedError);
  expect(fetch).not.toHaveBeenCalled();
});

it('preserves previous data on checksum and validation failures and retries atomically', async () => {
  await catalog(entry);
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockRejectedValueOnce(new Error('Unexpected network error'))
    .mockResolvedValueOnce(new Response('oops'))
    .mockImplementation(async () => new Response('next'));
  vi.stubGlobal('fetch', fetch);
  const check = vi.fn<typeof validate>(validate);
  const maps = await createMapPackages(root, check);
  await maps.importFile(meta, chunks());
  const oldPath = maps.path(meta.id);
  check.mockRejectedValueOnce(new BadRequestError('Bad tiles'));
  for (const error of ['Map installation failed', 'Map package checksum mismatch', 'Bad tiles']) {
    await maps.download(meta.id, entry.sha256, entry);
    await vi.waitFor(async () =>
      expect((await maps.status()).job).toMatchObject({ state: 'failed', error }),
    );
    expect(await readFile(maps.path(meta.id), 'utf8')).toBe('data');
    expect(await readdir(dir)).toHaveLength(3);
  }
  await maps.download(meta.id, entry.sha256);
  await vi.waitFor(async () => expect((await maps.status()).job).toBeUndefined());
  expect(fetch).toHaveBeenCalledWith(
    entry.url,
    expect.objectContaining({ redirect: 'error', credentials: 'omit' }),
  );
  expect(maps.installed()).toEqual([{ ...meta, version: '2', sha256: entry.sha256, active: true }]);
  expect(await readFile(maps.path(meta.id), 'utf8')).toBe('next');
  await expect(readFile(oldPath)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('reports progress, excludes overlapping mutations and aborts unfinished downloads', async () => {
  await catalog(entry);
  vi.stubGlobal(
    'fetch',
    async (_url: string, { signal }: { signal: AbortSignal }) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(Buffer.from('ne'));
            signal.addEventListener('abort', () => controller.error(signal.reason));
          },
        }),
      ),
  );
  const maps = await createMapPackages(root, validate);
  await maps.download(meta.id, entry.sha256);
  await vi.waitFor(async () =>
    expect((await maps.status()).job).toEqual({
      id: meta.id,
      received: 2,
      bytes: 4,
      state: 'downloading',
    }),
  );
  await expect(maps.select(null)).rejects.toThrow(SourceChangedError);
  await expect(maps.importFile(meta, chunks())).rejects.toThrow(SourceChangedError);
  maps.cancel();
  await vi.waitFor(async () => expect((await maps.status()).job).toBeUndefined());
  await maps.download(meta.id, entry.sha256);
  await maps.close();
  expect(await readdir(dir)).toEqual(['catalog.json']);
});
