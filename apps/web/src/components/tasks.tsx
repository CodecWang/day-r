import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  CircleCheck,
  CircleX,
  Clock3,
  LoaderCircle,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { watchTasks } from '@/lib/task-events';
import { isTaskActive, taskPercentage } from '@/lib/task-state';
import { cn } from '@/lib/utils';
import { storageLabels, type TaskDto } from '@day-r/dto';

import { DateTime, RelativeTime } from './date-time';
import { EmptyText, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { ActionButton, SectionSkeleton } from './loading';
import { useSession } from './session';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { FieldError } from './ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { useNotify } from './ui/sonner';

function useActivityQuery(cursor: { current: string | undefined }) {
  const client = useQueryClient();
  const [connected, setConnected] = useState(false);
  useEffect(
    () =>
      watchTasks(setConnected, () => {
        const queryKey = ['tasks', 'activity'];
        if (client.isFetching({ queryKey })) return false;
        void client.invalidateQueries({ queryKey });
        return true;
      }),
    [client],
  );
  return useQuery({
    queryKey: ['tasks', 'activity'],
    queryFn: ({ signal }) => api.taskActivity(cursor.current, signal),
    refetchInterval: (query) =>
      connected && !query.state.error ? 30000 : query.state.data?.tasks.length ? 1500 : 5000,
    staleTime: 0,
  });
}

type TaskActivity = ReturnType<typeof useActivityQuery> & {
  notifications: TaskDto[];
  acknowledgeTasks: (ids: string[]) => void;
};
const TaskActivityContext = createContext<TaskActivity | null>(null);

export function TaskProvider({ children }: { children: React.ReactNode }) {
  const cursorRef = useRef<string | undefined>(undefined);
  const seenRef = useRef(new Set<string>());
  const activeRef = useRef(new Set<string>());
  const lastRefreshRef = useRef(0);
  const query = useActivityQuery(cursorRef);
  const client = useQueryClient();
  const notifications = useAppStore((state) => state.taskNotifications);
  const notifyTasks = useAppStore((state) => state.notifyTasks);
  const acknowledgeTasks = useAppStore((state) => state.acknowledgeTasks);
  useEffect(() => {
    if (!query.data) return;
    const active = query.data.tasks;
    for (const task of active) {
      client.setQueryData(['tasks', 'detail', task.taskId], task);
      if (!activeRef.current.has(task.taskId)) {
        void client.invalidateQueries({ queryKey: ['tasks', 'history', task.type] });
      }
    }
    activeRef.current = new Set(active.map((task) => task.taskId));
    if (
      active.some(
        (task) =>
          ['scan', 'upload', 'preview'].includes(task.type) &&
          (task.success > 0 || task.updated > 0),
      ) &&
      Date.now() - lastRefreshRef.current > 2000
    ) {
      lastRefreshRef.current = Date.now();
      void client.invalidateQueries({ queryKey: ['photos'] }, { cancelRefetch: false });
      if (active.some((task) => task.type === 'preview')) {
        void client.invalidateQueries({ queryKey: ['photo'] }, { cancelRefetch: false });
      }
    }
    const key = (task: TaskDto) => `${task.taskId}:${task.updatedAt}:${task.status}`;
    const newResults = query.data.finished.filter((task) => !seenRef.current.has(key(task)));
    if (cursorRef.current !== undefined && newResults.length) {
      notifyTasks(newResults);
      void Promise.all([
        ...['photos', 'photo', 'albums', 'album'].map((name) =>
          client.invalidateQueries({ queryKey: [name] }),
        ),
        client.invalidateQueries({ queryKey: ['tasks', 'history'] }),
        client.invalidateQueries({ queryKey: ['tasks', 'detail'] }),
        ...(newResults.some((task) => task.type === 'scan')
          ? ['content-sources', 'tags', 'people'].map((name) =>
              client.invalidateQueries({ queryKey: [name] }),
            )
          : []),
        ...(newResults.some((task) => task.type === 'face-recognition')
          ? ['people', 'face-settings'].map((name) =>
              client.invalidateQueries({ queryKey: [name] }),
            )
          : []),
      ]);
    }
    cursorRef.current = query.data.completionCursor;
    seenRef.current = new Set(query.data.finished.map(key));
  }, [query.data, client, notifyTasks]);
  return (
    <TaskActivityContext value={{ ...query, notifications, acknowledgeTasks }}>
      {children}
    </TaskActivityContext>
  );
}

export function useTaskActivity() {
  const query = useContext(TaskActivityContext);
  if (!query) throw new Error('TaskProvider is required');
  return query;
}

export function TaskStatus({
  status,
  iconOnly = false,
  compact = false,
}: {
  status: TaskDto['status'];
  iconOnly?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations();
  const Icon = {
    pending: Clock3,
    running: LoaderCircle,
    completed: CircleCheck,
    partial: TriangleAlert,
    failed: CircleX,
    cancelled: Ban,
  }[status];
  return (
    <span
      title={iconOnly ? t(status) : undefined}
      className={cn(
        'inline-flex items-center',
        compact ? 'gap-1 text-xs font-medium' : 'gap-2 text-sm',
        status === 'completed' && 'text-success',
        status === 'partial' && 'text-warning',
        status === 'failed' && 'text-destructive',
      )}
    >
      <Icon aria-hidden="true" className={cn('shrink-0', compact ? 'size-3.5' : 'size-4')} />
      {iconOnly ? <span className="sr-only">{t(status)}</span> : t(status)}
    </span>
  );
}

export function TaskUpdatedAt({ task }: { task: TaskDto }) {
  const t = useTranslations();
  return (
    <p className="text-xs text-muted-foreground">
      {t('taskUpdatedAt')} <RelativeTime value={task.updatedAt} />
    </p>
  );
}

export function TaskProgress({
  task,
}: {
  task: Pick<TaskDto, 'status' | 'processed' | 'total'> & { phase?: string | null };
}) {
  const t = useTranslations();
  const percentage = taskPercentage(task);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        <span className="font-medium">
          {task.phase === 'discovering' && isTaskActive(task)
            ? t('taskDiscovering')
            : task.phase === 'reconciling' && isTaskActive(task)
              ? t('taskReconciling')
              : percentage === null
                ? t(isTaskActive(task) ? 'taskPreparing' : 'taskProgressUnavailable')
                : `${percentage}%`}
        </span>
        <span className="text-muted-foreground">
          {task.total === 0
            ? t('taskFilesProcessed', { count: task.processed })
            : t('taskProgress', { processed: task.processed, total: task.total })}
        </span>
      </div>
      {(percentage !== null || isTaskActive(task)) && (
        <progress
          aria-label={t('processed')}
          className={cn(
            'h-1.5 w-full overflow-hidden rounded-full accent-primary',
            percentage !== null &&
              'appearance-none bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary',
          )}
          value={percentage ?? undefined}
          max={100}
        />
      )}
    </div>
  );
}

export function TaskDetails({ task }: { task: TaskDto }) {
  const t = useTranslations();
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 text-xs">
        {(task.type === 'scan'
          ? ([
              'success',
              'unchanged',
              'duplicates',
              'updated',
              'failed',
              'removed',
              'skipped',
            ] as const)
          : (['success', 'failed', 'skipped'] as const)
        ).map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <dt className="text-muted-foreground">
              {t(
                task.type === 'scan' && key === 'success'
                  ? 'taskNew'
                  : task.type === 'scan' && key === 'skipped'
                    ? 'taskExisting'
                    : key,
              )}
            </dt>
            <dd>{format.number(task[key])}</dd>
          </div>
        ))}
        {task.scanTrigger && (
          <div className="col-span-2 flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">{t('scanTrigger')}</dt>
            <dd>{t(`scanTriggers.${task.scanTrigger}`)}</dd>
          </div>
        )}
        {(['createdAt', 'updatedAt'] as const).map((key) => (
          <div key={key} className="col-span-2 flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              {t(key === 'createdAt' ? 'taskCreatedAt' : 'taskUpdatedAt')}
            </dt>
            <dd>
              <DateTime value={task[key]} />
            </dd>
          </div>
        ))}
      </dl>
      {task.type === 'scan' && (
        <p className="text-xs text-muted-foreground">{t('scanCountsHint')}</p>
      )}
      {task.status === 'partial' && task.failed === 0 && !task.errorCode && (
        <Alert variant="warning">{t('cleanupIncomplete')}</Alert>
      )}
      {(task.status === 'failed' ||
        (task.status === 'partial' && (task.failed > 0 || task.errorCode))) && (
        <Alert variant={task.status === 'partial' ? 'warning' : 'error'}>
          {task.errorCode ? t(`taskErrors.${task.errorCode}`) : t('taskFailureHint')}
          {task.errorItem && <p>{t('taskErrorExample', { item: task.errorItem })}</p>}
        </Alert>
      )}
    </div>
  );
}

