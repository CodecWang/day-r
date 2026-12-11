'use client';

import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAppStore, type TrackedTask } from '@/lib/store';
import { useTranslations } from 'next-intl';
import { Button } from './ui/button';
import { ErrorNotice } from './feedback';
import { IconButton } from './icon-button';

function TaskItem({ task }: { task: TrackedTask }) {
  const t = useTranslations();
  const client = useQueryClient();
  const invalidated = useRef(false);
  const dismiss = useAppStore((state) => state.dismissTask);
  const query = useQuery({
    queryKey: ['task', task.type, task.taskId],
    queryFn: ({ signal }) => api.task(task.type, task.taskId, signal),
    refetchInterval: (query) => {
      if (query.state.error) return false;
      const status = query.state.data?.status;
      return !status || status === 'pending' || status === 'running' ? 1500 : false;
    },
  });
  const status = query.data?.status;
  const finished = status === 'completed' || status === 'partial' || status === 'failed';
  useEffect(() => {
    if (finished && !invalidated.current) {
      invalidated.current = true;
      void Promise.all(
        ['photos', 'photo', 'albums', 'album'].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    }
  }, [finished, client]);
  const data = query.data;
  return (
    <div className="rounded-lg border p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span>
          {t(task.type === 'scan' ? 'scan' : 'upload')} · {task.taskId} ·{' '}
          {status ? t(status) : t('loading')}
        </span>
        {(finished || query.isError) && (
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('dismiss')}
            onClick={() => dismiss(task.taskId)}
          >
            <X className="size-3" />
          </Button>
        )}
      </div>
      {data && (
        <div className="mt-2 space-y-2" aria-live="polite">
          <progress
            aria-label={t('processed')}
            className="h-1 w-full appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
            value={data.processed}
            max={Math.max(1, data.total)}
          />
          <p>
            {data.processed}/{data.total} · {t('success')} {data.success} · {t('failed')}{' '}
            {data.failed} · {t('skipped')} {data.skipped}
          </p>
        </div>
      )}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {data && status === 'partial' && data.failed === 0 && (
        <ErrorNotice error={new Error(t('cleanupIncomplete'))} />
      )}
    </div>
  );
}

export function TaskPanel() {
  const tasks = useAppStore((state) => state.tasks);
  const t = useTranslations();
  if (!tasks.length) return null;
  return (
    <details className="mx-4 mt-6 rounded-2xl border bg-background p-4" open>
      <summary className="text-sm font-medium">
        {t('tasks')} ({tasks.length})
      </summary>
      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        {tasks.map((task) => (
          <TaskItem key={task.taskId} task={task} />
        ))}
      </div>
    </details>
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
  const track = useAppStore((state) => state.trackTask);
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
    onSuccess: (task) => track({ type: 'upload', taskId: task.taskId }),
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
