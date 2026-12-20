import {
  ChevronDown,
  Images,
  RefreshCw,
  ScanFace,
  ScanLine,
  ScanSearch,
  Upload,
} from 'lucide-react';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';

import { TaskStatus, TaskUpdatedAt } from '@/components/tasks/tasks';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { morphTransition } from '@/components/ui/morph-origin';
import { isTaskActive, taskHints, taskLabels, taskPercentage } from '@/lib/task-state';
import { cn } from '@/lib/utils';
import type { TaskDto } from '@day-r/dto';

import styles from './task-card.module.css';

const icons = {
  scan: ScanLine,
  preview: Images,
  upload: Upload,
  'metadata-refresh': RefreshCw,
  'face-recognition': ScanFace,
  'semantic-index': ScanSearch,
};

export function WaterLevel({ value }: { value: number }) {
  return (
    <div
      aria-hidden
      className={styles.water}
      style={{ transform: `translateY(${100 - value}%)` }}
    />
  );
}

export function TaskHistoryPanel({
  id,
  open,
  children,
}: {
  id: string;
  open: boolean;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <m.div
          id={id}
          className="overflow-clip"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={
            reduced ? { duration: 0 } : { height: morphTransition, opacity: { duration: 0.18 } }
          }
        >
          <div className="border-t pt-4">{children}</div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

function TaskCounts({ task }: { task: TaskDto }) {
  const t = useTranslations();
  if (isTaskActive(task) && task.phase === 'discovering')
    return `${t('taskDiscovering')} · ${t('taskFilesProcessed', { count: task.processed })}`;
  if (isTaskActive(task) && task.phase === 'reconciling') return t('taskReconciling');
  if (task.phase === 'downloading') return t('taskModelDownload');
  if (task.status === 'completed') return t('taskFilesProcessed', { count: task.processed });
  if (task.status === 'partial') {
    if (task.errorCode === 'animationLimit') return t('taskErrors.animationLimit');
    if (task.failed === 0) return t('taskCleanupIncomplete', { count: task.processed });
    return t('taskPartialResult', {
      success: task.success,
      failed: task.failed,
      skipped: task.skipped,
    });
  }
  if (task.status === 'failed' && task.total > 0 && task.failed === task.total) {
    return t('taskFilesFailed', { count: task.failed });
  }
  if (taskPercentage(task) === null) {
    return t(isTaskActive(task) ? 'taskPreparing' : 'taskProgressUnavailable');
  }
  return t('taskProgress', { processed: task.processed, total: task.total });
}

export function TaskCard({
  type,
  task,
  activeCount,
  open,
  onToggle,
  empty,
  error,
  children,
}: {
  type: TaskDto['type'];
  task: TaskDto | undefined;
  activeCount: number;
  open: boolean;
  onToggle: () => void;
  empty: ReactNode;
  error: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations();
  const id = useId();
  const percentage = task ? taskPercentage(task) : null;
  const done = task?.status === 'completed';
  const active = task && isTaskActive(task);
  const Icon = icons[type];
  return (
    <Card
      data-task-type={type}
      className={cn(
        'gap-0 overflow-clip rounded-2xl py-0 motion-safe:transition-shadow',
        !open && 'shadow-none',
      )}
    >
      <CardHeader className="relative isolate overflow-clip p-5" data-done={!active}>
        {percentage !== null && <WaterLevel value={percentage} />}
        <CardTitle>
          <h3 className="flex flex-wrap items-center gap-2">
            <Icon aria-hidden className="size-4.5 shrink-0 text-muted-foreground" />
            <button
              type="button"
              aria-expanded={open}
              aria-controls={open ? id : undefined}
              onClick={onToggle}
              className="text-left after:absolute after:inset-0 hover:after:bg-foreground/5 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset active:after:bg-foreground/10 motion-safe:after:transition-colors"
            >
              {t(taskLabels[type])}
            </button>
            {task && !done && task.status !== 'running' && (
              <TaskStatus status={task.status} compact />
            )}
            <ChevronDown
              aria-hidden
              className={cn(
                'ml-auto size-4 text-muted-foreground transition-transform motion-reduce:transition-none',
                open && 'rotate-180',
              )}
            />
          </h3>
        </CardTitle>
        <CardDescription className="text-xs">{t(taskHints[type])}</CardDescription>
        <div className="mt-5 flex flex-col gap-1 text-sm tabular-nums">
          {activeCount > 1 && (
            <p className="text-xs text-muted-foreground">
              {t('activeTaskCount', { count: activeCount })}
            </p>
          )}
          {task ? (
            <>
              <span>
                <TaskCounts task={task} />
              </span>
              <TaskUpdatedAt task={task} />
              {(done || task.status === 'running') && (
                <span className="sr-only">{t(task.status)}</span>
              )}
              {(active || percentage !== null) && (
                <progress
                  className="sr-only"
                  aria-label={t('processed')}
                  value={percentage ?? undefined}
                  max={100}
                />
              )}
            </>
          ) : (
            empty
          )}
        </div>
        {percentage !== null && (
          <div
            aria-hidden
            className={cn(styles.number, styles.compact)}
            data-variant={task?.status}
            data-percent={`${percentage}%`}
          >
            <span>{percentage}%</span>
          </div>
        )}
      </CardHeader>
      {error}
      <TaskHistoryPanel id={id} open={open}>
        {children}
      </TaskHistoryPanel>
    </Card>
  );
}
