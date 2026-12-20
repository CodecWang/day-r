import { createHash } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import { resolve } from 'node:path';

import { z } from 'zod';

import {
  createQueueTaskDao,
  EXIF_METADATA_VERSION,
  fileScope,
  libraryId,
  readSources,
  withLibrary,
  type PrismaClient,
  type SourceRecord,
} from '@day-r/db';
import {
  containsPath,
  libraryStorage,
  resolveDataDirectory,
  resolveStorageDirectory,
  type IngestionQueue,
  type StorageConfig,
} from '@day-r/queue';

import { eligible } from './files.ts';
import { outdatedPreviews, PREVIEW_VERSION } from './repository.ts';

const hour = 3_600_000;
const recoveryDelay = 5 * 60_000;
const duration = z.coerce.number().int().positive().max(2_147_483_647);
const settings = z.object({
  AUTO_SCAN_ENABLED: z.stringbool().default(true),
  AUTO_SCAN_INTERVAL_MS: duration.default(6 * hour),
  AUTO_SCAN_WATCH: z.stringbool().default(false),
  AUTO_SCAN_DEBOUNCE_MS: duration.default(5000),
  AUTOMATION_POLL_MS: duration.default(5000),
  AUTO_MAINTENANCE_ENABLED: z.stringbool().default(true),
});

interface Schedule {
  libraryId: number;
  revision: number;
  scanned: number;
  next: number;
  trigger: 'startup' | 'scheduled' | 'source-change' | 'retry';
  recovery?: number;
  changed?: number;
  watcher?: FSWatcher;
}

