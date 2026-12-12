'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect } from 'react';

import { ErrorNotice, Loading } from '@/components/feedback';
import { TaskDetails, TaskProgress, TaskStatus, useTaskActivity } from '@/components/tasks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { isTaskActive } from '@/lib/task-state';

export default function TaskDetailPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const t = useTranslations();
  const { acknowledgeTasks, notifications } = useTaskActivity();
  const query = useQuery({
    queryKey: ['tasks', 'detail', taskId],
    queryFn: ({ signal }) => api.taskById(taskId, signal),
    staleTime: 0,
    refetchInterval: (query) =>
      !query.state.error && (!query.state.data || isTaskActive(query.state.data)) ? 1500 : false,
  });
  const task = query.data;
  useEffect(() => {
    if (task && !isTaskActive(task)) acknowledgeTasks([task.taskId]);
  }, [task, notifications, acknowledgeTasks]);
  return (
    <section aria-labelledby="task-detail-title" className="flex flex-col gap-6">
      <Button asChild variant="ghost" className="hidden self-start rounded-full sm:inline-flex">
        <Link href="/settings/tasks">
          <ArrowLeft data-icon="inline-start" />
          {t('backToTasks')}
        </Link>
      </Button>
      <header className="flex flex-col gap-2">
        <h2 id="task-detail-title" className="text-xl font-medium">
          {t('taskDetails')}
        </h2>
        <p className="break-all font-mono text-sm text-muted-foreground">{taskId}</p>
      </header>
      {query.isPending && <Loading />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {task && (
        <Card>
          <CardHeader>
            <CardTitle>{t(task.type === 'scan' ? 'scan' : 'upload')}</CardTitle>
            <CardDescription>
              {t(task.type === 'scan' ? 'scanTaskHint' : 'uploadTaskHint')}
            </CardDescription>
            <TaskStatus status={task.status} />
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <TaskProgress task={task} />
            <TaskDetails task={task} />
          </CardContent>
        </Card>
      )}
    </section>
  );
}
