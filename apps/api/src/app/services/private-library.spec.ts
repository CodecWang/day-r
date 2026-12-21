import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  statfs,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { withMember, type PrismaClient } from '@day-r/db';
import {
  PRIVATE_DIRECTORY,
  PRIVATE_MARKER,
  PRIVATE_MARKER_CONTENT,
  StorageAccessError,
  type StorageConfig,
} from '@day-r/queue';

import {
  createPrivateLibrary,
  setDefaultRoot,
  storageLocations,
  validateManagedPath,
} from './private-library.ts';
import { createStorageService } from './storage.ts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return { ...fs, statfs: vi.fn<typeof fs.statfs>(fs.statfs) };
});

let root: string;
let config: StorageConfig;
let photos: string;
let parent: string;
const member = { userId: 3, libraryId: 8, role: 'OWNER' as const, systemAdmin: false };

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(process.cwd(), '.day-r-private-')));
  photos = join(root, 'photos');
  parent = join(photos, PRIVATE_DIRECTORY);
  config = { appDataRoot: join(root, 'data'), storageDirs: [photos] };
  await mkdir(photos);
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function fixture(systemAdmin = false) {
  let selected: string | null = null;
  const sources: { path: string; Library: { managedPath: string | null } }[] = [];
  const tx = {
    $executeRaw: vi.fn<() => Promise<number>>().mockResolvedValue(1),
    user: { findUnique: async () => ({ systemAdmin }) },
    storageSettings: {
      findUnique: async () => ({ defaultRoot: selected }),
      upsert: async ({ update }: { update: { defaultRoot: string } }) => {
        selected = update.defaultRoot;
      },
    },
    retainedLibrary: { findUnique: vi.fn<() => Promise<object | null>>().mockResolvedValue(null) },
    library: {
      findUnique: async () => null,
      create: vi
        .fn<(query: { data: { managedPath: string | null } }) => Promise<{ id: number }>>()
        .mockResolvedValue({ id: member.libraryId }),
    },
    contentSource: { findMany: async () => sources },
  };
  const db = {
    ...tx,
    $transaction: (work: (client: typeof tx) => Promise<number>) => work(tx),
  } as unknown as PrismaClient;
  const provision = (options?: { root?: string; paths?: string[] }) =>
    createPrivateLibrary(db, member.userId, '../旅行: 2026', config, options);
  const managed = () => tx.library.create.mock.calls.at(-1)![0].data.managedPath!;
  return { tx, db, sources, provision, managed };
}

it('creates a managed source and owner even when all deployment roots are allocated', async () => {
  const { tx, provision, managed, sources } = fixture();
  sources.push({ path: photos, Library: { managedPath: null } });
  tx.retainedLibrary.findUnique.mockResolvedValueOnce({ id: 7 });
  expect(await provision()).toBe(member.libraryId);
  expect(tx.retainedLibrary.findUnique).toHaveBeenCalledTimes(2);
  const path = managed();
  expect(dirname(path)).toBe(parent);
  expect(basename(path)).toMatch(/^旅行- 2026-[0-9a-f]{8}$/);
  expect(tx.library.create).toHaveBeenCalledWith(
    expect.objectContaining({
      data: {
        name: '../旅行: 2026',
        managedPath: path,
        Members: { create: { userId: 3, role: 'OWNER' } },
        Sources: { create: [{ path, enabled: true }] },
      },
    }),
  );
  await validateManagedPath(config, path);
  await provision();
  expect(managed()).not.toEqual(path);
  expect(await readdir(path)).toEqual([]);
  expect(await readdir(root)).toEqual(['photos']);
});

