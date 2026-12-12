import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanupResources, type CleanupStore } from './cleanup.js';

describe('synchronous resource cleanup', () => {
  let directory: string;
  const warn = vi.fn<(error: unknown, message: string) => void>();
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'day-r-cleanup-'));
    await mkdir(join(directory, 'thumbnails'));
    await mkdir(join(directory, 'uploads'));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  function store(
    entries: { id: number; kind: string; filePath: string }[],
    protectedPaths: string[] = [],
  ) {
    const records = [...entries];
    const result: CleanupStore = {
      exclusive: async (work) => work(),
      pending: async () => [...records],
      referenced: async (_kind, path) => protectedPaths.includes(path),
      completeDeletion: async (id) => {
        records.splice(
          records.findIndex((entry) => entry.id === id),
          1,
        );
      },
    };
    return result;
  }

  it('removes only unreferenced generated files and preserves active uploads', async () => {
    await writeFile(join(directory, 'thumbnails', 'old.avif'), 'old');
    await writeFile(join(directory, 'thumbnails', 'live.avif'), 'live');
    await mkdir(join(directory, 'uploads', 'task0001'));
    await writeFile(join(directory, 'uploads', 'task0001', 'original.jpg'), 'only copy');
    const repository = store(
      [
        { id: 1, kind: 'thumbnail', filePath: 'old.avif' },
        { id: 2, kind: 'thumbnail', filePath: 'live.avif' },
        { id: 3, kind: 'upload', filePath: 'task0001' },
      ],
      ['live.avif', 'task0001'],
    );
    expect(await cleanupResources(repository, directory, warn)).toBe(1);
    await expect(readFile(join(directory, 'thumbnails', 'old.avif'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(await readFile(join(directory, 'thumbnails', 'live.avif'), 'utf8')).toBe('live');
    expect(await readFile(join(directory, 'uploads', 'task0001', 'original.jpg'), 'utf8')).toBe(
      'only copy',
    );
    expect(await repository.pending()).toEqual([{ id: 3, kind: 'upload', filePath: 'task0001' }]);
  });

  it('retains failed cleanup paths for a later attempt in the same process', async () => {
    const file = join(directory, 'thumbnails', 'blocked.avif');
    await mkdir(file);
    const repository = store([{ id: 1, kind: 'thumbnail', filePath: 'blocked.avif' }]);
    expect(await cleanupResources(repository, directory, warn)).toBe(1);
    expect(warn).toHaveBeenCalledOnce();
    expect(await repository.pending()).toHaveLength(1);
    await rm(file, { recursive: true });
    await writeFile(file, 'can now be removed');
    expect(await cleanupResources(repository, directory, warn)).toBe(0);
    expect(await repository.pending()).toEqual([]);
  });

  it('rejects traversal and symlink directories without touching originals', async () => {
    const originals = join(directory, 'originals');
    await mkdir(originals);
    await writeFile(join(originals, 'photo.jpg'), 'original');
    await symlink(originals, join(directory, 'thumbnails', 'link'));
    const repository = store([
      { id: 1, kind: 'thumbnail', filePath: '../originals/photo.jpg' },
      { id: 2, kind: 'thumbnail', filePath: 'link/photo.jpg' },
      { id: 3, kind: 'upload', filePath: '.' },
    ]);
    expect(await cleanupResources(repository, directory, warn)).toBe(3);
    expect(await readFile(join(originals, 'photo.jpg'), 'utf8')).toBe('original');
    expect(await repository.pending()).toHaveLength(3);
  });

  it('does not interpret an unavailable cache root as a successfully deleted file', async () => {
    await rm(join(directory, 'thumbnails'), { recursive: true });
    const repository = store([{ id: 1, kind: 'thumbnail', filePath: 'old.avif' }]);
    expect(await cleanupResources(repository, directory, warn)).toBe(1);
    expect(await repository.pending()).toHaveLength(1);
    await mkdir(join(directory, 'thumbnails'));
    expect(await cleanupResources(repository, directory, warn)).toBe(0);
    expect(await repository.pending()).toEqual([]);
  });
});
