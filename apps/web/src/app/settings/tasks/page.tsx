'use client';

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  History,
  Images,
  RefreshCw,
  ScanFace,
  ScanLine,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { ConfirmDialog } from '@/components/album-dialogs';
import { EmptyState, EmptyText, ErrorNotice } from '@/components/feedback';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { TaskCard } from '@/components/task-card';
import { TaskStatus, TaskUpdatedAt, useTaskActivity } from '@/components/tasks';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useNotify } from '@/components/ui/sonner';
import { useFaceAction, useFaceSettings } from '@/hooks/use-people';
import { api, nextPageOffset } from '@/lib/api';
import { taskLabels, taskPercentage } from '@/lib/task-state';
import type { TaskDto } from '@day-r/dto';

const taskColumns = [
  ['scan', 'upload', 'metadata-refresh'],
  ['preview', 'face-recognition'],
] as const;

function TaskTypeCard({ type }: { type: TaskDto['type'] }) {
  const t = useTranslations();
  const [open, setOpen] = useState<boolean>();
  const activity = useTaskActivity();
  const active = activity.data?.tasks.filter((task) => task.type === type) ?? [];
  const history = useInfiniteQuery({
    queryKey: ['tasks', 'history', type],
    queryFn: ({ pageParam, signal }) => api.tasks({ type, skip: pageParam, take: 20 }, signal),
    initialPageParam: 0,
    getNextPageParam: nextPageOffset,
    staleTime: 0,
  });
  const records = [
    ...new Map(
      history.data?.pages
        .flatMap((page) => page.tasks)
        .map((task) => [task.taskId, active.find((item) => item.taskId === task.taskId) ?? task]),
    ).values(),
  ];
  const latest = active.at(-1) ?? history.data?.pages[0]?.tasks[0];
  if (
    open === undefined &&
    !activity.isPending &&
    history.isFetchedAfterMount &&
    history.isSuccess
  ) {
    setOpen(latest?.status === 'partial' || latest?.status === 'failed');
  }
  const empty = history.isPending ? (
    <SectionSkeleton />
  ) : (
    history.isSuccess && <EmptyText>{t('noTasks')}</EmptyText>
  );
  const error = history.error && !history.isFetchNextPageError && (
    <CardContent className="pb-5">
      <ErrorNotice error={history.error} retry={() => void history.refetch()} />
    </CardContent>
  );
  const list = (
    <CardContent className="flex flex-col gap-4 pb-3">
      <h4 className="text-sm font-medium">{t('taskHistory')}</h4>
      {history.isPending && <SectionSkeleton variant="list" />}
      {history.isSuccess && records.length === 0 && (
        <EmptyState icon={History} title={t('noTasks')} />
      )}
      <div className="[scrollbar-thin] relative -mx-3 max-h-[min(17rem,50dvh)] overflow-y-auto overscroll-contain">
        <ul aria-label={t('taskHistory')} className="divide-y">
          {records.map((task) => {
            const percentage = taskPercentage(task);
            return (
              <li key={task.taskId}>
                <div className="relative flex items-center gap-3 rounded-sm p-3 transition-colors hover:bg-muted">
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <Link
                      href={`/settings/tasks/${task.taskId}`}
                      aria-label={`${t(taskLabels[type])} · ${task.taskId} · ${t(task.status)}`}
                      className="flex flex-wrap items-center gap-x-4 gap-y-2 after:absolute after:inset-0 after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    >
                      <span className="font-mono text-sm">{task.taskId}</span>
                      {percentage !== null && percentage < 100 && (
                        <span className="text-xs tabular-nums">{percentage}%</span>
                      )}
                    </Link>
                    <TaskUpdatedAt task={task} />
                  </div>
                  <TaskStatus status={task.status} iconOnly />
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                </div>
              </li>
            );
          })}
        </ul>
        <InfiniteScroll query={history} />
      </div>
    </CardContent>
  );
  return (
    <TaskCard
      type={type}
      task={latest}
      activeCount={active.length}
      open={open ?? false}
      onToggle={() => setOpen(!open)}
      empty={empty}
      error={error}
    >
      {list}
    </TaskCard>
  );
}