it('only removes its own empty directory on failure', async () => {
  const { tx, provision, managed } = fixture();
  tx.library.create.mockRejectedValueOnce(new Error('failed'));
  await expect(provision()).rejects.toThrow('failed');
  expect(await readdir(photos)).toEqual([]);
  tx.library.create.mockImplementationOnce(async () => {
    await writeFile(join(managed(), 'original'), 'keep');
    throw new Error('failed');
  });
  await expect(provision()).rejects.toThrow('failed');
  expect(await readdir(managed())).toEqual(['original']);
  await validateManagedPath(config, managed());
});

it('refuses unmarked directories, forged marker links, and symlinked managed parents', async () => {
  const { provision } = fixture();
  await mkdir(parent);
  await expect(provision()).rejects.toMatchObject({ code: 'RESERVED_DIRECTORY' });
  expect(await readdir(parent)).toEqual([]);
  await writeFile(join(root, 'marker'), PRIVATE_MARKER_CONTENT);
  await symlink(join(root, 'marker'), join(parent, PRIVATE_MARKER));
  await expect(provision()).rejects.toMatchObject({ code: 'RESERVED_DIRECTORY' });
  await rm(parent, { recursive: true });
  await mkdir(config.appDataRoot);
  await symlink(config.appDataRoot, parent);
  await expect(provision()).rejects.toMatchObject({ code: 'RESERVED_DIRECTORY' });
  expect(await readdir(config.appDataRoot)).toEqual([]);
});

it('requires a choice for multiple writable roots and never falls back from a saved default', async () => {
  const { db, provision, managed } = fixture(true);
  const other = join(root, 'disk');
  config.storageDirs.push(other);
  config.displayRoots = { [other]: '/host/disk' };
  await provision();
  expect(dirname(managed())).toBe(parent);
  await mkdir(other);
  await expect(provision()).rejects.toMatchObject({ code: 'DEFAULT_ROOT_REQUIRED' });
  await setDefaultRoot(db, config, other);
  await provision();
  expect(dirname(managed())).toBe(join(other, PRIVATE_DIRECTORY));
  await rm(other, { recursive: true });
  await expect(provision()).rejects.toMatchObject({ code: 'ROOT_UNAVAILABLE' });
  const report = await storageLocations(db, config);
  expect(report.defaultRoot).toBe(other);
  expect(report.roots[0].freeBytes).toBeGreaterThan(0);
  expect(report.roots[1]).toEqual({
    path: other,
    displayPath: '/host/disk',
    writable: false,
    available: false,
    freeBytes: null,
  });
  config.storageDirs.pop();
  await expect(provision()).rejects.toMatchObject({ code: 'ROOT_UNAVAILABLE' });
  await provision({ root: photos });
  expect(dirname(managed())).toBe(parent);
  expect((await storageLocations(db, config)).defaultRoot).toBe(other);
});

it('rejects full, read-only or offline storage without creating a fallback directory', async () => {
  const { db, provision } = fixture();
  vi.mocked(statfs).mockResolvedValueOnce({ ...(await statfs(photos)), bavail: 0 });
  await expect(setDefaultRoot(db, config, photos)).rejects.toMatchObject({ code: 'ROOT_FULL' });
  await chmod(photos, 0o555);
  expect((await storageLocations(db, config)).roots[0]).toMatchObject({
    available: true,
    writable: false,
  });
  await expect(setDefaultRoot(db, config, photos)).rejects.toMatchObject({
    code: 'ROOT_UNAVAILABLE',
  });
  await chmod(photos, 0o755);
  await rm(photos, { recursive: true });
  await expect(provision()).rejects.toMatchObject({ code: 'NO_WRITABLE_ROOT' });
  expect(await readdir(root)).toEqual([]);
});

it('requires a system administrator for external paths or a managed root override', async () => {
  const { provision } = fixture();
  await expect(provision({ root: photos })).rejects.toThrow(StorageAccessError);
  await expect(provision({ paths: [photos] })).rejects.toThrow(StorageAccessError);
  expect(await readdir(photos)).toEqual([]);
});