export function startAutomation(
  db: PrismaClient,
  storage: StorageConfig,
  queue: IngestionQueue,
  onError: (error: Error) => void,
) {
  const config = settings.parse(process.env);
  const schedules = new Map<number, Schedule>();
  const tasks = createQueueTaskDao(db);
  const interval = config.AUTO_SCAN_INTERVAL_MS;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  const maintenanceAt = new Map<number, number>();

  function report(error: unknown) {
    onError(error instanceof Error ? error : new Error(String(error)));
  }

  async function subscribe(source: SourceRecord, state: Schedule) {
    const scoped = libraryStorage(storage, source.managed ? source.path : null);
    const path = await resolveStorageDirectory(scoped, source.path);
    const data = await resolveDataDirectory(storage);
    if (closed) return;
    const root = { ...source, path };
    const watcher = watch(path, { recursive: true }, (_, filename) => {
      const target = resolve(path, filename ?? '');
      if (!eligible(root, target) || containsPath(data, target)) return;
      // Wait for a quiet window; the processor verifies file stability before publication.
      state.changed = Date.now();
    });
    state.watcher = watcher;
    watcher.on('error', (error) => {
      watcher.close();
      report(error);
    });
  }

  async function submit(
    sources: SourceRecord[],
    work:
      | { type: 'scan'; state: Schedule; settled: boolean }
      | { type: 'preview' | 'metadata-refresh'; generation: string },
  ) {
    const { type } = work;
    const generation = work.type === 'scan' ? work.state.scanned : work.generation;
    const sourceVersions = sources.map(({ id, revision }) => ({ id, revision }));
    const photoDirs = sources.map(({ path }) => path);
    // QueueTask.taskId is unique and BullMQ uses the same jobId. A lost enqueue
    // can therefore be replayed without starting another copy of a live job.
    const id = (retry: number) =>
      createHash('sha256')
        .update(JSON.stringify([libraryId(), type, sourceVersions, generation, retry]))
        .digest('base64url')
        .slice(0, 8);
    const key = id(0);
    let taskId = key;
    let task: Awaited<ReturnType<typeof tasks.findByTaskId>>;
    if (work.type === 'scan') {
      const { state, settled } = work;
      // Each source revision and successful scan defines a generation. A retry
      // must cool down from its latest attempt, not the first failure.
      const [latest] = await tasks.list({
        // Pre-upgrade tasks only have the deterministic first task ID.
        where: { type: 'scan', OR: [{ autoScanKey: key }, { taskId: key }] },
        orderBy: { id: 'desc' },
        take: 1,
      });
      task = latest ?? null;
      if (task && !['pending', 'running'].includes(task.status)) {
        state.next = task.updatedAt.getTime() + interval;
        state.trigger = 'retry';
        if (Date.now() < state.next) return false;
        taskId = id(task.id);
        task = null;
      } else if (task) {
        taskId = task.taskId;
      } else if (!settled && Date.now() < state.next) {
        return false;
      }
    } else {
      task = await tasks.findByTaskId(taskId);
      if (task && !['pending', 'running'].includes(task.status)) {
        const cooldown = 24 * hour;
        const elapsed = Date.now() - task.updatedAt.getTime();
        if (elapsed < cooldown) return false;
        taskId = id(Math.floor(elapsed / cooldown));
        task = await tasks.findByTaskId(taskId);
      }
    }
    if (closed) return false;
    if (task) {
      if (
        task.taskId !== taskId ||
        task.type !== type ||
        !['pending', 'running'].includes(task.status) ||
        Date.now() - task.updatedAt.getTime() < recoveryDelay
      )
        return ['pending', 'running'].includes(task.status);
    } else {
      try {
        await tasks.create({
          taskId,
          type,
          ...(work.type === 'scan' && {
            autoScanKey: key,
            scanTrigger:
              work.settled && work.state.trigger !== 'retry' ? 'watch' : work.state.trigger,
          }),
        });
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'P2002') return true;
        throw error;
      }
    }
    try {
      await queue.add(
        type === 'scan'
          ? { type, libraryId: libraryId(), taskId, sourceVersions, photoDirs, automatic: true }
          : { type, libraryId: libraryId(), taskId, sourceVersions, photoDirs },
      );
      return true;
    } catch (error) {
      if (!task) await tasks.update(taskId, { status: 'failed', errorCode: 'queue' });
      throw error;
    }
  }

  async function reconcileLibrary() {
    const sources = await readSources(db, { enabled: true });
    if (closed) return;
    for (const [id, state] of schedules) {
      if (state.libraryId !== libraryId()) continue;
      if (!sources.some((source) => source.id === id && source.revision === state.revision)) {
        state.watcher?.close();
        schedules.delete(id);
      }
    }
    if (!sources.length) return;
    const now = Date.now();
    const active = await tasks.list({
      where: {
        type: { in: ['scan', 'upload', 'preview', 'metadata-refresh'] },
        status: { in: ['pending', 'running'] },
        updatedAt: { gt: new Date(now - recoveryDelay) },
      },
    });
    const scanActive = active.some(({ type }) => type === 'scan');
    let submittedScan = false;
    if (config.AUTO_SCAN_ENABLED) {
      for (const source of sources) {
        if (closed) return;
        const scanned = source.lastScannedAt?.getTime() ?? 0;
        let state = schedules.get(source.id);
        if (!state) {
          // A legacy source still at revision 1 has never been reconfigured.
          const needsScan =
            !source.lastScannedAt || (source.lastScannedRevision ?? 1) !== source.revision;
          const next = needsScan ? now : scanned + interval;
          state = {
            libraryId: libraryId(),
            revision: source.revision,
            scanned,
            next,
            trigger: needsScan ? 'source-change' : next <= now ? 'startup' : 'scheduled',
            // A watch-triggered task may have lost its enqueue before restart.
            recovery: now,
          };
          schedules.set(source.id, state);
          if (config.AUTO_SCAN_WATCH) await subscribe(source, state).catch(report);
        }
        if (scanned !== state.scanned && source.lastScannedRevision === source.revision) {
          state.scanned = scanned;
          state.next = scanned + interval;
          state.trigger = 'scheduled';
          state.recovery = undefined;
        }
        const changed = state.changed;
        if (scanActive) continue;
        // An ongoing stream of events must not starve periodic reconciliation.
        const settled = changed !== undefined && now - changed >= config.AUTO_SCAN_DEBOUNCE_MS;
        if (!settled && now < state.next && (state.recovery === undefined || now < state.recovery))
          continue;
        const submitted = await submit([source], { type: 'scan', state, settled });
        state.recovery = submitted ? now + recoveryDelay : undefined;
        submittedScan ||= submitted;
        if (settled && changed === state.changed) state.changed = undefined;
        if (submitted) state.next = now + interval;
      }
    }
    if (closed || !config.AUTO_MAINTENANCE_ENABLED || now < (maintenanceAt.get(libraryId()) ?? 0))
      return;
    if (scanActive || submittedScan || active.some(({ type }) => type === 'upload')) return;
    maintenanceAt.set(libraryId(), now + 60_000);
    const visible = {
      libraryId: libraryId(),
      trashedAt: null,
      PhotoFile: { some: fileScope(sources) },
    };
    for (const type of ['preview', 'metadata-refresh'] as const) {
      if (closed || active.some((task) => task.type === type)) continue;
      const version = type === 'preview' ? PREVIEW_VERSION : EXIF_METADATA_VERSION;
      const candidate = await db.photo.findFirst({
        select: { id: true, previewRequestedAt: true },
        orderBy: { id: 'desc' },
        where: {
          ...visible,
          ...(type === 'preview'
            ? outdatedPreviews
            : { OR: [{ Exif: null }, { Exif: { metadataVersion: { lt: version } } }] }),
        },
      });
      if (candidate) {
        const requested = type === 'preview' ? candidate.previewRequestedAt?.getTime() : undefined;
        await submit(sources, { type, generation: `${version}:${candidate.id}:${requested ?? 0}` });
      }
    }
  }

  async function reconcile() {
    const libraries = await db.library.findMany({ select: { id: true } });
    const active = new Set(libraries.map(({ id }) => id));
    for (const [id, state] of schedules) {
      if (active.has(state.libraryId)) continue;
      state.watcher?.close();
      schedules.delete(id);
    }
    for (const id of maintenanceAt.keys()) if (!active.has(id)) maintenanceAt.delete(id);
    for (const { id } of libraries) {
      if (closed) return;
      await withLibrary(id, reconcileLibrary).catch(report);
    }
  }

  async function poll() {
    await reconcile().catch(report);
    if (!closed)
      timer = setTimeout(() => {
        pending = poll();
      }, config.AUTOMATION_POLL_MS);
  }
  let pending =
    config.AUTO_SCAN_ENABLED || config.AUTO_MAINTENANCE_ENABLED ? poll() : Promise.resolve();
  return {
    async close() {
      closed = true;
      clearTimeout(timer);
      for (const state of schedules.values()) state.watcher?.close();
      await pending;
    },
  };
}
