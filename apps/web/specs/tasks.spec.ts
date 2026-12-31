import { afterEach, describe, expect, it, vi } from 'vitest';

import { type TaskDto } from '@day-r/dto';

import { useAppStore } from '../src/lib/store';
import { watchTasks } from '../src/lib/task-events';
import { taskPercentage } from '../src/lib/task-state';

afterEach(() => {
  vi.unstubAllGlobals();
  useAppStore.getState().setPreferences({ taskNotifications: [] });
});

describe('task progress and unread results', () => {
  it('coalesces invalidations, falls back on disconnect and resyncs after reconnect', () => {
    vi.useFakeTimers();
    const close = vi.fn<() => void>();
    const stream = {
      close,
      onmessage: vi.fn<(message: { data: string }) => void>(),
      onerror: vi.fn<() => void>(),
    };
    vi.stubGlobal(
      'EventSource',
      class {
        constructor() {
          return stream;
        }
      },
    );
    const online = vi.fn<(connected: boolean) => void>();
    const refresh = vi.fn<() => boolean>().mockReturnValue(true);
    const stop = watchTasks(online, refresh);
    try {
      stream.onmessage({ data: 'changed' });
      stream.onmessage({ data: 'changed' });
      vi.advanceTimersByTime(300);
      expect(refresh).toHaveBeenCalledTimes(1);
      stream.onerror();
      expect(online).toHaveBeenLastCalledWith(false);
      stream.onmessage({ data: 'offline' });
      expect(online).toHaveBeenLastCalledWith(false);
      stream.onmessage({ data: 'changed' });
      expect(online).toHaveBeenLastCalledWith(true);
      refresh.mockReturnValueOnce(false);
      vi.advanceTimersByTime(300);
      expect(refresh).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(300);
      expect(refresh).toHaveBeenCalledTimes(3);
      stream.onmessage({ data: 'changed' });
      stop?.();
      vi.advanceTimersByTime(300);
      expect(refresh).toHaveBeenCalledTimes(3);
      expect(close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('distinguishes unknown progress, successful empty scans and failures from completion', () => {
    expect(taskPercentage({ status: 'completed', total: 0, processed: 0 })).toBe(100);
    expect(taskPercentage({ status: 'pending', total: 10, processed: 0 })).toBeNull();
    expect(taskPercentage({ status: 'running', total: 0, processed: 0 })).toBeNull();
    expect(
      taskPercentage({ status: 'running', phase: 'discovering', total: 12, processed: 12 }),
    ).toBeNull();
    expect(taskPercentage({ status: 'running', total: 1000, processed: 999 })).toBe(99);
    expect(taskPercentage({ status: 'running', phase: 'indexing', total: 50, processed: 17 })).toBe(
      34,
    );
    expect(
      taskPercentage({ status: 'running', phase: 'reconciling', total: 50, processed: 50 }),
    ).toBe(99);
    expect(taskPercentage({ status: 'failed', total: 10, processed: 4 })).toBe(40);
    expect(taskPercentage({ status: 'partial', total: 10, processed: 10 })).toBe(100);
  });

  it('keeps unread results without duplicating polls and acknowledges only viewed tasks', () => {
    const task: TaskDto = {
      phase: null,
      unchanged: 0,
      updated: 0,
      duplicates: 0,
      removed: 0,
      taskId: 'task0001',
      type: 'scan',
      status: 'completed',
      total: 0,
      processed: 0,
      success: 0,
      failed: 0,
      skipped: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const { notifyTasks, acknowledgeTasks } = useAppStore.getState();
    notifyTasks([task, { ...task, taskId: 'task0002', status: 'failed' }]);
    notifyTasks([task]);
    expect(useAppStore.getState().taskNotifications).toHaveLength(2);
    acknowledgeTasks(['task0001']);
    expect(useAppStore.getState().taskNotifications.map((task) => task.taskId)).toEqual([
      'task0002',
    ]);
  });
});
