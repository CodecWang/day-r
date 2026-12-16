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
  resolveDataDirectory,
  resolveStorageDirectory,
  type IngestionJob,
  type IngestionQueue,
  type StorageConfig,
} from '@day-r/queue';

import { eligible } from './files.ts';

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

type Work = Exclude<IngestionJob['type'], 'upload'>;
interface Schedule {
  libraryId: number;
  revision: number;
  next: number;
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
    const path = await resolveStorageDirectory(storage, source.path);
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
    type: Work,
    sources: SourceRecord[],
    generation: number | string,
    recoverOnly = false,
  ) {
    const sourceVersions = sources.map(({ id, revision }) => ({ id, revision }));
    const photoDirs = sources.map(({ path }) => path);
    // QueueTask.taskId is unique and BullMQ uses the same jobId. A lost enqueue
    // can therefore be replayed without starting another copy of a live job.
    const id = (retry: number) =>
      createHash('sha256')
        .update(JSON.stringify([libraryId(), type, sourceVersions, generation, retry]))
        .digest('base64url')
        .slice(0, 8);
    let taskId = id(0);
    let task = await tasks.findByTaskId(taskId);
    if (task && !['pending', 'running'].includes(task.status)) {
      const cooldown = type === 'scan' ? interval : 24 * hour;
      const elapsed = Date.now() - task.updatedAt.getTime();
      if (elapsed < cooldown) return false;
      taskId = id(Math.floor(elapsed / cooldown));
      task = await tasks.findByTaskId(taskId);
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
      if (recoverOnly) return false;
      try {
        await tasks.create({ taskId, type });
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
        let state = schedules.get(source.id);
        if (!state) {
          state = { libraryId: libraryId(), revision: source.revision, next: now };
          schedules.set(source.id, state);
          if (config.AUTO_SCAN_WATCH) await subscribe(source, state).catch(report);
        }
        const changed = state.changed;
        if (scanActive) continue;
        const scanned = source.lastScannedAt?.getTime() ?? 0;
        if (scanned > state.next && changed === undefined) {
          state.next = scanned + interval;
          state.recovery = undefined;
        }
        // An ongoing stream of events must not starve periodic reconciliation.
        const settled = changed !== undefined && now - changed >= config.AUTO_SCAN_DEBOUNCE_MS;
        const recoverOnly = !settled && now < state.next;
        if (recoverOnly && (state.recovery === undefined || now < state.recovery)) continue;
        const submitted = await submit('scan', [source], scanned, recoverOnly);
        state.recovery = submitted ? now + recoveryDelay : undefined;
        submittedScan ||= submitted;
        if (settled && changed === state.changed) state.changed = undefined;
        if (!recoverOnly) state.next = now + interval;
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
      const version = type === 'preview' ? 1 : EXIF_METADATA_VERSION;
      const candidate = await db.photo.findFirst({
        select: { id: true, previewRequestedAt: true },
        orderBy: { id: 'desc' },
        where: {
          ...visible,
          ...(type === 'preview'
            ? { previewVersion: { lt: version } }
            : { OR: [{ Exif: null }, { Exif: { metadataVersion: { lt: version } } }] }),
        },
      });
      if (candidate) {
        const requested = type === 'preview' ? candidate.previewRequestedAt?.getTime() : undefined;
        await submit(type, sources, `${version}:${candidate.id}:${requested ?? 0}`);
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
