'use client';

import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  ListChecks,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useButtonShortcut } from '@/hooks/use-shortcut';
import { isTaskActive, needsAcknowledgement, taskLabels, taskPercentage } from '@/lib/task-state';
import { cn } from '@/lib/utils';
import type { TaskDto } from '@day-r/dto';

import { EmptyState, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { TaskStatus, useTaskActivity } from './tasks';
import { Button } from './ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';
import { morphTransition, TaskAnchorContext } from './ui/morph-origin';

function TaskPreview({ task }: { task: TaskDto }) {
  const t = useTranslations();
  const format = useFormatter();
  const active = isTaskActive(task);
  const percentage = active ? taskPercentage(task) : null;
  const progress =
    task.status !== 'running'
      ? null
      : task.phase === 'discovering'
        ? t('taskDiscovering')
        : task.phase === 'reconciling'
          ? t('taskReconciling')
          : task.phase === 'downloading'
            ? t('semantic.downloading', { percent: percentage ?? 0 })
            : percentage === null
              ? t('taskPreparing')
              : format.number(percentage / 100, { style: 'percent' });

  return (
    <li className="min-w-0">
      <DialogClose asChild>
        <Link
          href={`/settings/tasks/${task.taskId}`}
          className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-medium wrap-anywhere">{t(taskLabels[task.type])}</span>
            <span className="truncate text-xs text-muted-foreground" title={task.taskId}>
              {task.taskId}
            </span>
          </span>
          <span className="flex max-w-28 flex-col items-end text-right">
            <TaskStatus status={task.status} compact />
            {progress && (
              <span className="text-xs text-muted-foreground tabular-nums">{progress}</span>
            )}
          </span>
          <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
        </Link>
      </DialogClose>
      {active && (
        <progress
          className="sr-only"
          aria-label={t('processed')}
          value={percentage ?? undefined}
          max={100}
        />
      )}
    </li>
  );
}

function TaskPreviewGroup({ title, tasks }: { title: string; tasks: TaskDto[] }) {
  const id = useId();
  return (
    <section className="flex min-w-0 flex-col gap-1.5" aria-labelledby={id}>
      <h3 id={id} className="text-sm font-medium text-muted-foreground">
        {title}
      </h3>
      <ul className="rounded-xl border p-0.5">
        {tasks.map((task) => (
          <TaskPreview key={task.taskId} task={task} />
        ))}
      </ul>
    </section>
  );
}

export function TaskBar({ onOpen, onIdleClose }: { onOpen: () => void; onIdleClose: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const shortcut = useButtonShortcut('global', 'j');
  const t = useTranslations();
  const activity = useTaskActivity();
  // The activity API returns oldest first, including the database ID tie-breaker.
  const tasks = [...(activity.data?.tasks ?? [])].reverse();
  const [open, setOpen] = useState(false);
  const [retained, setRetained] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [viewed, setViewed] = useState<TaskDto[]>([]);
  const layoutId = useId();
  const anchor = useMemo(() => ({ layoutId, setExpanded }), [layoutId]);
  const reducedMotion = useReducedMotion();
  const results = [
    ...new Map([...viewed, ...activity.notifications].map((task) => [task.taskId, task])).values(),
  ]
    .reverse()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const issues = results.filter(needsAcknowledgement);
  const { acknowledgeTasks } = activity;
  const groups = (['failed', 'partial', 'running', 'cancelled', 'completed'] as const)
    .map((status) => ({
      status,
      count:
        status === 'running'
          ? tasks.length
          : results.filter((task) => task.status === status).length,
    }))
    .filter(({ count }) => count > 0);
  const primary = groups[0];
  const status = activity.isError ? 'error' : (primary?.status ?? 'completed');
  const label = activity.isError
    ? t('taskStatusUnavailable')
    : groups.map(({ status, count }) => t('taskBarSummary', { status, count })).join(' · ');
  const Icon = {
    error: CircleAlert,
    failed: CircleX,
    partial: TriangleAlert,
    running: LoaderCircle,
    completed: CircleCheck,
    cancelled: CircleX,
  }[status];
  const visible = tasks.length > 0 || activity.notifications.length > 0 || activity.isError;
  const visibleRef = useRef(visible);
  useLayoutEffect(() => {
    // Exiting dialogs retain their props; focus restoration needs current visibility.
    visibleRef.current = visible;
  }, [visible]);
  if (!visible && !retained) return null;
  return (
    <TaskAnchorContext value={anchor}>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
          // Keep the snapshot through the closing morph, including arrivals while open.
          setViewed(results.slice().reverse());
          acknowledgeTasks(
            results.filter((task) => !needsAcknowledgement(task)).map((task) => task.taskId),
          );
          if (value) {
            onOpen();
            setRetained(true);
          }
        }}
      >
        <m.div
          layout
          layoutRoot
          data-slot="task-bar"
          data-expanded={expanded}
          data-task-status={status}
          className="relative isolate shrink-0 rounded-full border border-transparent p-1"
        >
          <m.div
            layoutId={layoutId}
            className={cn(
              'glass pointer-events-none absolute inset-0 -z-10',
              status === 'completed' && 'ring-1 ring-success/40',
              status === 'partial' && 'ring-1 ring-warning/40',
              (status === 'failed' || status === 'error') && 'ring-1 ring-destructive/40',
            )}
            style={{ borderRadius: 24 }}
            transition={morphTransition}
          />
          <m.div
            className="bar-controls"
            inert={expanded}
            aria-hidden={expanded || undefined}
            initial={false}
            animate={{ opacity: expanded ? 0 : 1 }}
            transition={{
              duration: reducedMotion ? 0 : 0.12,
              delay: reducedMotion || expanded ? 0 : 0.08,
            }}
          >
            <DialogTrigger asChild>
              <IconButton
                {...shortcut}
                label={label || t('taskActivity')}
                className="sm:w-auto sm:gap-2 sm:px-3"
              >
                <Icon
                  className={cn(
                    status === 'running' && 'animate-spin motion-reduce:animate-none',
                    status === 'completed' && 'text-success',
                    status === 'partial' && 'text-warning',
                    (status === 'failed' || status === 'error') && 'text-destructive',
                  )}
                />
                {!activity.isError && primary && (
                  <span aria-hidden="true" className="hidden text-xs tabular-nums sm:inline">
                    {issues.length > 0 ? issues.length : primary.count}
                  </span>
                )}
              </IconButton>
            </DialogTrigger>
          </m.div>
        </m.div>
        <DialogContent
          morphFrom="tasks"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            titleRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            if (!visibleRef.current) {
              event.preventDefault();
              onIdleClose();
            }
          }}
          onMorphExitComplete={() => {
            setRetained(false);
            setViewed([]);
          }}
        >
          <DialogHeader>
            <DialogTitle ref={titleRef} tabIndex={-1}>
              {t('taskActivity')}
            </DialogTitle>
            <DialogDescription>{t('activeTasksHint')}</DialogDescription>
          </DialogHeader>
          <ErrorNotice error={activity.error} retry={() => void activity.refetch()} />
          {activity.isSuccess && tasks.length === 0 && results.length === 0 && (
            <EmptyState icon={ListChecks} title={t('noActiveTasks')} />
          )}
          {tasks.length > 0 && <TaskPreviewGroup title={t('activeTasks')} tasks={tasks} />}
          {results.length > 0 && <TaskPreviewGroup title={t('taskResults')} tasks={results} />}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {issues.length > 0 && (
              <DialogClose asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-full"
                  onClick={() => acknowledgeTasks(issues.map((task) => task.taskId))}
                >
                  {t('readTaskIssues', { count: issues.length })}
                </Button>
              </DialogClose>
            )}
            <DialogClose asChild>
              <Button asChild size="sm" className="rounded-full">
                <Link href="/settings/tasks">{t('viewTaskCenter')}</Link>
              </Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </TaskAnchorContext>
  );
}
