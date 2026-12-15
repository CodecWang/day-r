'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronRight, History } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { EmptyState, EmptyText, ErrorNotice } from '@/components/feedback';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { SectionSkeleton } from '@/components/loading';
import { TaskCard } from '@/components/task-card';
import { TaskStatus, TaskUpdatedAt, useTaskActivity } from '@/components/tasks';
import { CardContent } from '@/components/ui/card';
import { api, nextPageOffset } from '@/lib/api';
import { taskLabels, taskPercentage } from '@/lib/task-state';
import { taskTypeSchema, type TaskDto } from '@day-r/dto';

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
    refetchInterval: (query) => (open && active.length && !query.state.error ? 1500 : false),
  });
  const records = [
    ...new Map(
      history.data?.pages.flatMap((page) => page.tasks).map((task) => [task.taskId, task]),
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
      <div className="flex flex-wrap items-start gap-4">
        {[0, 1].map((column) => (
          <div key={column} className="flex min-w-0 grow basis-80 flex-col gap-4">
            {taskTypeSchema.options
              .filter((_, index) => index % 2 === column)
              .map((type) => (
                <TaskTypeCard key={type} type={type} />
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}
