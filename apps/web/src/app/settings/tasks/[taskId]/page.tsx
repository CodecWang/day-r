'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { CopyButton } from '@/components/copy-button';
import { ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { SectionSkeleton } from '@/components/loading';
import { TaskDetails, TaskProgress, TaskStatus, useTaskActivity } from '@/components/tasks/tasks';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useButtonShortcut } from '@/hooks/use-shortcut';
import { getTask } from '@/lib/api/tasks';
import { navigateBackFromCollection } from '@/lib/photo-search';
import { isTaskActive, needsAcknowledgement, taskHints, taskLabels } from '@/lib/task-state';

export default function TaskDetailPage() {
  const back = useButtonShortcut<HTMLAnchorElement>('page', 'b');
  const { taskId } = useParams<{ taskId: string }>();
  const t = useTranslations();
  const [copyFailed, setCopyFailed] = useState(false);
  const { acknowledgeTasks, notifications } = useTaskActivity();
  const query = useQuery({
    queryKey: ['tasks', 'detail', taskId],
    queryFn: ({ signal }) => getTask(taskId, signal),
    staleTime: 0,
  });
  const task = query.data;
  useEffect(() => {
    if (task && !isTaskActive(task) && !needsAcknowledgement(task)) acknowledgeTasks([task.taskId]);
  }, [task, notifications, acknowledgeTasks]);
  return (
    <section aria-labelledby="task-detail-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <IconButton asChild label={t('backToTasks')} className="hidden sm:inline-flex">
            <Link href="/settings/tasks" replace onNavigate={navigateBackFromCollection} {...back}>
              <ArrowLeft />
            </Link>
          </IconButton>
          <h2 id="task-detail-title" className="text-xl font-medium">
            {t('taskDetails')}
          </h2>
        </div>
        <div className="group -ml-2 flex items-center gap-1 self-start rounded-full py-1 pr-1 pl-2 text-muted-foreground transition-colors duration-200 ease-out focus-within:bg-accent focus-within:text-accent-foreground hover:bg-accent hover:text-accent-foreground motion-reduce:transition-none sm:ml-9 dark:focus-within:bg-accent/50 dark:hover:bg-accent/50">
          <code className="text-sm break-all select-all">{taskId}</code>
          <CopyButton
            text={taskId}
            label={t('copyTaskId')}
            copiedLabel={t('taskIdCopied')}
            onFailureChange={setCopyFailed}
            revealOnHover
          />
        </div>
        {copyFailed && <Alert>{t('taskIdCopyFailed')}</Alert>}
      </header>
      {query.isPending && <SectionSkeleton />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {task && (
        <Card>
          <CardHeader>
            <CardTitle>{t(taskLabels[task.type])}</CardTitle>
            <CardDescription>{t(taskHints[task.type])}</CardDescription>
            <TaskStatus status={task.status} />
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <TaskProgress task={task} />
            <TaskDetails task={task} />
            {needsAcknowledgement(task) &&
              notifications.some((item) => item.taskId === task.taskId) && (
                <Button
                  className="self-start rounded-full"
                  variant="outline"
                  onClick={() => acknowledgeTasks([task.taskId])}
                >
                  {t('markTaskRead')}
                </Button>
              )}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