it('allows an external root over managed storage, but rejects overlaps and unsafe paths', async () => {
  const { tx, provision, managed, sources } = fixture(true);
  await provision();
  const path = managed();
  sources.push({ path, Library: { managedPath: path } });
  await provision({ paths: [photos] });
  expect(tx.library.create).toHaveBeenLastCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({
        managedPath: null,
        Sources: { create: [{ path: photos, enabled: true }] },
      }),
    }),
  );
  const child = join(photos, 'child');
  const link = join(photos, 'link');
  const trash = join(photos, '.dayr-trash');
  await mkdir(child);
  await mkdir(trash);
  await symlink(child, link);
  config.appDataRoot = join(photos, 'data');
  await mkdir(config.appDataRoot);
  for (const paths of [
    [],
    Array(101).fill(child),
    [link],
    [trash],
    [path],
    [root],
    [config.appDataRoot],
  ]) {
    await expect(provision({ paths })).rejects.toThrow(StorageAccessError);
  }
  await expect(provision({ paths: [child, photos] })).rejects.toMatchObject({ code: 'CONFLICT' });
  sources.push({ path: child, Library: { managedPath: null } });
  await expect(provision({ paths: [photos] })).rejects.toMatchObject({ code: 'SOURCE_IN_USE' });
  await expect(provision({ paths: [child] })).rejects.toMatchObject({ code: 'SOURCE_IN_USE' });
});

it('rejects managed recovery with aliases, invalid layout, or a missing ownership marker', async () => {
  const { provision, managed } = fixture();
  await provision();
  const path = managed();
  const alias = join(parent, 'alias-abcdef12');
  await symlink(path, alias);
  for (const invalid of [alias, path + '/', parent, photos]) {
    await expect(validateManagedPath(config, invalid)).rejects.toThrow(StorageAccessError);
  }
  await rm(join(parent, PRIVATE_MARKER));
  await expect(validateManagedPath(config, path)).rejects.toThrow(StorageAccessError);
});

it('limits browsing, creation, scans and uploads to the current managed directory', async () => {
  const { provision, managed } = fixture();
  await provision();
  const path = managed();
  const other = join(parent, 'other-abcdef12');
  await mkdir(other);
  await mkdir(join(path, 'ignored'));
  const service = createStorageService(config, {
    sources: async () => [
      {
        path,
        id: 1,
        enabled: true,
        revision: 1,
        lastScannedAt: null,
        lastScannedRevision: null,
        exclusions: ['ignored'],
      },
    ],
  });
  await withMember({ ...member, managedPath: path }, async () => {
    expect(await service.roots()).toEqual({ roots: [{ path }] });
    expect(await service.browse(path)).toMatchObject({ parent: null, directories: [] });
    const child = join(path, 'trip');
    expect(await service.createDirectory(path, 'trip')).toEqual({ path: child });
    expect(await service.uploadTarget(child, [path])).toBe(child);
    expect(await service.validatePhotoDirs([path])).toEqual([path]);
    for (const forbidden of [
      config.appDataRoot,
      config.storageDirs[0],
      join(path, 'ignored'),
      other,
    ]) {
      await expect(service.browse(forbidden)).rejects.toThrow(StorageAccessError);
      await expect(service.createDirectory(forbidden, 'trip')).rejects.toThrow(StorageAccessError);
    }
    await expect(service.uploadTarget(other, [other])).rejects.toThrow(StorageAccessError);
    await expect(service.validatePhotoDirs([other])).rejects.toThrow(StorageAccessError);
  });
  await withMember({ ...member, systemAdmin: true, managedPath: path }, async () => {
    expect(await service.roots()).toEqual({ roots: [{ path: config.storageDirs[0] }] });
    await expect(service.browse(other)).rejects.toThrow(StorageAccessError);
    await expect(service.source(other)).rejects.toThrow(StorageAccessError);
    await expect(service.source(path)).rejects.toThrow(StorageAccessError);
  });
});