interface UploadController {
  openFilePicker: (trigger: HTMLElement | null, onReturn?: () => void) => void;
  dropFiles: (files: File[], hasDirectory: boolean, origin: HTMLElement | null) => Error | null;
  isPending: boolean;
}

const UploadContext = createContext<UploadController | null>(null);

export function useUploadController() {
  const controller = useContext(UploadContext);
  if (!controller) throw new Error('UploadProvider is required');
  return controller;
}

export function UploadProvider({
  albumId,
  children,
}: {
  albumId?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations();
  const inputRef = useRef<HTMLInputElement>(null);
  const { systemAdmin } = useSession().user;
  const triggerRef = useRef<HTMLElement>(null);
  const filePickerReturnRef = useRef<(() => void) | null>(null);
  const dialogReturnRef = useRef<(() => void) | null>(null);
  const returningToCallerRef = useRef(false);
  const morphExitCompleteRef = useRef(false);
  const dialogCloseAutoFocusCompleteRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [selectedDir, setSelectedDir] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const notify = useNotify();
  const exceedsLimit =
    selectedFiles.length > 10 || selectedFiles.some((file) => file.size > 50 * 1024 * 1024);
  const client = useQueryClient();
  const sources = useQuery({
    queryKey: ['content-sources'],
    queryFn: api.contentSources,
    enabled: open,
    select: ({ sources }) => {
      const labels = storageLabels(sources.map(({ path }) => path));
      return sources
        .map(({ path, enabled }, index) => ({ path, enabled, label: labels[index] }))
        .filter(({ enabled }) => enabled);
    },
  });
  const directories = sources.data;
  const finishDialogReturn = () => {
    if (!morphExitCompleteRef.current || !dialogCloseAutoFocusCompleteRef.current) return;
    const onReturn = dialogReturnRef.current;
    dialogReturnRef.current = null;
    onReturn?.();
  };
  const returnFromFilePicker = () => {
    const onReturn = filePickerReturnRef.current;
    filePickerReturnRef.current = null;
    onReturn?.();
    if (onReturn) requestAnimationFrame(() => triggerRef.current?.focus());
  };
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.addEventListener('cancel', returnFromFilePicker);
    return () => element.removeEventListener('cancel', returnFromFilePicker);
  }, []);
  const targetDir =
    (directories?.length === 1
      ? directories[0].path
      : directories?.find(({ path }) => path === selectedDir)?.path) ?? '';
  const canUpload = !sources.isFetching && !sources.isError && targetDir !== '' && !exceedsLimit;
  const mutation = useMutation({
    mutationFn: async ({ files, targetDir }: { files: File[]; targetDir: string }) => {
      if (!canUpload) throw new Error(t('chooseUploadDirectory'));
      const body = new FormData();
      body.append('targetDir', targetDir);
      for (const file of files) body.append('files', file);
      if (albumId) body.append('albumIds', JSON.stringify([albumId]));
      return api.upload(body);
    },
    onSuccess: async () => {
      if (!returningToCallerRef.current) notify.info('upload', t('uploadHint'));
      setOpen(false);
      setSelectedFiles([]);
      setSelectedDir('');
      await client.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
  const controller: UploadController = {
    openFilePicker: (button, onReturn) => {
      triggerRef.current = button ?? null;
      returningToCallerRef.current = !!onReturn;
      filePickerReturnRef.current = onReturn ?? null;
      morphExitCompleteRef.current = false;
      dialogCloseAutoFocusCompleteRef.current = false;
      inputRef.current?.click();
    },
    dropFiles: (files, hasDirectory, origin) => {
      if (open || mutation.isPending) return new Error(t('uploadAlreadyInProgress'));
      const imagesOnly = files.every(
        (file) =>
          file.type.startsWith('image/') ||
          ((!file.type || file.type === 'application/octet-stream') &&
            /\.hei[cf]$/i.test(file.name)),
      );
      if (hasDirectory || !imagesOnly) {
        return new Error(t('dropImagesOnly'));
      }
      if (!files.length) return new Error(t('dropImagesOnly'));
      triggerRef.current = origin;
      returningToCallerRef.current = false;
      filePickerReturnRef.current = null;
      dialogReturnRef.current = null;
      setSelectedFiles(files);
      setOpen(true);
      mutation.reset();
      return null;
    },
    isPending: mutation.isPending,
  };
  return (
    <UploadContext.Provider value={controller}>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,.heic,.heif"
        multiple
        disabled={mutation.isPending}
        aria-label={t('upload')}
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length) {
            if (filePickerReturnRef.current) {
              dialogReturnRef.current = filePickerReturnRef.current;
              filePickerReturnRef.current = null;
              morphExitCompleteRef.current = false;
              dialogCloseAutoFocusCompleteRef.current = false;
            }
            setSelectedFiles(files);
            setOpen(true);
            mutation.reset();
          } else {
            returnFromFilePicker();
          }
          event.target.value = '';
        }}
      />
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (mutation.isPending) return;
          setOpen(value);
          if (!value) {
            setSelectedFiles([]);
            setSelectedDir('');
            mutation.reset();
          }
        }}
      >
        <DialogContent
          morphFrom="shell"
          onMorphExitComplete={() => {
            morphExitCompleteRef.current = true;
            finishDialogReturn();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (returningToCallerRef.current) {
              dialogCloseAutoFocusCompleteRef.current = true;
              finishDialogReturn();
            } else {
              triggerRef.current?.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('upload')}</DialogTitle>
            <DialogDescription>{t('uploadDirectoryHint')}</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('uploadSelected', { count: selectedFiles.length })}
          </p>
          {exceedsLimit && <FieldError id="upload-limit">{t('uploadLimit')}</FieldError>}
          {sources.isPending && <SectionSkeleton variant="text" />}
          <ErrorNotice
            error={sources.error}
            message={sources.error?.name === 'ZodError' ? t('invalidDirectories') : undefined}
            busy={sources.isFetching}
            retry={() => void sources.refetch()}
          />
          {!sources.isError && directories?.length === 0 && (
            <EmptyText>{t('uploadNeedsSource')}</EmptyText>
          )}
          {!sources.isError && !!directories?.length && (
            <Select
              value={targetDir}
              onValueChange={(dir) => {
                setSelectedDir(dir);
                if (mutation.isError) mutation.reset();
              }}
              disabled={mutation.isPending || sources.isFetching}
            >
              <SelectTrigger aria-label={t('uploadDirectory')} className="w-full min-w-0">
                <SelectValue placeholder={t('chooseUploadDirectory')} />
              </SelectTrigger>
              <SelectContent position="popper" className="max-w-[calc(100vw-2rem)]">
                <SelectGroup>
                  {directories.map(({ path, label }) => (
                    <SelectItem key={path} value={path} className="break-all">
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
          <ErrorNotice error={mutation.error} />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" className="rounded-full" disabled={mutation.isPending}>
                {t('cancel')}
              </Button>
            </DialogClose>
            {!sources.isError && directories?.length === 0 ? (
              systemAdmin && (
                <Button asChild className="rounded-full">
                  <Link href="/settings/sources">{t('contentSources')}</Link>
                </Button>
              )
            ) : (
              <>
                <Button
                  variant="outline"
                  className="rounded-full"
                  aria-describedby={exceedsLimit ? 'upload-limit' : undefined}
                  disabled={mutation.isPending}
                  onClick={() => inputRef.current?.click()}
                >
                  {t('chooseMorePhotos')}
                </Button>
                <ActionButton
                  className="rounded-full"
                  busy={mutation.isPending}
                  icon={Upload}
                  disabled={!canUpload || !selectedFiles.length}
                  onClick={() => mutation.mutate({ files: selectedFiles, targetDir })}
                >
                  {t('uploadSelected', {
                    count: selectedFiles.length,
                  })}
                </ActionButton>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {children}
    </UploadContext.Provider>
  );
}

export function UploadButton({
  'aria-keyshortcuts': shortcut,
  compact = false,
  disabled = false,
  variant,
  onBeforeOpenFilePicker,
  onFilePickerReturn,
}: {
  'aria-keyshortcuts'?: string;
  compact?: boolean;
  disabled?: boolean;
  variant?: React.ComponentProps<typeof Button>['variant'];
  onBeforeOpenFilePicker?: () => void;
  onFilePickerReturn?: () => void;
}) {
  const t = useTranslations();
  const { openFilePicker, isPending } = useUploadController();
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      {compact ? (
        <IconButton
          ref={triggerRef}
          label={t('upload')}
          aria-keyshortcuts={shortcut}
          variant={variant ?? 'ghost'}
          className="sm:w-auto sm:gap-2 sm:px-3"
          disabled={disabled || isPending}
          onClick={() => {
            onBeforeOpenFilePicker?.();
            openFilePicker(triggerRef.current, onFilePickerReturn);
          }}
        >
          <Upload />
          <span className="hidden sm:inline">{t('uploadAction')}</span>
        </IconButton>
      ) : (
        <IconButton
          ref={triggerRef}
          label={t('upload')}
          size="default"
          variant={variant ?? 'default'}
          className="rounded-full"
          disabled={disabled || isPending}
          onClick={() => {
            onBeforeOpenFilePicker?.();
            openFilePicker(triggerRef.current, onFilePickerReturn);
          }}
        >
          <Upload className="size-4" />
          {t('uploadAction')}
        </IconButton>
      )}
    </>
  );
}
