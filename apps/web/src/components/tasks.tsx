'use client';

import { createContext, useContext, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TaskDto } from '@day-r/dto';
import { CircleCheck, CircleX, Clock3, LoaderCircle, TriangleAlert, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { isTaskActive, taskPercentage } from '@/lib/task-state';
import { cn } from '@/lib/utils';
import { useFormatter, useTranslations } from 'next-intl';
import { ErrorNotice } from './feedback';
import { IconButton } from './icon-button';

function useActivityQuery(cursor: { current: string | undefined }) {
  return useQuery({
    queryKey: ['tasks', 'activity'],
    queryFn: ({ signal }) => api.taskActivity(cursor.current, signal),
    refetchInterval: (query) =>
      query.state.error ? false : query.state.data?.tasks.length ? 1500 : 5000,
    staleTime: 0,
  });
}

type TaskActivity = ReturnType<typeof useActivityQuery> & {
  notifications: TaskDto[];
  acknowledgeTasks: (ids: string[]) => void;
};
const TaskActivityContext = createContext<TaskActivity | null>(null);

export function TaskProvider({ children }: { children: React.ReactNode }) {
  const cursor = useRef<string | undefined>(undefined);
  const seen = useRef(new Set<string>());
  const query = useActivityQuery(cursor);
  const client = useQueryClient();
  const notifications = useAppStore((state) => state.taskNotifications);
  const notifyTasks = useAppStore((state) => state.notifyTasks);
  const acknowledgeTasks = useAppStore((state) => state.acknowledgeTasks);
  useEffect(() => {
    if (!query.data) return;
    const key = (task: TaskDto) => `${task.taskId}:${task.updatedAt}`;
    const newResults = query.data.finished.filter((task) => !seen.current.has(key(task)));
    if (cursor.current !== undefined && newResults.length) {
      notifyTasks(newResults);
      void Promise.all([
        ...['photos', 'photo', 'albums', 'album'].map((name) =>
          client.invalidateQueries({ queryKey: [name] }),
        ),
        client.invalidateQueries({ queryKey: ['tasks', 'history'] }),
        client.invalidateQueries({ queryKey: ['tasks', 'detail'] }),
      ]);
    }
    cursor.current = query.data.completionCursor;
    for (const task of query.data.finished) seen.current.add(key(task));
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

export function TaskStatus({ status }: { status: TaskDto['status'] }) {
  const t = useTranslations();
  const Icon = {
    pending: Clock3,
    running: LoaderCircle,
    completed: CircleCheck,
    partial: TriangleAlert,
    failed: CircleX,
  }[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 text-sm',
        status === 'completed' && 'text-success',
        status === 'partial' && 'text-warning',
        status === 'failed' && 'text-destructive',
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {t(status)}
    </span>
  );
}

export function TaskUpdatedAt({ task }: { task: TaskDto }) {
  const t = useTranslations();
  const format = useFormatter();
  return (
    <p className="text-xs text-muted-foreground">
      {t('taskUpdatedAt')}{' '}
      <time dateTime={task.updatedAt}>
        {format.dateTime(new Date(task.updatedAt), { dateStyle: 'medium', timeStyle: 'medium' })}
      </time>
    </p>
  );
}

export function TaskProgress({ task }: { task: TaskDto }) {
  const t = useTranslations();
  const percentage = taskPercentage(task);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        <span className="font-medium">
          {percentage === null
            ? t(isTaskActive(task) ? 'taskPreparing' : 'taskProgressUnavailable')
            : `${percentage}%`}
        </span>
        <span className="text-muted-foreground">
          {t('taskProgress', { processed: task.processed, total: task.total })}
        </span>
      </div>
      {(percentage !== null || isTaskActive(task)) && (
        <progress
          aria-label={t('processed')}
          className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
          value={percentage ?? undefined}
          max={100}
        />
      )}
    </div>
  );
}

export function TaskSummary({ task }: { task: TaskDto }) {
  return (
    <div className="flex flex-col gap-3">
      <TaskStatus status={task.status} />
      <TaskProgress task={task} />
      <TaskUpdatedAt task={task} />
    </div>
  );
}

export function TaskDetails({ task }: { task: TaskDto }) {
  const t = useTranslations();
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 text-xs">
        {(['success', 'failed', 'skipped'] as const).map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <dt className="text-muted-foreground">{t(key)}</dt>
            <dd>{format.number(task[key])}</dd>
          </div>
        ))}
        {(['createdAt', 'updatedAt'] as const).map((key) => (
          <div key={key} className="col-span-2 flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              {t(key === 'createdAt' ? 'taskCreatedAt' : 'taskUpdatedAt')}
            </dt>
            <dd>
              <time dateTime={task[key]}>
                {format.dateTime(new Date(task[key]), {
                  dateStyle: 'medium',
                  timeStyle: 'medium',
                })}
              </time>
            </dd>
          </div>
        ))}
      </dl>
      {task.status === 'partial' && task.failed === 0 && (
        <ErrorNotice error={new Error(t('cleanupIncomplete'))} />
      )}
      {(task.status === 'failed' || (task.status === 'partial' && task.failed > 0)) && (
        <output className="text-destructive">{t('taskFailureHint')}</output>
      )}
    </div>
  );
}

export function UploadButton({
  albumId,
  compact = false,
}: {
  albumId?: string;
  compact?: boolean;
}) {
  const t = useTranslations();
  const input = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (files: File[]) => {
      if (
        !files.length ||
        files.length > 10 ||
        files.some((file) => file.size > 50 * 1024 * 1024)
      ) {
        throw new Error(t('uploadLimit'));
      }
      const body = new FormData();
      for (const file of files) body.append('files', file);
      if (albumId) body.append('albumIds', JSON.stringify([albumId]));
      return api.upload(body);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['tasks'] }),
  });
  return (
    <div className="relative">
      {compact ? (
        <IconButton
          label={t('upload')}
          className="sm:w-auto sm:gap-2 sm:px-3"
          onClick={() => input.current?.click()}
          disabled={mutation.isPending}
        >
          <Upload />
          <span className="hidden sm:inline">
            {mutation.isPending ? t('loading') : t('uploadAction')}
          </span>
        </IconButton>
      ) : (
        <IconButton
          label={t('upload')}
          size="default"
          variant="default"
          className="rounded-full"
          onClick={() => input.current?.click()}
          disabled={mutation.isPending}
        >
          <Upload className="size-4" />
          {mutation.isPending ? t('loading') : t('uploadAction')}
        </IconButton>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        aria-label={t('upload')}
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length) mutation.mutate(files);
          event.target.value = '';
        }}
      />
      {mutation.error && (
        <div
          className={
            compact
              ? 'material-surface absolute top-12 right-0 z-30 w-72 rounded-2xl border shadow-lg'
              : undefined
          }
        >
          <ErrorNotice error={mutation.error} />
        </div>
      )}
      {!compact && mutation.isSuccess && (
        <output className="mt-2 block max-w-xs text-xs text-muted-foreground">
          {t('uploadHint')}
        </output>
      )}
    </div>
  );
}
