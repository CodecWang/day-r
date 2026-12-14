'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronRight,
  History,
  RefreshCw,
  ScanFace,
  ScanLine,
  Upload,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Collapsible } from 'radix-ui';
import { useState } from 'react';

import { EmptyState, EmptyText, ErrorNotice } from '@/components/feedback';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { SectionSkeleton } from '@/components/loading';
import { TaskStatus, TaskSummary, TaskUpdatedAt, useTaskActivity } from '@/components/tasks';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api, nextPageOffset } from '@/lib/api';
import { taskHints, taskLabels, taskPercentage } from '@/lib/task-state';
import { cn } from '@/lib/utils';
import { taskTypeSchema, type TaskDto } from '@day-r/dto';

function TaskTypeCard({ type }: { type: TaskDto['type'] }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const activity = useTaskActivity();
  const active = activity.data?.tasks.filter((task) => task.type === type) ?? [];
  const history = useInfiniteQuery({
    queryKey: ['tasks', 'history', type],
    queryFn: ({ pageParam, signal }) => api.tasks({ type, skip: pageParam, take: 20 }, signal),
    initialPageParam: 0,
    getNextPageParam: nextPageOffset,
    staleTime: 0,
    refetchInterval: (query) => (open && active.length && !query.state.error ? 1500 : false),
  });
  const records = [
    ...new Map(
      history.data?.pages.flatMap((page) => page.tasks).map((task) => [task.taskId, task]),
    ).values(),
  ];
  const Icon = {
    scan: ScanLine,
    upload: Upload,
    'metadata-refresh': RefreshCw,
    'face-recognition': ScanFace,
  }[type];
  const latest = active.at(-1) ?? history.data?.pages[0]?.tasks[0];
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} asChild>
      <Card data-task-type={type}>
        <CardHeader className="relative">
          <CardTitle>
            <h3 className="flex items-center gap-3">
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              <Collapsible.Trigger className="text-left after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring">
                {t(taskLabels[type])}
              </Collapsible.Trigger>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'ml-auto size-4 shrink-0 transition-transform motion-reduce:transition-none',
                  open && 'rotate-180',
                )}
              />
            </h3>
          </CardTitle>
          <CardDescription>{t(taskHints[type])}</CardDescription>
          <div className="mt-3 flex flex-col gap-3">
            {active.length > 1 && (
              <p className="text-xs text-muted-foreground">
                {t('activeTaskCount', { count: active.length })}
              </p>
            )}
            {latest ? (
              <TaskSummary task={latest} />
            ) : history.isPending ? (
              <SectionSkeleton />
            ) : (
              history.isSuccess && <EmptyText>{t('noTasks')}</EmptyText>
            )}
          </div>
        </CardHeader>
        {history.error && !history.isFetchNextPageError && (
          <CardContent>
            <ErrorNotice error={history.error} retry={() => void history.refetch()} />
          </CardContent>
        )}
        <Collapsible.Content asChild>
          <CardContent className="flex flex-col gap-4">
            <h4 className="text-sm font-medium">{t('taskHistory')}</h4>
            {history.isPending && <SectionSkeleton variant="list" />}
            {history.isSuccess && records.length === 0 && (
              <EmptyState icon={History} title={t('noTasks')} />
            )}
            <ul aria-label={t('taskHistory')} className="divide-y">
              {records.map((task) => (
                <li key={task.taskId}>
                  <Link
                    href={`/settings/tasks/${task.taskId}`}
                    aria-label={`${t(taskLabels[type])} · ${task.taskId} · ${t(task.status)}`}
                    className="flex items-center gap-3 rounded-sm py-4 transition-colors hover:bg-muted"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <span className="font-mono text-sm">{task.taskId}</span>
                        <TaskStatus status={task.status} />
                        {taskPercentage(task) !== null && (
                          <span className="text-xs tabular-nums">{taskPercentage(task)}%</span>
                        )}
                      </div>
                      <TaskUpdatedAt task={task} />
                    </div>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
            <InfiniteScroll query={history} />
          </CardContent>
        </Collapsible.Content>
      </Card>
    </Collapsible.Root>
  );
}

export default function TasksPage() {
  const t = useTranslations();
  const activity = useTaskActivity();
  return (
    <section aria-labelledby="tasks-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id="tasks-title" className="text-xl font-medium">
          {t('tasks')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('taskCenterHint')}</p>
      </header>
      <ErrorNotice error={activity.error} retry={() => void activity.refetch()} />
      <div className="flex flex-col gap-4">
        {taskTypeSchema.options.map((type) => (
          <TaskTypeCard key={type} type={type} />
        ))}
      </div>
    </section>
  );
}
