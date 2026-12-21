import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CircleCheck, CircleX, Clock3, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { watchTasks } from '@/lib/task-events';
import { isTaskActive, taskPercentage } from '@/lib/task-state';
import { cn } from '@/lib/utils';
import type { TaskDto } from '@day-r/dto';

import { DateTime, RelativeTime } from '../date-time';
import { useSession } from '../session';
import { Alert } from '../ui/alert';
import { Progress } from '../ui/progress';
import { useNotify } from '../ui/sonner';

function useActivityQuery(cursor: { current: string | undefined }) {
  const { demo } = useSession().user;
  const client = useQueryClient();
  const [connected, setConnected] = useState(false);
  useEffect(
    () =>
      demo
        ? undefined
        : watchTasks(setConnected, () => {
            const queryKey = ['tasks', 'activity'];
            if (client.isFetching({ queryKey })) return false;
            void client.invalidateQueries({ queryKey });
            return true;
          }),
    [client, demo],
  );
  return useQuery({
    queryKey: ['tasks', 'activity'],
    enabled: !demo,
    queryFn: ({ signal }) => api.taskActivity(cursor.current, signal),
    refetchInterval: (query) =>
      connected && !query.state.error ? 30000 : query.state.data?.tasks.length ? 1500 : 5000,
    staleTime: 0,
  });
}

type TaskActivity = ReturnType<typeof useActivityQuery> & {
  notifications: TaskDto[];
  acknowledgeTasks: (ids: string[]) => void;
};
const TaskActivityContext = createContext<TaskActivity | null>(null);

export function TaskProvider({ children }: { children: React.ReactNode }) {
  const cursorRef = useRef<string | undefined>(undefined);
  const seenRef = useRef(new Set<string>());
  const activeRef = useRef(new Set<string>());
  const lastRefreshRef = useRef(0);
  const query = useActivityQuery(cursorRef);
  const client = useQueryClient();
  const notifications = useAppStore((state) => state.taskNotifications);
  const notifyTasks = useAppStore((state) => state.notifyTasks);
  const acknowledgeTasks = useAppStore((state) => state.acknowledgeTasks);
  useEffect(() => {
    if (!query.data) return;
    const active = query.data.tasks;
    for (const task of active) {
      client.setQueryData(['tasks', 'detail', task.taskId], task);
      if (!activeRef.current.has(task.taskId)) {
        void client.invalidateQueries({ queryKey: ['tasks', 'history', task.type] });
      }
    }
    activeRef.current = new Set(active.map((task) => task.taskId));
    if (
      active.some(
        (task) =>
          ['scan', 'upload', 'preview'].includes(task.type) &&
          (task.success > 0 || task.updated > 0),
      ) &&
      Date.now() - lastRefreshRef.current > 2000
    ) {
      lastRefreshRef.current = Date.now();
      void client.invalidateQueries({ queryKey: ['photos'] }, { cancelRefetch: false });
      if (active.some((task) => task.type === 'preview')) {
        void client.invalidateQueries({ queryKey: ['photo'] }, { cancelRefetch: false });
      }
    }
    const key = (task: TaskDto) => `${task.taskId}:${task.updatedAt}:${task.status}`;
    const newResults = query.data.finished.filter((task) => !seenRef.current.has(key(task)));
    if (cursorRef.current !== undefined && newResults.length) {
      notifyTasks(newResults);
      void Promise.all([
        ...['photos', 'photo', 'albums', 'album'].map((name) =>
          client.invalidateQueries({ queryKey: [name] }),
        ),
        client.invalidateQueries({ queryKey: ['tasks', 'history'] }),
        client.invalidateQueries({ queryKey: ['tasks', 'detail'] }),
        ...(newResults.some((task) => task.type === 'semantic-index')
          ? [client.invalidateQueries({ queryKey: ['semantic'] })]
          : []),
        ...(newResults.some((task) => task.type === 'scan')
          ? ['content-sources', 'tags', 'people'].map((name) =>
              client.invalidateQueries({ queryKey: [name] }),
            )
          : []),
        ...(newResults.some((task) => task.type === 'face-recognition')
          ? ['people', 'face-settings'].map((name) =>
              client.invalidateQueries({ queryKey: [name] }),
            )
          : []),
      ]);
    }
    cursorRef.current = query.data.completionCursor;
    seenRef.current = new Set(query.data.finished.map(key));
  }, [query.data, client, notifyTasks]);
  return (
    <TaskActivityContext value={{ ...query, notifications, acknowledgeTasks }}>
      {children}
    </TaskActivityContext>
  );
}

export function useTaskActivity() {
  const query = useContext(TaskActivityContext);
  if (!query) throw new Error('TaskProvider is required');
  return query;
}

const scanKey = ['tasks', 'scan'];

export function useScanMutation() {
  const t = useTranslations();
  const client = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationKey: scanKey,
    mutationFn: (photoDirs: string[] | undefined) => api.scan(photoDirs),
    onSuccess: () => notify.info('scan', t('scanSubmitted')),
    onSettled: () => client.invalidateQueries({ queryKey: ['tasks'] }),
  });
}