function RetryFaces() {
  const t = useTranslations();
  const settings = useFaceSettings();
  const retry = useFaceAction();
  const activity = useTaskActivity();
  if (settings.isError)
    return <ErrorNotice error={settings.error} retry={() => void settings.refetch()} />;
  if (!settings.data?.enabled) return null;
  const busy =
    !activity.isSuccess ||
    activity.data.tasks.some((task) => task.type === 'face-recognition') ||
    settings.data.busy;
  return (
    <>
      <ActionButton
        variant="outline"
        className="rounded-full"
        icon={ScanFace}
        busy={retry.isPending}
        disabled={busy || (!settings.data.error && !settings.data.failed)}
        onClick={() => retry.mutate({ action: 'retry' })}
      >
        {t('retryFaces')}
      </ActionButton>
      <ConfirmDialog
        morphFrom="shell"
        label={t('rebuildFaces')}
        description={t('rebuildFacesHint', { count: settings.data.total })}
        disabled={busy || retry.isPending || settings.data.active !== settings.data.model}
        action={() => retry.mutateAsync({ action: 'rebuild' })}
      />
      <ErrorNotice error={retry.error} />
    </>
  );
}

const actions = {
  scan: { type: 'scan', label: 'scanAllSources', icon: ScanLine, run: () => api.scan() },
  deep: { type: 'scan', label: 'deepScan', icon: ScanLine, run: () => api.scan(undefined, true) },
  preview: {
    type: 'preview',
    label: 'rebuildPreviews',
    icon: Images,
    run: () => api.maintain('preview', true),
  },
  backfill: {
    type: 'metadata-refresh',
    label: 'metadataRefreshAction',
    icon: RefreshCw,
    run: () => api.maintain('metadata-refresh', false),
  },
  reread: {
    type: 'metadata-refresh',
    label: 'rereadMetadata',
    icon: RefreshCw,
    run: () => api.maintain('metadata-refresh', true),
  },
} as const;

export default function TasksPage() {
  const t = useTranslations();
  const activity = useTaskActivity();
  const client = useQueryClient();
  const notify = useNotify();
  const [advanced, setAdvanced] = useState(false);
  const showMetadata =
    advanced || activity.data?.tasks.some((task) => task.type === 'metadata-refresh');
  const submit = useMutation({
    mutationFn: (name: keyof typeof actions) => actions[name].run(),
    onSuccess: () => notify.info('maintenance', t('maintenanceSubmitted')),
    onSettled: () => client.invalidateQueries({ queryKey: ['tasks'] }),
  });
  function action(name: keyof typeof actions) {
    const { type, label, icon } = actions[name];
    const disabled =
      submit.isPending ||
      !activity.isSuccess ||
      activity.data.tasks.some((task) => task.type === type);
    if (name === 'preview' || name === 'deep' || name === 'reread')
      return (
        <ConfirmDialog
          key={name}
          morphFrom="shell"
          label={t(label)}
          disabled={disabled}
          description={t('maintenanceConfirm')}
          action={() => submit.mutateAsync(name)}
        />
      );
    return (
      <ActionButton
        key={name}
        variant="outline"
        className="rounded-full"
        icon={icon}
        busy={submit.isPending && submit.variables === name}
        disabled={disabled}
        onClick={() => submit.mutate(name)}
      >
        {t(label)}
      </ActionButton>
    );
  }
  return (
    <section aria-labelledby="tasks-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id="tasks-title" className="text-xl font-medium">
          {t('tasks')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('taskCenterHint')}</p>
      </header>
      <ErrorNotice error={activity.error} retry={() => void activity.refetch()} />
      <Collapsible open={advanced} onOpenChange={setAdvanced}>
        <div className="flex flex-wrap items-center gap-2">
          {action('scan')}
          <CollapsibleTrigger asChild>
            <Button variant="ghost" className="rounded-full">
              {t('advancedMaintenance')}
              <ChevronDown
                data-icon="inline-end"
                className="transition-transform in-aria-expanded:rotate-180 motion-reduce:transition-none"
              />
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <div className="flex flex-col gap-3 pt-4">
            <p className="text-sm text-muted-foreground">{t('maintenanceHint')}</p>
            <div className="flex flex-wrap gap-2">
              {action('deep')}
              {action('preview')}
              <RetryFaces />
            </div>
            <p className="text-sm text-muted-foreground">{t('metadataRefreshTaskHint')}</p>
            <div className="flex flex-wrap gap-2">
              {action('backfill')}
              {action('reread')}
            </div>
          </div>
        </CollapsibleContent>
        <ErrorNotice error={submit.error} />
      </Collapsible>
      <div className="flex flex-wrap items-start gap-4">
        {taskColumns.map((column) => (
          <div key={column[0]} className="flex min-w-0 grow basis-80 flex-col gap-4">
            {column
              .filter((type) => type !== 'metadata-refresh' || showMetadata)
              .map((type) => (
                <TaskTypeCard key={type} type={type} />
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}
