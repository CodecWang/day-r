'use client';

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
import { isTaskActive, taskPercentage } from '@/lib/task-state';
import { cn } from '@/lib/utils';
import type { TaskDto } from '@day-r/dto';

import { EmptyText, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { ActionButton, SectionSkeleton } from './loading';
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
  return useQuery({
    queryKey: ['tasks', 'activity'],
    queryFn: ({ signal }) => api.taskActivity(cursor.current, signal),
    refetchInterval: (query) =>
      query.state.error ? false : query.state.data?.tasks.length ? 1500 : 5000,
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
  const query = useActivityQuery(cursorRef);
  const client = useQueryClient();
  const notifications = useAppStore((state) => state.taskNotifications);
  const notifyTasks = useAppStore((state) => state.notifyTasks);
  const acknowledgeTasks = useAppStore((state) => state.acknowledgeTasks);
  useEffect(() => {
    if (!query.data) return;
    const key = (task: TaskDto) => `${task.taskId}:${task.updatedAt}`;
    const newResults = query.data.finished.filter((task) => !seenRef.current.has(key(task)));
    if (cursorRef.current !== undefined && newResults.length) {
      notifyTasks(newResults);
      void Promise.all([
        ...['photos', 'photo', 'albums', 'album'].map((name) =>
          client.invalidateQueries({ queryKey: [name] }),
        ),
        client.invalidateQueries({ queryKey: ['tasks', 'history'] }),
        client.invalidateQueries({ queryKey: ['tasks', 'detail'] }),
        ...(newResults.some((task) => task.type === 'face-recognition')
          ? ['people', 'face-settings'].map((name) =>
              client.invalidateQueries({ queryKey: [name] }),
            )
          : []),
      ]);
    }
    cursorRef.current = query.data.completionCursor;
    for (const task of query.data.finished) seenRef.current.add(key(task));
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
  const format = useFormatter();
  return (
    <p className="text-xs text-muted-foreground">
      {t('taskUpdatedAt')}{' '}
      <time dateTime={task.updatedAt}>
        {format.dateTime(new Date(task.updatedAt), { dateStyle: 'medium', timeStyle: 'medium' })}
      </time>
    </p>
  );
}

export function TaskProgress({ task }: { task: Pick<TaskDto, 'status' | 'processed' | 'total'> }) {
  const t = useTranslations();
  const percentage = taskPercentage(task);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
        <span className="font-medium">
          {percentage === null
            ? t(isTaskActive(task) ? 'taskPreparing' : 'taskProgressUnavailable')
            : `${percentage}%`}
        </span>
        <span className="text-muted-foreground">
          {t('taskProgress', { processed: task.processed, total: task.total })}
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

export function TaskSummary({ task }: { task: TaskDto }) {
  return (
    <div className="flex flex-col gap-3">
      <TaskStatus status={task.status} />
      <TaskProgress task={task} />
      <TaskUpdatedAt task={task} />
    </div>
  );
}

export function TaskDetails({ task }: { task: TaskDto }) {
  const t = useTranslations();
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 text-xs">
        {(['success', 'failed', 'skipped'] as const).map((key) => (
          <div key={key} className="flex flex-col gap-1">
            <dt className="text-muted-foreground">{t(key)}</dt>
            <dd>{format.number(task[key])}</dd>
          </div>
        ))}
        {(['createdAt', 'updatedAt'] as const).map((key) => (
          <div key={key} className="col-span-2 flex flex-wrap justify-between gap-2">
            <dt className="text-muted-foreground">
              {t(key === 'createdAt' ? 'taskCreatedAt' : 'taskUpdatedAt')}
            </dt>
            <dd>
              <time dateTime={task[key]}>
                {format.dateTime(new Date(task[key]), {
                  dateStyle: 'medium',
                  timeStyle: 'medium',
                })}
              </time>
            </dd>
          </div>
        ))}
      </dl>
      {task.status === 'partial' && task.failed === 0 && (
        <Alert variant="warning">{t('cleanupIncomplete')}</Alert>
      )}
      {(task.status === 'failed' || (task.status === 'partial' && task.failed > 0)) && (
        <Alert variant={task.status === 'partial' ? 'warning' : 'error'}>
          {t('taskFailureHint')}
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

class InvalidDirectoriesError extends Error {}

export function UploadProvider({
  albumId,
  children,
}: {
  albumId?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations();
  const inputRef = useRef<HTMLInputElement>(null);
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
  const settings = useQuery({
    queryKey: ['settings'],
    queryFn: api.settings,
    enabled: open,
    select: (data) => {
      const paths = data.photoDirs;
      if (paths === undefined) return [];
      if (
        !Array.isArray(paths) ||
        !paths.every((path) => typeof path === 'string') ||
        paths.some((path) => !path.trim())
      ) {
        throw new InvalidDirectoriesError(t('invalidDirectories'));
      }
      return paths;
    },
  });
  const directories = settings.data;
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
      ? directories[0]
      : directories?.find((dir) => dir === selectedDir)) ?? '';
  const canUpload = !settings.isFetching && !settings.isError && targetDir !== '' && !exceedsLimit;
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
      if (hasDirectory || files.some((file) => !file.type.startsWith('image/'))) {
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
        accept="image/*"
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
          {settings.isPending && <SectionSkeleton variant="text" />}
          <ErrorNotice
            error={settings.error}
            message={
              settings.error instanceof InvalidDirectoriesError
                ? t('invalidDirectories')
                : undefined
            }
            busy={settings.isFetching}
            retry={() => void settings.refetch()}
          />
          {!settings.isError && settings.data?.length === 0 && (
            <EmptyText>{t('uploadNeedsSource')}</EmptyText>
          )}
          {!settings.isError && !!settings.data?.length && (
            <Select
              value={targetDir}
              onValueChange={(dir) => {
                setSelectedDir(dir);
                if (mutation.isError) mutation.reset();
              }}
              disabled={mutation.isPending || settings.isFetching}
            >
              <SelectTrigger aria-label={t('uploadDirectory')} className="w-full min-w-0">
                <SelectValue placeholder={t('chooseUploadDirectory')} />
              </SelectTrigger>
              <SelectContent position="popper" className="max-w-[calc(100vw-2rem)]">
                <SelectGroup>
                  {settings.data.map((path) => (
                    <SelectItem key={path} value={path} className="break-all">
                      {path}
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
            {!settings.isError && settings.data?.length === 0 ? (
              <Button asChild className="rounded-full">
                <Link href="/settings/sources">{t('settings')}</Link>
              </Button>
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
  compact = false,
  disabled = false,
  variant,
  onBeforeOpenFilePicker,
  onFilePickerReturn,
}: {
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
