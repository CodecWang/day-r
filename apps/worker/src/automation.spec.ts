import { EventEmitter } from 'node:events';
import { watch, type FSWatcher } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EXIF_METADATA_VERSION, type PrismaClient } from '@day-r/db';
import type { IngestionQueue } from '@day-r/queue';

import { startAutomation } from './automation.ts';

vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  watch: vi.fn<typeof watch>(),
}));
vi.mock('@day-r/queue', async (original) => ({
  ...(await original<typeof import('@day-r/queue')>()),
  resolveStorageDirectory: async () => '/photos',
  resolveDataDirectory: async () => '/photos/data',
}));

const hour = 3_600_000;
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const workers: ReturnType<typeof startAutomation>[] = [];

function setup(libraries = [1]) {
  const source = {
    id: 7,
    path: '/photos',
    revision: 1,
    enabled: true,
    lastScannedAt: null as Date | null,
    Exclusions: [{ relativePath: 'private' }],
  };
  const tasks = new Map<
    string,
    { libraryId: number; taskId: string; status: string; type: string; updatedAt: Date }
  >();
  const db = {
    library: { findMany: async () => libraries.map((id) => ({ id })) },
    contentSource: {
      findMany: async ({ where }: { where: { libraryId: number } }) =>
        source.enabled
          ? [where.libraryId === 1 ? source : { ...source, id: 8, path: '/more' }]
          : [],
    },
    queueTask: {
      findMany: async ({ where }: { where: { libraryId: number; updatedAt: { gt: Date } } }) =>
        [...tasks.values()].filter(
          (task) =>
            task.libraryId === where.libraryId &&
            task.status === 'pending' &&
            task.updatedAt > where.updatedAt.gt,
        ),
      findUnique: async ({ where }: { where: { taskId: string } }) => tasks.get(where.taskId),
      create: async ({ data }: { data: { libraryId: number; type: string; taskId: string } }) => {
        if (tasks.has(data.taskId))
          throw Object.assign(new Error('Already claimed'), { code: 'P2002' });
        tasks.set(data.taskId, { ...data, status: 'pending', updatedAt: new Date() });
      },
      update: vi.fn<PrismaClient['queueTask']['update']>(),
    },
    photo: {
      findFirst: vi.fn<() => Promise<{ id: number } | null>>().mockResolvedValue(null),
    },
  };
  const add = vi.fn<IngestionQueue['add']>().mockImplementation(async ({ taskId }) => ({
    jobId: taskId,
  }));
  const onError = vi.fn<(error: Error) => void>();
  function start() {
    const worker = startAutomation(
      db as unknown as PrismaClient,
      { storageDirs: ['/photos'], appDataRoot: '/photos/data' },
      { add, ready: vi.fn<IngestionQueue['ready']>(), close: vi.fn<IngestionQueue['close']>() },
      onError,
    );
    workers.push(worker);
    return worker;
  }
  function finish(status = 'completed') {
    for (const task of tasks.values()) {
      if (task.status !== 'pending') continue;
      task.status = status;
      task.updatedAt = new Date();
      if (task.type === 'scan' && status === 'completed') source.lastScannedAt = new Date();
    }
  }
  return { source, db, add, onError, start, finish };
}

