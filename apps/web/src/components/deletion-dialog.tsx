'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Checkbox } from 'radix-ui';
import { useRef, useState } from 'react';

import { invalidateLibraryQueries } from '@/hooks/use-library';
import { api, ApiError } from '@/lib/api';
import { fileLocations } from '@/lib/content-sources';
import type { DeletionPreview } from '@day-r/dto';

import { ConfirmDialog } from './album-dialogs';
import { EmptyText, ErrorNotice } from './feedback';
import {
  FileLocation,
  fileLocationLabel,
  FileWithLocation,
  type LocatedFile,
} from './file-location';
import { IconButton } from './icon-button';
import { ActionButton, InlineLoading } from './loading';
import { useSession } from './session';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';
import { Field, FieldContent, FieldGroup, FieldLabel, FieldLegend, FieldSet } from './ui/field';

export function DeletionResults({ taskId }: { taskId?: string }) {
  const t = useTranslations();
  const client = useQueryClient();
  const [showHistory, setShowHistory] = useState(!taskId);
  const query = useQuery({
    queryKey: ['deletions'],
    staleTime: 0,
    queryFn: ({ signal }) => api.deletions(signal),
    refetchInterval: ({ state }) =>
      state.data?.items.some((task) => task.files.some((file) => file.status === 'pending'))
        ? 2000
        : false,
  });
  const tasks = query.data?.items.filter((task) => showHistory || task.taskId === taskId);
  const sources = useQuery({
    queryKey: ['content-sources'],
    queryFn: api.contentSources,
    enabled: !!tasks?.length,
  });
  const locations = fileLocations(
    tasks?.flatMap(({ files }) => files) ?? [],
    sources.data?.sources ?? [],
  );
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h3 className="font-medium">{t('trash.results')}</h3>
      <p className="text-sm text-muted-foreground">{t('trash.resultsHint')}</p>
      {query.isPending && <InlineLoading />}
      <ErrorNotice error={query.error} retry={query.refetch} busy={query.isFetching} />
      <ErrorNotice error={sources.error} retry={sources.refetch} busy={sources.isFetching} />
      {tasks?.length === 0 && <EmptyText>{t('trash.noResults')}</EmptyText>}
      {tasks?.map((task) => (
        <ul key={task.taskId} className="flex flex-col divide-y rounded-2xl border px-4">
          {task.files.map((file) => (
            <li key={file.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1 text-sm wrap-anywhere">
                <FileWithLocation file={locations.get(file.path)!} />
                <output>{t(`trash.${file.status}`)}</output>
                {file.error && <p className="text-destructive">{file.error}</p>}
              </div>
              {file.status === 'failed' && (
                <ConfirmDialog
                  morphFrom="shell"
                  label={t('trash.retry')}
                  description={t('trash.retryHint')}
                  details={<FileWithLocation file={locations.get(file.path)!} />}
                  action={async () => {
                    await api.retryDeletion(task.taskId, file.id);
                    await client.invalidateQueries({ queryKey: ['deletions'] });
                  }}
                  onDone={() => setShowHistory(true)}
                />
              )}
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}

function DeletionCheckbox(props: React.ComponentProps<typeof Checkbox.Root>) {
  return (
    <Checkbox.Root
      className="size-4 shrink-0 rounded border border-input focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
      {...props}
    >
      <Checkbox.Indicator>
        <Check className="size-3.5" />
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
}

export function EmptyTrashDialog({ disabled }: { disabled: boolean }) {
  const t = useTranslations();
  const { user } = useSession();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [deleteFiles, setDeleteFiles] = useState(false);
  const preview = useQuery({
    queryKey: ['empty-trash-preview', deleteFiles],
    queryFn: ({ signal }) => api.emptyTrashPreview(deleteFiles, signal),
    enabled: open,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const mutation = useMutation({
    mutationFn: api.emptyTrash,
    onSuccess: ({ taskId }) => {
      setOpen(false);
      if (taskId) void client.invalidateQueries({ queryKey: ['deletions'] });
      void invalidateLibraryQueries(client);
    },
  });
  const plan = preview.data;
  const stale = mutation.error instanceof ApiError && mutation.error.status === 409;
  function changeOpen(value: boolean) {
    if (mutation.isPending) return;
    if (value) {
      setDeleteFiles(false);
      mutation.reset();
      void client.resetQueries({ queryKey: ['empty-trash-preview'] });
    } else if (stale || plan?.count === 0) {
      void client.invalidateQueries({ queryKey: ['trash'] });
    }
    setOpen(value);
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className="rounded-full" disabled={disabled}>
          {t('trash.emptyAction')}
        </Button>
      </DialogTrigger>
      <DialogContent
        morphFrom="toolbar"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>{t('trash.emptyAction')}</DialogTitle>
          <DialogDescription>
            {plan
              ? plan.count
                ? t('trash.emptyHint', { count: plan.count })
                : t('trash.empty')
              : t('trash.emptyChecking')}
          </DialogDescription>
        </DialogHeader>
        {user.systemAdmin && (
          <Field orientation="horizontal">
            <DeletionCheckbox
              id="empty-trash-files"
              checked={deleteFiles}
              disabled={mutation.isPending || stale}
              onCheckedChange={(checked) => {
                mutation.reset();
                setDeleteFiles(checked === true);
              }}
            />
            <FieldLabel htmlFor="empty-trash-files">{t('trash.emptyDisk')}</FieldLabel>
          </Field>
        )}
        {preview.isFetching && <InlineLoading />}
        <ErrorNotice error={preview.error} retry={preview.refetch} busy={preview.isFetching} />
        {!deleteFiles && <p className="text-sm">{t('trash.keepOriginals')}</p>}
        {deleteFiles && plan && (
          <output className="text-sm">
            {t('trash.emptyFiles', { eligible: plan.eligible, skipped: plan.skipped })}
            {plan.eligible > 0 && (
              <span className="block text-destructive">{t('duplicateFiles.permanent')}</span>
            )}
          </output>
        )}
        <ErrorNotice error={mutation.error} message={stale ? t('trash.emptyChanged') : undefined} />
        <DialogFooter>
          <Button
            variant="outline"
            className="rounded-full"
            disabled={mutation.isPending}
            onClick={() => changeOpen(false)}
          >
            {t('cancel')}
          </Button>
          <ActionButton
            variant="destructive"
            className="rounded-full"
            busy={mutation.isPending}
            disabled={
              !plan?.count ||
              preview.isFetching ||
              preview.isError ||
              stale ||
              (deleteFiles && !plan.eligible)
            }
            onClick={() => {
              if (plan) mutation.mutate({ deleteFiles, snapshot: plan.snapshot });
            }}
          >
            {t(deleteFiles ? 'trash.emptyWithFiles' : 'trash.emptyAction')}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FileChoices({
  files,
  locations,
  keepOne = false,
  selected,
  onChange,
  disabled,
  legend,
}: {
  files: DeletionPreview['files'];
  locations: ReadonlyMap<string, LocatedFile>;
  keepOne?: boolean;
  selected: number[];
  onChange: (id: number, checked: boolean) => void;
  disabled: boolean;
  legend: string;
}) {
  const t = useTranslations();
  const remaining = keepOne ? files.filter((file) => !selected.includes(file.id)) : [];
  const retainedId = remaining.length === 1 ? remaining[0].id : undefined;
  return (
    <FieldSet className="min-w-0">
      <FieldLegend variant="label">{legend}</FieldLegend>
      <FieldGroup className="max-h-[35dvh] gap-4 overflow-y-auto p-1">
        {files.map((file) => {
          const copy = locations.get(file.path)!;
          return (
            <Field
              key={file.id}
              orientation="horizontal"
              data-disabled={file.reason !== null || retainedId === file.id}
            >
              <DeletionCheckbox
                id={`file-${file.id}`}
                aria-describedby={file.reason !== null ? `reason-${file.id}` : undefined}
                checked={selected.includes(file.id)}
                disabled={
                  disabled ||
                  retainedId === file.id ||
                  file.reason !== null ||
                  (selected.length >= 1000 && !selected.includes(file.id))
                }
                onCheckedChange={(checked) => onChange(file.id, checked === true)}
              />
              <FieldContent className="min-w-0 text-sm wrap-anywhere">
                {keepOne ? (
                  <FileLocation file={copy}>
                    <FieldLabel
                      className="min-w-0 flex-1 self-center text-foreground"
                      htmlFor={`file-${file.id}`}
                    >
                      <span className="sr-only">{fileLocationLabel(copy)} › </span>
                      <span className="truncate">{copy.name}</span>
                    </FieldLabel>
                  </FileLocation>
                ) : (
                  <>
                    <FieldLabel className="min-w-0" htmlFor={`file-${file.id}`}>
                      <span>
                        {copy.name}
                        <span className="sr-only"> · {fileLocationLabel(copy)}</span>
                      </span>
                    </FieldLabel>
                    <FileLocation file={copy} />
                  </>
                )}
                {file.reason !== null && (
                  <span className="text-muted-foreground" id={`reason-${file.id}`}>
                    {t('trash.blocked', { reason: file.reason })}
                  </span>
                )}
              </FieldContent>
            </Field>
          );
        })}
      </FieldGroup>
    </FieldSet>
  );
}

export function DeletionDialog({
  photoIds,
  fileName,
  copies = false,
  disabled = false,
  onClose,
  onDone,
}: {
  photoIds: string[];
  fileName?: string;
  copies?: boolean;
  disabled?: boolean;
  onClose?: () => void;
  onDone?: () => void;
}) {
  const t = useTranslations();
  const { user } = useSession();
  const client = useQueryClient();
  const [open, setOpen] = useState(!!onClose);
  const completedRef = useRef(false);
  const [selected, setSelected] = useState<number[]>([]);
  const preview = useQuery({
    queryKey: ['deletion-preview', photoIds],
    queryFn: ({ signal }) => api.deletionPreview(photoIds, signal),
    enabled: open && user.systemAdmin,
    staleTime: Infinity,
    gcTime: 0,
  });
  const files = preview.data?.files ?? [];
  const sources = useQuery({
    queryKey: ['content-sources'],
    queryFn: api.contentSources,
    enabled: open && user.systemAdmin && files.length > 0,
  });
  const locations = fileLocations(files, sources.data?.sources ?? []);
  const single = photoIds.length === 1 && files.length === 1 ? files[0] : undefined;
  const singleTarget = !copies && single?.reason === null ? single : undefined;
  const chosen = !single
    ? files.filter((file) => selected.includes(file.id) && file.reason === null)
    : [];
  const mutation = useMutation({
    mutationFn: (targets: typeof files) => api.deletePermanently(photoIds, copies, targets),
    onSuccess: ({ taskId }) => {
      completedRef.current = true;
      if (taskId) void client.invalidateQueries({ queryKey: ['deletions'] });
      if (!copies || !taskId) setOpen(false);
    },
  });
  const title = t(copies ? 'trash.copies' : 'trash.purge');
  const result = copies && mutation.data?.taskId;
  const stale = mutation.error instanceof ApiError && mutation.error.status === 409;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (mutation.isPending) return;
        if (value) {
          setSelected([]);
          mutation.reset();
          void client.resetQueries({ queryKey: ['deletion-preview', photoIds] });
        }
        setOpen(value);
      }}
    >
      {!onClose && (
        <DialogTrigger asChild>
          {copies ? (
            <Button variant="outline" size="sm" className="rounded-full" disabled={disabled}>
              {title}
            </Button>
          ) : (
            <IconButton label={title} disabled={disabled}>
              <Trash2 />
            </IconButton>
          )}
        </DialogTrigger>
      )}
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        morphFrom={copies ? undefined : 'toolbar'}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          if (onClose) {
            event.preventDefault();
            onClose();
          }
          if (completedRef.current) {
            completedRef.current = false;
            onDone?.();
            void invalidateLibraryQueries(client);
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {copies
              ? t('trash.copiesHint')
              : photoIds.length > 1
                ? t('trash.purgeBatchHint', { count: photoIds.length })
                : t('trash.purgeHint', { name: fileName ?? photoIds[0] })}
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <DeletionResults taskId={result} />
        ) : (
          <>
            {user.systemAdmin && (
              <>
                {preview.isPending && <InlineLoading />}
                <ErrorNotice
                  error={sources.error}
                  retry={sources.refetch}
                  busy={sources.isFetching}
                />
                <ErrorNotice
                  error={preview.error}
                  retry={preview.refetch}
                  busy={preview.isFetching}
                />
                {single && (
                  <div className="flex flex-col gap-2 text-sm wrap-anywhere">
                    <FileWithLocation file={locations.get(single.path)!} />
                    {single.reason !== null ? (
                      <span>{t('trash.blocked', { reason: single.reason })}</span>
                    ) : (
                      !copies && <span>{t('trash.singleWarning')}</span>
                    )}
                  </div>
                )}
                {!single && files.length > 0 && (
                  <FileChoices
                    files={files}
                    locations={locations}
                    keepOne={copies}
                    selected={selected}
                    disabled={mutation.isPending}
                    legend={t('trash.disk')}
                    onChange={(id, checked) =>
                      setSelected((ids) =>
                        checked ? [...ids, id] : ids.filter((value) => value !== id),
                      )
                    }
                  />
                )}
              </>
            )}
            {chosen.length > 0 && (
              <output className="text-sm text-destructive">
                {t('trash.warning', { count: chosen.length })}
              </output>
            )}
            <ErrorNotice error={mutation.error} message={stale ? t('trash.changed') : undefined} />
          </>
        )}
        <DialogFooter className="sm:flex-wrap">
          <Button
            variant="outline"
            className="rounded-full"
            disabled={mutation.isPending}
            onClick={() => setOpen(false)}
          >
            {t(result ? 'close' : 'cancel')}
          </Button>
          {!result && singleTarget && (
            <ActionButton
              variant="outline"
              className="rounded-full"
              busy={mutation.isPending && mutation.variables.length === 0}
              disabled={stale || mutation.isPending}
              onClick={() => mutation.mutate([])}
            >
              {t('trash.libraryOnly')}
            </ActionButton>
          )}
          {!result && (
            <ActionButton
              variant="destructive"
              className="rounded-full"
              busy={mutation.isPending && (!singleTarget || mutation.variables.length > 0)}
              disabled={
                stale ||
                mutation.isPending ||
                (copies && (!chosen.length || chosen.length >= files.length)) ||
                (!copies && user.systemAdmin && (preview.isPending || preview.isError))
              }
              onClick={() => mutation.mutate(singleTarget ? [singleTarget] : chosen)}
            >
              {singleTarget
                ? t('trash.purgeSingle')
                : chosen.length
                  ? t(copies ? 'trash.deleteFiles' : 'trash.purgeFiles')
                  : title}
            </ActionButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
