import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, statfs, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { z } from 'zod';

import { SourceChangedError } from '@day-r/db';
import type { MapPackages } from '@day-r/dto';
import { StorageAccessError } from '@day-r/queue';

import { BadRequestError, NotFoundError } from '../http-errors.ts';
import { builtInCatalog } from './map-catalog.ts';

const packageId = z.string().regex(/^[a-z0-9-]{1,64}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().trim().min(1);
const metadata = z.strictObject({
  id: packageId,
  name: text.max(100),
  kind: z.enum(['tiles', 'boundaries']),
  version: text.max(64),
  bytes: z.int().positive(),
  attribution: text.max(500),
});
const publicUrl = z.url({ protocol: /^https$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !/[?#]/.test(value);
});
const catalogEntry = metadata.extend({ sha256: digest, url: publicUrl });
const installedEntry = metadata.extend({
  sha256: digest,
  active: z.boolean(),
  layerSizes: z.array(z.int().positive()).min(2).max(3).optional(),
});
type Metadata = z.infer<typeof metadata>;
export type Installed = z.infer<typeof installedEntry>;
type Job = {
  id: string;
  received: number;
  bytes: number;
  state: 'downloading' | 'validating' | 'failed';
  error?: string;
};

function missing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function readList<T extends { id: string }>(
  file: string,
  schema: z.ZodType<T[]>,
  fallback: T[] = [],
) {
  try {
    const entries = schema.parse(JSON.parse(await readFile(file, 'utf8')));
    if (new Set(entries.map(({ id }) => id)).size === entries.length) return entries;
  } catch (error) {
    if (missing(error)) return fallback;
  }
  throw new StorageAccessError('unavailable', 'Invalid or unreadable map package list');
}

async function freeSpace(directory: string): Promise<number> {
  try {
    const { bavail, bsize } = await statfs(directory);
    return bavail * bsize;
  } catch (error) {
    const parent = dirname(directory);
    if (missing(error) && directory !== parent) return freeSpace(parent);
    throw new StorageAccessError('unavailable', 'Cannot check map storage space');
  }
}

function filename(entry: Installed) {
  return `package-${entry.id}.${entry.sha256}`;
}

async function discard(path: string) {
  // A committed manifest is authoritative; retry orphan cleanup on startup.
  await rm(path, { force: true }).catch((error: unknown) =>
    console.warn('Failed to clean up map package file; will retry on startup', path, error),
  );
}

async function* downloadBody(url: string, signal: AbortSignal, github: boolean) {
  const options = { signal, redirect: 'error', credentials: 'omit' } as const;
  let response = await fetch(url, { ...options, redirect: github ? 'manual' : 'error' });
  if (github && response.status === 302) {
    await response.body?.cancel();
    const target = URL.parse(response.headers.get('location') ?? '');
    if (
      target?.origin !== 'https://release-assets.githubusercontent.com' ||
      target.username ||
      target.password
    )
      throw new BadRequestError('Unexpected release download host');
    response = await fetch(target, options);
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new BadRequestError(`Map download failed (HTTP ${response.status})`);
  }
  yield* response.body;
}

async function* downloadLayers(layers: { url: string; bytes: number }[], signal: AbortSignal) {
  for (const { url, bytes } of layers) {
    let received = 0;
    for await (const chunk of downloadBody(url, signal, false)) {
      received += chunk.byteLength;
      if (received > bytes) throw new BadRequestError('Oversized map layer');
      yield chunk;
    }
    if (received !== bytes) throw new BadRequestError('Incomplete map layer');
  }
}

export async function createMapPackages(
  root: string,
  validate: (path: string, kind: Metadata['kind'], layerSizes?: number[]) => Promise<void>,
) {
  const directory = resolve(root, 'maps');
  const manifest = join(directory, 'installed.json');
  const catalog = (): Promise<MapPackages['catalog']> =>
    readList(join(directory, 'catalog.json'), z.array(catalogEntry), builtInCatalog);
  let entries = await readList(
    manifest,
    z
      .array(installedEntry)
      .refine(
        (items) =>
          items.every((item) => item.kind === 'tiles' || item.active) &&
          items.filter((item) => item.kind === 'tiles' && item.active).length <= 1,
      ),
  );
  const live = new Set(entries.map(filename));
  const files = await readdir(directory).catch((error) => {
    if (missing(error)) return [];
    throw error;
  });
  for (const file of files) {
    if (
      /^package-(?:[0-9a-f-]{36}\.part|[a-z0-9-]{1,64}\.[0-9a-f]{64})$/.test(file) &&
      !live.has(file)
    )
      await discard(join(directory, file));
  }

  let job: Job | undefined;
  let controller: AbortController | undefined;
  let mutation: Promise<void> | undefined;
  let background: Promise<void> | undefined;
  let closed = false;

  function installed() {
    return entries.map((entry) => ({ ...entry }));
  }

  function find(id: string) {
    if (!packageId.safeParse(id).success) throw new BadRequestError('Invalid map package ID');
    const entry = entries.find((item) => item.id === id);
    if (!entry) throw new NotFoundError('Map package');
    return entry;
  }

  async function mutate(action: () => Promise<void>) {
    if (closed || mutation || background) throw new SourceChangedError('Map storage is busy');
    mutation = action();
    try {
      await mutation;
    } finally {
      mutation = undefined;
    }
  }

  function stagingPath() {
    return join(directory, `package-${randomUUID()}.part`);
  }

  async function commit(next: Installed[], signal?: AbortSignal) {
    const temp = stagingPath();
    try {
      await writeFile(temp, JSON.stringify(next), { flag: 'wx', flush: true });
      signal?.throwIfAborted();
      await rename(temp, manifest);
      entries = next;
    } finally {
      await discard(temp);
    }
  }

  async function prepare(meta: Metadata) {
    if (entries.some((item) => item.id === meta.id && item.kind !== meta.kind))
      throw new SourceChangedError('Map package kind cannot change');
    if ((await freeSpace(directory)) < meta.bytes)
      throw new StorageAccessError('unavailable', 'Insufficient space for map package');
    await mkdir(directory, { recursive: true });
    if (closed) throw new SourceChangedError('Map storage is closed');
  }

  async function install(
    meta: Metadata,
    source: (signal: AbortSignal) => AsyncIterable<Uint8Array>,
    expected?: string,
    layerSizes?: number[],
  ) {
    controller = new AbortController();
    const { signal } = controller;
    const progress: Job = { id: meta.id, bytes: meta.bytes, received: 0, state: 'downloading' };
    job = progress;
    const temp = stagingPath();
    const previous = entries.find((item) => item.id === meta.id);
    let staged: string | undefined;
    try {
      const hash = createHash('sha256');
      const handle = await open(temp, 'wx');
      try {
        signal.throwIfAborted();
        for await (const chunk of source(signal)) {
          signal.throwIfAborted();
          if (chunk.byteLength > meta.bytes - progress.received)
            throw new BadRequestError('Map package exceeds declared size');
          hash.update(chunk);
          await handle.writeFile(chunk);
          progress.received += chunk.byteLength;
        }
        signal.throwIfAborted();
        if (progress.received !== meta.bytes) throw new BadRequestError('Incomplete map package');
        await handle.sync();
      } finally {
        await handle.close();
      }
      const sha256 = hash.digest('hex');
      if (expected && sha256 !== expected)
        throw new BadRequestError('Map package checksum mismatch');
      progress.state = 'validating';
      await validate(temp, meta.kind, layerSizes);
      signal.throwIfAborted();
      const active =
        previous?.active ??
        (meta.kind === 'boundaries' || !entries.some((item) => item.kind === 'tiles'));
      const entry = { ...meta, sha256, active, ...(layerSizes && { layerSizes }) };
      const target = join(directory, filename(entry));
      await rename(temp, target);
      if (previous?.sha256 !== sha256) staged = target;
      await commit([...entries.filter((item) => item !== previous), entry], signal);
      if (previous && staged) await discard(join(directory, filename(previous)));
      job = undefined;
    } catch (error) {
      await discard(staged ?? temp);
      if (signal.aborted) {
        job = undefined;
        if (expected) return;
        throw new BadRequestError('Map installation cancelled');
      }
      progress.state = 'failed';
      progress.error = error instanceof BadRequestError ? error.message : 'Map installation failed';
      // Imports have a waiting caller; downloads report failure through status().
      if (!expected) throw error;
    } finally {
      controller = undefined;
    }
  }

  return {
    installed,
    progress: () => (job ? { ...job } : null),
    path: (id: string) => join(directory, filename(find(id))),
    async status(): Promise<MapPackages> {
      const [available, freeBytes] = await Promise.all([catalog(), freeSpace(directory)]);
      return {
        catalogSource: available === builtInCatalog ? 'builtin' : 'custom',
        catalog: available,
        installed: installed(),
        freeBytes,
        ...(job && { job: { ...job } }),
      };
    },
    download(id: string, sha256: string, expected?: { url: string; bytes: number }) {
      return mutate(async () => {
        if (!packageId.safeParse(id).success || !digest.safeParse(sha256).success)
          throw new BadRequestError('Invalid map download request');
        const available = await catalog();
        const entry = available.find((item) => item.id === id);
        if (!entry) throw new NotFoundError('Map catalog entry');
        const { url, sha256: checksum, layers, ...meta } = entry;
        if (
          checksum !== sha256 ||
          (expected && (url !== expected.url || meta.bytes !== expected.bytes))
        )
          throw new SourceChangedError('Map catalog changed; confirm again');
        await prepare(meta);
        const github = available === builtInCatalog && new URL(url).hostname === 'github.com';
        background = install(
          meta,
          (signal) => (layers ? downloadLayers(layers, signal) : downloadBody(url, signal, github)),
          sha256,
          layers?.map(({ bytes }) => bytes),
        ).finally(() => {
          background = undefined;
        });
      });
    },
    importFile(meta: Metadata, stream: AsyncIterable<Uint8Array>) {
      return mutate(async () => {
        const parsed = metadata.safeParse(meta);
        if (!parsed.success) throw new BadRequestError('Invalid map package metadata');
        if (entries.some((item) => item.id === parsed.data.id))
          throw new SourceChangedError('Map package already installed; choose another ID');
        await prepare(parsed.data);
        await install(parsed.data, () => stream);
      });
    },
    cancel() {
      controller?.abort();
    },
    select(id: string | null) {
      return mutate(async () => {
        if (id !== null && find(id).kind !== 'tiles')
          throw new BadRequestError('Select a tile package');
        if (!entries.length) return;
        await commit(
          entries.map((item) => ({
            ...item,
            active: item.kind === 'boundaries' || item.id === id,
          })),
        );
      });
    },
    remove(id: string) {
      return mutate(async () => {
        const entry = find(id);
        await commit(entries.filter((item) => item !== entry));
        await discard(join(directory, filename(entry)));
      });
    },
    async close() {
      closed = true;
      controller?.abort();
      await Promise.allSettled([mutation, background]);
    },
  };
}