export function useScanAvailability(enabled = true) {
  const activity = useTaskActivity();
  const submitting = useIsMutating({ mutationKey: scanKey }) > 0;
  const sources = useQuery({
    queryKey: ['content-sources'],
    queryFn: api.contentSources,
    enabled,
  });
  const scanning = submitting || !!activity.data?.tasks.some((task) => task.type === 'scan');
  const canScan =
    enabled &&
    sources.isSuccess &&
    sources.data.sources.some(({ enabled }) => enabled) &&
    activity.isSuccess &&
    !scanning;
  return { activity, sources, canScan, scanning };
}

export const taskStatusIcons = {
  pending: Clock3,
  running: LoaderCircle,
  completed: CircleCheck,
  partial: TriangleAlert,
  failed: CircleX,
  cancelled: Ban,
};

export function TaskStatus({
  status,
  iconOnly = false,
  compact = false,
}: {
  status: TaskDto['status'];
  iconOnly?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations();
  const Icon = taskStatusIcons[status];
  return (
    <span
      title={iconOnly ? t(status) : undefined}
      className={cn(
        'inline-flex items-center',
        compact ? 'gap-1 text-xs font-medium' : 'gap-2 text-sm',
        status === 'completed' && 'text-success',
        status === 'partial' && 'text-warning',
        status === 'failed' && 'text-destructive-ink',
      )}
    >
      <Icon aria-hidden="true" className={cn('shrink-0', compact ? 'size-3.5' : 'size-4')} />
      {iconOnly ? <span className="sr-only">{t(status)}</span> : t(status)}
    </span>
  );
}

export function TaskUpdatedAt({ task }: { task: TaskDto }) {
  const t = useTranslations();
  return (
    <p className="text-xs text-muted-foreground">
      {t('taskUpdatedAt')} <RelativeTime value={task.updatedAt} />
    </p>
  );
}

export function TaskProgress({
  task,
}: {
  task: Pick<TaskDto, 'status' | 'processed' | 'total'> & { phase?: string | null };
}) {
  const t = useTranslations();
  const percentage = taskPercentage(task);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        <span className="font-medium">
          {task.phase === 'discovering' && isTaskActive(task)
            ? t('taskDiscovering')
            : task.phase === 'reconciling' && isTaskActive(task)
              ? t('taskReconciling')
              : percentage === null
                ? t(isTaskActive(task) ? 'taskPreparing' : 'taskProgressUnavailable')
                : `${percentage}%`}
        </span>
        <span className="text-muted-foreground">
          {task.phase === 'downloading'
            ? t('taskModelDownload')
            : task.total === 0
              ? t('taskFilesProcessed', { count: task.processed })
              : t('taskProgress', { processed: task.processed, total: task.total })}
        </span>
      </div>
      {(percentage !== null || isTaskActive(task)) && (
        <Progress aria-label={t('processed')} value={percentage ?? undefined} max={100} />
      )}
    </div>
  );
}

export function TaskDetails({ task }: { task: TaskDto }) {
  const t = useTranslations();
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 text-xs">
        {(task.type === 'scan'
          ? ([
              'success',
              'unchanged',
              'duplicates',
              'updated',
              'failed',
              'removed',
              'skipped',
            ] as const)
          : task.type === 'upload'
            ? (['success', 'skipped', 'failed', 'updated'] as const)
            : (['success', 'failed', 'skipped'] as const)
        ).map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <dt className="text-muted-foreground">
              {t(
                task.type === 'upload' && key === 'updated'
                  ? 'uploadRenamed'
                  : (task.type === 'scan' || task.type === 'upload') && key === 'success'
                    ? 'taskNew'
                    : (task.type === 'scan' || task.type === 'upload') && key === 'skipped'
                      ? 'taskExisting'
                      : key,
              )}
            </dt>
            <dd className="text-sm font-medium wrap-anywhere tabular-nums">
              {format.number(task[key])}
            </dd>
          </div>
        ))}
        {task.scanTrigger && (
          <div className="col-span-2 flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">{t('scanTrigger')}</dt>
            <dd>{t(`scanTriggers.${task.scanTrigger}`)}</dd>
          </div>
        )}
        {(['createdAt', 'updatedAt'] as const).map((key) => (
          <div key={key} className="col-span-2 flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              {t(key === 'createdAt' ? 'taskCreatedAt' : 'taskUpdatedAt')}
            </dt>
            <dd>
              <DateTime value={task[key]} />
            </dd>
          </div>
        ))}
      </dl>
      {task.type === 'scan' && (
        <p className="text-xs text-muted-foreground">{t('scanCountsHint')}</p>
      )}
      {task.status === 'partial' && task.failed === 0 && (
        <Alert variant="warning">
          {task.errorCode ? t(`taskErrors.${task.errorCode}`) : t('cleanupIncomplete')}
          {task.errorCode === 'animationLimit' && task.errorItem && (
            <p>{t('animationLimitExample', { item: task.errorItem })}</p>
          )}
        </Alert>
      )}
      {(task.status === 'failed' || (task.status === 'partial' && task.failed > 0)) && (
        <Alert variant={task.status === 'partial' ? 'warning' : 'error'}>
          {task.errorCode ? t(`taskErrors.${task.errorCode}`) : t('taskFailureHint')}
          {task.errorItem && <p>{t('taskErrorExample', { item: task.errorItem })}</p>}
        </Alert>
      )}
    </div>
  );
}