describe('worker automation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('AUTO_SCAN_ENABLED', 'true');
    vi.stubEnv('AUTO_SCAN_WATCH', 'false');
    vi.stubEnv('AUTO_SCAN_INTERVAL_MS', undefined);
    vi.stubEnv('AUTO_SCAN_DEBOUNCE_MS', '5000');
    vi.stubEnv('AUTOMATION_POLL_MS', '1000');
    vi.stubEnv('AUTO_MAINTENANCE_ENABLED', 'false');
  });

  afterEach(async () => {
    await Promise.all(workers.splice(0).map((worker) => worker.close()));
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('discovers and schedules each library independently even with pending work', async () => {
    const { start, add } = setup([1, 2]);
    start();
    await tick(1000);
    expect(add.mock.calls.map(([job]) => job)).toMatchObject([
      { libraryId: 1, photoDirs: ['/photos'], sourceVersions: [{ id: 7 }] },
      { libraryId: 2, photoDirs: ['/more'], sourceVersions: [{ id: 8 }] },
    ]);
  });

  it('claims a startup catch-up once across workers and follows enabled revisions', async () => {
    const { source, add, start, finish, onError } = setup();
    source.lastScannedAt = new Date(Date.now() - 30_000);
    start();
    start();
    await tick();
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0][0]).toEqual({
      libraryId: 1,
      type: 'scan',
      taskId: expect.stringMatching(/^[\w-]{8}$/),
      sourceVersions: [{ id: 7, revision: 1 }],
      photoDirs: ['/photos'],
      automatic: true,
    });
    finish();
    source.enabled = false;
    await tick(1000);
    expect(add).toHaveBeenCalledTimes(1);
    source.enabled = true;
    source.revision++;
    await tick(1000);
    finish();
    source.revision++;
    await tick(1000);
    expect(add).toHaveBeenCalledTimes(3);
    expect(add.mock.calls[2][0].sourceVersions).toEqual([{ id: 7, revision: 3 }]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('keeps six-hour reconciliation when recursive watch is unavailable', async () => {
    vi.stubEnv('AUTO_SCAN_WATCH', 'true');
    vi.stubEnv('AUTOMATION_POLL_MS', String(hour));
    vi.mocked(watch).mockImplementationOnce(() => {
      throw new Error('Unsupported network mount');
    });
    const { start, add, finish, onError } = setup();
    start();
    await tick();
    finish();
    await tick(5 * hour);
    expect(add).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledTimes(1);
    await tick(hour);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('ignores excluded trees and coalesces writes, retaining changes during active scans', async () => {
    vi.stubEnv('AUTO_SCAN_WATCH', 'true');
    const watcher = Object.assign(new EventEmitter(), { close: vi.fn<() => void>() });
    vi.mocked(watch).mockReturnValueOnce(watcher as unknown as FSWatcher);
    const { start, add, finish } = setup();
    const worker = start();
    await tick();
    finish();
    const change = vi.mocked(watch).mock.calls[0].at(-1) as (
      event: 'change' | 'rename',
      path: string,
    ) => void;
    change('change', 'data/thumb.avif');
    change('rename', 'private/ignored.jpg');
    change('rename', '../elsewhere');
    await tick(6000);
    expect(add).toHaveBeenCalledTimes(1);
    change('change', 'private-backup/new.jpg');
    await tick(4000);
    change('change', 'private-backup/new.jpg');
    await tick(4000);
    expect(add).toHaveBeenCalledTimes(1);
    await tick(1000);
    change('rename', 'second.jpg');
    await tick(6000);
    expect(add).toHaveBeenCalledTimes(2);
    finish();
    await tick(1000);
    expect(add).toHaveBeenCalledTimes(3);
    await worker.close();
    expect(watcher.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('replays a lost queue submission with the original id rather than creating more work', async () => {
    const { start, add } = setup();
    start();
    await tick(299_000);
    expect(add).toHaveBeenCalledTimes(1);
    await tick(1000);
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls[1]).toEqual(add.mock.calls[0]);
  });

  it('reports an enqueue failure and closes the pending task record', async () => {
    const { db, start, add, onError } = setup();
    const error = new Error('Redis unavailable');
    add.mockRejectedValueOnce(error);
    start();
    await tick();
    expect(db.queueTask.update).toHaveBeenCalledWith({
      where: { libraryId: 1, taskId: add.mock.calls[0][0].taskId },
      data: expect.objectContaining({
        status: 'failed',
        errorCode: 'queue',
        updatedAt: expect.any(Date),
      }),
    });
    expect(onError).toHaveBeenCalledWith(error);
  });

  it('only backfills visible outdated versions and suppresses repeated failures across restarts', async () => {
    vi.stubEnv('AUTO_SCAN_ENABLED', 'false');
    vi.stubEnv('AUTO_MAINTENANCE_ENABLED', 'true');
    const { db, start, add, finish } = setup();
    const worker = start();
    await tick();
    expect(add).not.toHaveBeenCalled();
    const visible = {
      libraryId: 1,
      trashedAt: null,
      PhotoFile: {
        some: {
          OR: [
            expect.objectContaining({
              sourceId: 7,
              Source: { libraryId: 1, enabled: true, revision: 1 },
            }),
          ],
        },
      },
    };
    expect(db.photo.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ...visible, previewVersion: { lt: 1 } },
      }),
    );
    expect(db.photo.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          ...visible,
          OR: [{ Exif: null }, { Exif: { metadataVersion: { lt: EXIF_METADATA_VERSION } } }],
        },
      }),
    );
    db.photo.findFirst.mockResolvedValue({ id: 42 });
    await tick(60_000);
    expect(add.mock.calls.map(([job]) => job.type)).toEqual(['preview', 'metadata-refresh']);
    finish('partial');
    await worker.close();
    start();
    await tick(60_000);
    expect(add).toHaveBeenCalledTimes(2);
    db.photo.findFirst.mockResolvedValue({ id: 43 });
    await tick(60_000);
    expect(add).toHaveBeenCalledTimes(4);
  });
});
