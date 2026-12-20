'use client';

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, History, ScanLine, Wrench } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { BrowseLink } from '@/components/browse-link';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState, EmptyText, ErrorNotice } from '@/components/feedback';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { TaskCard } from '@/components/tasks/task-card';
import {
  TaskStatus,
  TaskUpdatedAt,
  useScanAvailability,
  useTaskActivity,
} from '@/components/tasks/tasks';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useNotify } from '@/components/ui/sonner';
import { useBrowseHistory } from '@/hooks/use-browse-history';
import { useFaceAction, useFaceSettings } from '@/hooks/use-people';
import { api, nextPageOffset } from '@/lib/api';
import { taskLabels, taskPercentage } from '@/lib/task-state';
import type { TaskDto } from '@day-r/dto';

const taskColumns = [
  ['scan', 'upload', 'metadata-refresh'],
  ['preview', 'face-recognition', 'semantic-index'],
] as const;

function TaskTypeCard({ type }: { type: TaskDto['type'] }) {
  const t = useTranslations();
  const { visit } = useBrowseHistory();
  const [open, setOpen] = useState<boolean | undefined>(
    visit?.origin?.key.startsWith(`task:${type}:`) ? true : undefined,
  );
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
    <CardContent className="px-5 pb-5">
      <ErrorNotice error={history.error} retry={() => void history.refetch()} />
    </CardContent>
  );
  const list = (
    <CardContent className="flex flex-col gap-4 px-5 pb-3">
      <h4 className="text-sm font-medium">{t('taskHistory')}</h4>
      {history.isPending && <SectionSkeleton variant="list" />}
      {history.isSuccess && records.length === 0 && (
        <EmptyState icon={History} title={t('noTasks')} />
      )}
      <div
        data-return-scroll
        className="[scrollbar-thin] relative -mx-3 max-h-[min(17rem,50dvh)] overflow-y-auto overscroll-contain"
      >
        <ul aria-label={t('taskHistory')} className="divide-y">
          {records.map((task) => {
            const percentage = taskPercentage(task);
            const trigger = task.scanTrigger && t(`scanTriggers.${task.scanTrigger}`);
            return (
              <li key={task.taskId}>
                <div className="relative flex items-center gap-3 rounded-sm p-3 transition-colors hover:bg-muted">
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <BrowseLink
                      href={`/settings/tasks/${task.taskId}`}
                      returnKey={`task:${type}:${task.taskId}`}
                      aria-label={[t(taskLabels[type]), task.taskId, t(task.status), trigger]
                        .filter(Boolean)
                        .join(' · ')}
                      className="flex flex-wrap items-center gap-x-4 gap-y-2 after:absolute after:inset-0 after:rounded-sm focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    >
                      <span className="font-mono text-sm">{task.taskId}</span>
                      {trigger && <span className="text-xs text-muted-foreground">{trigger}</span>}
                      {percentage !== null && percentage < 100 && (
                        <span className="text-xs tabular-nums">{percentage}%</span>
                      )}
                    </BrowseLink>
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
        variant="ghost"
        className="rounded-full"
        busy={retry.isPending}
        disabled={busy || (!settings.data.error && !settings.data.failed)}
        onClick={() => retry.mutate({ action: 'retry' })}
      >
        {t('retryFaces')}
      </ActionButton>
      <ConfirmDialog
        morphFrom="shell"
        label={t('rebuildFaces')}
        destructive={false}
        description={t('rebuildFacesHint', { count: settings.data.total })}
        disabled={busy || retry.isPending || settings.data.active !== settings.data.model}
        action={() => retry.mutateAsync({ action: 'rebuild' })}
      />
      {retry.variables?.action === 'retry' && <ErrorNotice error={retry.error} />}
    </>
  );
}

const actions = {
  scan: { type: 'scan', label: 'startScan', run: () => api.scan() },
  deep: {
    type: 'scan',
    label: 'deepScan',
    description: 'deepScanConfirm',
    run: () => api.scan(undefined, true),
  },
  preview: {
    type: 'preview',
    label: 'rebuildPreviews',
    description: 'rebuildPreviewsConfirm',
    run: () => api.maintain('preview', true),
  },
  backfill: {
    type: 'metadata-refresh',
    label: 'metadataRefreshAction',
    run: () => api.maintain('metadata-refresh', false),
  },
  reread: {
    type: 'metadata-refresh',
    label: 'rereadMetadata',
    description: 'rereadMetadataConfirm',
    run: () => api.maintain('metadata-refresh', true),
  },
} as const;

export default function TasksPage() {
  const owner = useSession().user.role === 'OWNER';
  const t = useTranslations();
  const { activity, sources, canScan } = useScanAvailability(owner);
  const client = useQueryClient();
  const notify = useNotify();
  const submit = useMutation({
    mutationFn: (name: keyof typeof actions) => actions[name].run(),
    onSuccess: () => notify.info('maintenance', t('maintenanceSubmitted')),
    onSettled: () => client.invalidateQueries({ queryKey: ['tasks'] }),
  });
  function action(name: keyof typeof actions) {
    const item = actions[name];
    const { type, label } = item;
    const disabled =
      submit.isPending ||
      (type === 'scan'
        ? !canScan
        : !activity.isSuccess || activity.data.tasks.some((task) => task.type === type));
    if ('description' in item)
      return (
        <ConfirmDialog
          key={name}
          morphFrom="shell"
          label={t(label)}
          disabled={disabled}
          description={t(item.description)}
          destructive={false}
          action={() => submit.mutateAsync(name)}
        />
      );
    return (
      <ActionButton
        key={name}
        variant={name === 'scan' ? 'outline' : 'ghost'}
        className="rounded-full"
        icon={name === 'scan' ? ScanLine : undefined}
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="tasks-title" className="text-xl font-medium">
            {t('tasks')}
          </h2>
          {owner && action('scan')}
        </div>
        <p className="text-sm text-muted-foreground">{t('taskCenterHint')}</p>
      </header>
      <ErrorNotice error={activity.error} retry={() => void activity.refetch()} />
      {owner && <ErrorNotice error={sources.error} retry={() => void sources.refetch()} />}
      {submit.variables === 'scan' && <ErrorNotice error={submit.error} />}
      <div className="flex flex-wrap items-start gap-4">
        {taskColumns.map((column) => (
          <div key={column[0]} className="flex min-w-0 grow basis-80 flex-col gap-4">
            {column.map((type) => (
              <TaskTypeCard key={type} type={type} />
            ))}
          </div>
        ))}
      </div>
      {owner && (
        <Collapsible className="rounded-2xl border p-2">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" className="w-full rounded-full">
              <Wrench data-icon="inline-start" />
              {t('maintenanceTools')}
              <ChevronDown
                data-icon="inline-end"
                className="ml-auto transition-transform duration-200 in-aria-expanded:rotate-180 motion-reduce:transition-none"
              />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2 divide-y border-t">
              <div className="flex flex-wrap gap-2 py-2">
                {action('deep')}
                {action('preview')}
              </div>
              <div className="flex flex-wrap gap-2 py-2">
                {action('backfill')}
                {action('reread')}
              </div>
              <div className="flex flex-wrap gap-2 py-2 empty:hidden">
                <RetryFaces />
              </div>
            </div>
          </CollapsibleContent>
          {submit.variables === 'backfill' && <ErrorNotice error={submit.error} />}
        </Collapsible>
      )}
    </section>
  );
}
