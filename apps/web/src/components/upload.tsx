import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { displayPath } from '@/lib/content-sources';
import { storageLabels } from '@day-r/dto';

import { EmptyText, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { ActionButton, SectionSkeleton } from './loading';
import { useSession } from './session';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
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
import { Progress } from './ui/progress';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { useNotify } from './ui/sonner';

interface UploadController {
  openFilePicker: (trigger: HTMLElement | null, onReturn?: () => void) => void;
  dropFiles: (files: File[], hasDirectory: boolean, origin: HTMLElement | null) => Error | null;
  isPending: boolean;
}

const UploadContext = createContext<UploadController | null>(null);

function LocalPreview({ file }: { file: File }) {
  const t = useTranslations('demoUpload');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void createImageBitmap(file, { resizeWidth: 96 }).then(
      (image) => {
        const canvas = canvasRef.current;
        if (!cancelled && canvas) {
          canvas.height = image.height;
          const context = canvas.getContext('2d');
          if (context) context.drawImage(image, 0, 0);
          else setFailed(true);
        }
        image.close();
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [file]);
  return (
    <li className="flex min-w-0 items-center gap-3 text-sm">
      {failed ? (
        <span className="text-muted-foreground">{t('noPreview')}</span>
      ) : (
        <canvas
          ref={canvasRef}
          width={96}
          aria-hidden
          className="size-12 shrink-0 rounded-lg object-cover"
        />
      )}
      <bdi className="truncate">{file.name}</bdi>
    </li>
  );
}

function DemoUpload({ files, exceedsLimit }: { files: File[]; exceedsLimit: boolean }) {
  const t = useTranslations();
  const [progress, setProgress] = useState<number | null>(null);
  const running = progress !== null && progress < 100;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setProgress((value) => Math.min(100, (value ?? 0) + 10)), 150);
    return () => clearInterval(timer);
  }, [running]);
  const seen = new Set<string>();
  const conflicts = files.filter(({ name }) => {
    const key = name.normalize().toLowerCase();
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('demoUpload.title')}</DialogTitle>
        <DialogDescription>{t('demoUpload.hint')}</DialogDescription>
      </DialogHeader>
      {exceedsLimit ? (
        <FieldError>{t('uploadLimit')}</FieldError>
      ) : (
        <>
          <ul className="flex max-h-56 flex-col gap-2 overflow-auto">
            {files.map((file, index) => (
              <LocalPreview key={index} file={file} />
            ))}
          </ul>
          {conflicts.length > 0 && (
            <Alert variant="warning">
              {t('demoUpload.conflicts', { count: conflicts.length })}
            </Alert>
          )}
          {progress !== null && <Progress value={progress} aria-label={t('demoUpload.title')} />}
          {progress === 100 && <Alert variant="success">{t('demoUpload.done')}</Alert>}
        </>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button className="rounded-full" variant="outline">
            {t(progress === 100 ? 'close' : 'cancel')}
          </Button>
        </DialogClose>
        {!exceedsLimit && progress !== 100 && (
          <Button
            className="rounded-full"
            disabled={running || !files.length}
            onClick={() => setProgress(0)}
          >
            {t('demoUpload.start', { count: files.length })}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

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
  const { systemAdmin, demo } = useSession().user;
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
    enabled: open && !demo,
    select: ({ sources }) => {
      const labels = storageLabels(sources.map(displayPath));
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
  const names = demo ? [] : selectedFiles.map((file) => file.name);
  const checkNames =
    open && !sources.isError && targetDir !== '' && !exceedsLimit && names.length > 0;
  const preflight = useQuery({
    queryKey: ['upload-preflight', targetDir, names],
    queryFn: ({ signal }) => api.uploadPreflight(targetDir, names, signal),
    enabled: checkNames,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const canUpload =
    checkNames && !sources.isFetching && preflight.isSuccess && !preflight.isFetching;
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
        dismissDisabled={mutation.isPending}
        onOpenChange={(value) => {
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
          {demo ? (
            <DemoUpload files={selectedFiles} exceedsLimit={exceedsLimit} />
          ) : (
            <>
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
                  <SelectContent className="max-w-[calc(100vw-2rem)]">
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
              {checkNames && preflight.isFetching && (
                <output className="text-sm text-muted-foreground">{t('uploadChecking')}</output>
              )}
              {checkNames && preflight.isError && (
                <ErrorNotice
                  error={preflight.error}
                  busy={preflight.isFetching}
                  retry={() => void preflight.refetch()}
                />
              )}
              {checkNames &&
                preflight.isSuccess &&
                !preflight.isFetching &&
                preflight.data.conflicts.length > 0 && (
                  <Alert variant="warning">
                    <Collapsible>
                      <p>{t('uploadConflicts', { count: preflight.data.conflicts.length })}</p>
                      <p>{t('uploadConflictHint')}</p>
                      <CollapsibleTrigger asChild>
                        <Button variant="link" size="sm">
                          {t('uploadConflictFiles')}
                        </Button>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <ul className="max-h-32 overflow-y-auto">
                          {preflight.data.conflicts.map((index) => (
                            <li key={index}>
                              <bdi>{names[index]}</bdi>
                            </li>
                          ))}
                        </ul>
                      </CollapsibleContent>
                    </Collapsible>
                  </Alert>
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
            </>
          )}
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
  const { demo } = useSession().user;
  const label = t(demo ? 'demoUpload.title' : 'upload');
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      {compact ? (
        <IconButton
          ref={triggerRef}
          label={label}
          aria-keyshortcuts={shortcut}
          variant={variant ?? 'ghost'}
          className="sm:@min-[38rem]/header:w-auto sm:@min-[38rem]/header:gap-2 sm:@min-[38rem]/header:px-3"
          disabled={disabled || isPending}
          onClick={() => {
            onBeforeOpenFilePicker?.();
            openFilePicker(triggerRef.current, onFilePickerReturn);
          }}
        >
          <Upload />
          <span className="hidden sm:@min-[38rem]/header:inline">
            {demo ? label : t('uploadAction')}
          </span>
        </IconButton>
      ) : (
        <IconButton
          ref={triggerRef}
          label={label}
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
          {demo ? label : t('uploadAction')}
        </IconButton>
      )}
    </>
  );
}
