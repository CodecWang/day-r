'use client';

import {
  CircleAlert,
  CircleCheck,
  CircleX,
  ListChecks,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { needsAcknowledgement, taskLabels } from '@/lib/task-state';
import { cn } from '@/lib/utils';
import type { TaskDto } from '@day-r/dto';

import { EmptyState, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { TaskSummary, useTaskActivity } from './tasks';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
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

function TaskLinkCard({ task }: { task: TaskDto }) {
  const t = useTranslations();
  return (
    <Card className="relative gap-3 py-4">
      <CardHeader className="px-4">
        <CardTitle>
          <DialogClose asChild>
            <Link
              href={`/settings/tasks/${task.taskId}`}
              className="wrap-break-word after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring"
            >
              {t(taskLabels[task.type])} · {task.taskId}
            </Link>
          </DialogClose>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4">
        <TaskSummary task={task} />
      </CardContent>
    </Card>
  );
}

export function TaskBar({ onOpen, onIdleClose }: { onOpen: () => void; onIdleClose: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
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
  const status = activity.isError
    ? 'error'
    : results.some((task) => task.status === 'failed')
      ? 'failed'
      : results.some((task) => task.status === 'partial')
        ? 'partial'
        : tasks.length
          ? 'running'
          : results.some((task) => task.status === 'cancelled')
            ? 'cancelled'
            : 'completed';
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
                label={
                  activity.isError
                    ? t('taskStatusUnavailable')
                    : t('taskBarSummary', {
                        active: tasks.length,
                        unread: activity.notifications.length,
                      })
                }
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
                {!activity.isError && (
                  <span aria-hidden="true" className="hidden text-xs tabular-nums sm:inline">
                    {tasks.length + results.length}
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
          {tasks.length > 0 && <h3 className="text-sm font-medium">{t('activeTasks')}</h3>}
          {tasks.map((task) => (
            <TaskLinkCard key={task.taskId} task={task} />
          ))}
          {results.length > 0 && <h3 className="text-sm font-medium">{t('taskResults')}</h3>}
          {results.map((task) => (
            <TaskLinkCard key={task.taskId} task={task} />
          ))}
          {issues.length > 0 && (
            <DialogClose asChild>
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => {
                  acknowledgeTasks(issues.map((task) => task.taskId));
                }}
              >
                {t('readTaskIssues', { count: issues.length })}
              </Button>
            </DialogClose>
          )}
          <DialogClose asChild>
            <Button asChild variant="outline" className="rounded-full">
              <Link href="/settings/tasks">{t('viewTaskCenter')}</Link>
            </Button>
          </DialogClose>
        </DialogContent>
      </Dialog>
    </TaskAnchorContext>
  );
}
