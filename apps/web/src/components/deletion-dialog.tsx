'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Checkbox } from 'radix-ui';
import { useRef, useState } from 'react';

import { ApiError } from '@/lib/api/client';
import {
  DeletionTaskError,
  listDeletions,
  retryDeletion,
  getPurgePreview,
  purgePhotos,
  getDeletionPreview,
  deleteCopies,
} from '@/lib/api/trash';
import { fileLocations } from '@/lib/content-sources';
import { contentSourcesQuery } from '@/lib/queries';
import { invalidateLibraryQueries } from '@/lib/query-invalidation';
import type { DeletionPreview } from '@day-r/dto';

import { ConfirmDialog } from './confirm-dialog';
import { ConfirmationFooter } from './confirmation-footer';
import { EmptyText, ErrorNotice } from './feedback';
import { ActionButton, InlineLoading } from './loading';
import { useSession } from './session';
import {
  FileLocation,
  fileLocationLabel,
  FileWithLocation,
  type LocatedFile,
} from './storage/file-location';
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

const historyPageSize = 30;

export function DeletionResults() {
  const t = useTranslations();
  const { user } = useSession();
  const client = useQueryClient();
  const [limit, setLimit] = useState(historyPageSize);
  const query = useQuery({
    queryKey: ['deletions', user.systemAdmin],
    staleTime: 0,
    queryFn: ({ signal }) => listDeletions(signal),
    refetchInterval: ({ state }) =>
      state.data?.items.some((task) => task.files.some((file) => file.status === 'pending'))
        ? 2000
        : false,
  });
  const tasks = query.data?.items;
  const rows =
    tasks?.flatMap(({ taskId, files }) => files.map((file) => ({ ...file, taskId }))) ?? [];
  const visible = rows.slice(0, limit);
  const sources = useQuery({
    ...contentSourcesQuery,
    enabled: user.systemAdmin && !!tasks?.length,
  });
  const locations = fileLocations(visible, user.systemAdmin ? (sources.data?.sources ?? []) : []);
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <p className="text-xs text-muted-foreground">{t('trash.resultsHint')}</p>
      {query.isPending && <InlineLoading />}
      <ErrorNotice error={query.error} retry={query.refetch} busy={query.isFetching} />
      {user.systemAdmin && (
        <ErrorNotice error={sources.error} retry={sources.refetch} busy={sources.isFetching} />
      )}
      {tasks?.length === 0 && <EmptyText>{t('trash.noResults')}</EmptyText>}
      {visible.length > 0 && (
        <ul className="max-h-[55dvh] min-w-0 divide-y overflow-y-auto overscroll-contain px-1">
          {visible.map((file) => (
            <li key={file.id} className="flex min-w-0 flex-wrap items-center gap-x-2 py-1">
              <div className="min-w-0 flex-1">
                <FileWithLocation file={locations.get(file.path)!} />
              </div>
              {file.status === 'failed' ? (
                <div className="flex w-full items-center justify-between">
                  <output className="text-xs text-destructive-ink">{t('trash.failed')}</output>
                  <ConfirmDialog
                    morphFrom="shell"
                    label={t('trash.retry')}
                    refresh={invalidateLibraryQueries}
                    description={t('trash.retryHint')}
                    details={<FileWithLocation file={locations.get(file.path)!} />}
                    action={async () => {
                      await retryDeletion(file.taskId, file.id);
                      await client.invalidateQueries({ queryKey: ['deletions'] });
                    }}
                  />
                </div>
              ) : (
                <output className="shrink-0 text-xs text-muted-foreground">
                  {t(`trash.${file.status}`)}
                </output>
              )}
            </li>
          ))}
          {rows.length > limit && (
            <li className="flex justify-center py-1">
              <Button
                variant="ghost"
                size="sm"
                className="rounded-full"
                onClick={() => setLimit((value) => value + historyPageSize)}
              >
                {t('trash.moreResults')}
              </Button>
            </li>
          )}
        </ul>
      )}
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

export function PurgeDialog({
  disabled,
  photoIds,
  onClose,
  onDone,
}: {
  disabled: boolean;
  photoIds?: string[];
  onClose?: () => void;
  onDone?: () => void;
}) {
  const t = useTranslations();
  const client = useQueryClient();
  const [open, setOpen] = useState(!!photoIds);
  const completedRef = useRef(false);
  const queryKey = ['purge-preview', photoIds];
  const preview = useQuery({
    queryKey,
    queryFn: ({ signal }) => getPurgePreview(photoIds, signal),
    enabled: open,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const mutation = useMutation({
    mutationFn: (snapshot: string) => purgePhotos(photoIds, { snapshot }),
    onSuccess: () => {
      completedRef.current = true;
      setOpen(false);
    },
  });
  const plan = preview.data;
  const onlyMissing = plan && plan.count > 0 && plan.orphaned === plan.count;
  const title = t(
    !photoIds ? 'trash.emptyAction' : onlyMissing ? 'trash.removeRecords' : 'trash.purge',
  );
  const hasCopies = plan && plan.eligible + plan.skipped > plan.count - plan.orphaned;
  function description() {
    if (!plan) return t('trash.emptyChecking');
    if (!plan.count) return t('trash.empty');
    if (onlyMissing) return t('trash.noOriginals', { count: plan.count });
    if (!plan.eligible && !plan.orphaned)
      return t(plan.restricted ? 'trash.restricted' : 'trash.unavailable');
    if (photoIds && plan.count === 1 && !hasCopies) return t('trash.purgeSingleHint');
    return t(photoIds ? 'trash.purgeBatchHint' : 'trash.emptyHint', { count: plan.count });
  }
  const error = mutation.error ?? preview.error;
  const stale = error instanceof ApiError && error.status === 409;
  const denied = error instanceof ApiError && error.status === 403;
  function changeOpen(value: boolean) {
    if (mutation.isPending) return;
    if (value) {
      mutation.reset();
      void client.resetQueries({ queryKey });
    }
    setOpen(value);
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      {!photoIds && (
        <DialogTrigger asChild>
          <Button size="sm" variant="ghost" className="rounded-full" disabled={disabled}>
            {t('trash.emptyAction')}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        morphFrom="toolbar"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          if (onClose) {
            event.preventDefault();
            onClose();
          }
          if (completedRef.current || mutation.error instanceof DeletionTaskError) {
            completedRef.current = false;
            onDone?.();
            void invalidateLibraryQueries(client);
          } else if (stale || plan?.count === 0) {
            void client.invalidateQueries({ queryKey: ['trash'] });
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description()}</DialogDescription>
        </DialogHeader>
        {preview.isFetching && <InlineLoading />}
        {plan?.restricted && (plan.eligible > 0 || plan.orphaned > 0) && (
          <output>{t('trash.restricted')}</output>
        )}
        {plan &&
          !onlyMissing &&
          (hasCopies || plan.orphaned > 0 || (plan.eligible > 0 && plan.skipped > 0)) && (
            <output className="flex flex-col gap-2 text-sm">
              {hasCopies && (
                <span>{t('trash.copiesCount', { count: plan.eligible + plan.skipped })}</span>
              )}
              {plan.orphaned > 0 && <span>{t('trash.orphaned', { count: plan.orphaned })}</span>}
              {plan.skipped > 0 && (
                <span>
                  {t(hasCopies ? 'trash.remaining' : 'trash.skippedPhotos', {
                    count: plan.skipped,
                  })}
                </span>
              )}
            </output>
          )}
        <ErrorNotice
          error={error}
          retry={preview.error && !stale && !denied ? preview.refetch : undefined}
          busy={preview.isFetching}
          message={stale ? t('trash.emptyChanged') : undefined}
        />
        <ConfirmationFooter
          key={plan?.snapshot}
          label={title}
          requireDelete={!photoIds && !!plan && (plan.eligible > 0 || plan.orphaned > 0)}
          busy={mutation.isPending}
          disabled={
            !plan?.count ||
            preview.isFetching ||
            preview.isError ||
            stale ||
            denied ||
            mutation.error instanceof DeletionTaskError ||
            disabled ||
            (!plan.eligible && !plan.orphaned)
          }
          onConfirm={() => {
            if (plan) mutation.mutate(plan.snapshot);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function FileChoices({
  files,
  retainedCopy = false,
  locations,
  selected,
  onChange,
  disabled,
  legend,
}: {
  files: DeletionPreview['files'];
  retainedCopy?: boolean;
  locations: ReadonlyMap<string, LocatedFile>;
  selected: number[];
  onChange: (id: number, checked: boolean) => void;
  disabled: boolean;
  legend: string;
}) {
  const t = useTranslations();
  const remaining = files.filter((file) => !selected.includes(file.id));
  const retainedId = !retainedCopy && remaining.length === 1 ? remaining[0].id : undefined;
  return (
    <FieldSet className="min-w-0">
      <FieldLegend variant="label">{legend}</FieldLegend>
      <FieldGroup className="max-h-[35dvh] min-w-0 gap-4 overflow-y-auto p-1">
        {files.map((file) => {
          const copy = locations.get(file.path)!;
          return (
            <Field
              key={file.id}
              className="min-w-0"
              orientation="horizontal"
              data-disabled={file.reason !== null || retainedId === file.id}
            >
              <div className="flex h-6 shrink-0 items-center">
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
              </div>
              <FieldContent className="min-w-0 text-sm wrap-anywhere">
                <FileLocation file={copy}>
                  <FieldLabel
                    className="min-w-0 flex-1 text-foreground"
                    htmlFor={`file-${file.id}`}
                  >
                    <span className="sr-only">{fileLocationLabel(copy)} › </span>
                    <span className="min-w-0 truncate">{copy.name}</span>
                  </FieldLabel>
                </FileLocation>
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
  disabled = false,
}: {
  photoIds: string[];
  disabled?: boolean;
}) {
  const t = useTranslations();
  const { user } = useSession();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const completedRef = useRef(false);
  const [selected, setSelected] = useState<number[]>([]);
  const canManage = user.role === 'OWNER' && (user.systemAdmin || !!user.managed);
  const preview = useQuery({
    queryKey: ['deletion-preview', photoIds, user.systemAdmin],
    queryFn: ({ signal }) => getDeletionPreview(photoIds, signal),
    enabled: open && canManage,
    staleTime: Infinity,
    gcTime: 0,
  });
  const files = preview.data?.files ?? [];
  const sources = useQuery({
    ...contentSourcesQuery,
    enabled: open && user.systemAdmin && files.length > 0,
  });
  const locations = fileLocations(files, user.systemAdmin ? (sources.data?.sources ?? []) : []);
  const retainedCopy = preview.data?.retainedCopy;
  const single =
    !retainedCopy && photoIds.length === 1 && files.length === 1 ? files[0] : undefined;
  const chosen = !single
    ? files.filter((file) => selected.includes(file.id) && file.reason === null)
    : [];
  const mutation = useMutation({
    mutationFn: (targets: typeof files) => deleteCopies(photoIds, targets),
    onSuccess: () => {
      completedRef.current = true;
      setOpen(false);
    },
  });
  const title = t('trash.copies');
  const submitted = mutation.error instanceof DeletionTaskError;
  const stale = mutation.error instanceof ApiError && [404, 409].includes(mutation.error.status);
  const denied = mutation.error instanceof ApiError && mutation.error.status === 403;
  if (!canManage) return null;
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
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="rounded-full" disabled={disabled}>
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={false}
        onCloseAutoFocus={() => {
          if (completedRef.current || submitted) {
            completedRef.current = false;
            void invalidateLibraryQueries(client);
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {t(retainedCopy ? 'trash.retainedCopy' : 'trash.copiesHint')}
          </DialogDescription>
        </DialogHeader>
        {preview.isPending && <InlineLoading />}
        {user.systemAdmin && (
          <ErrorNotice error={sources.error} retry={sources.refetch} busy={sources.isFetching} />
        )}
        <ErrorNotice error={preview.error} retry={preview.refetch} busy={preview.isFetching} />
        {preview.isSuccess && !files.length && <EmptyText>{t('trash.noCopies')}</EmptyText>}
        {single && (
          <div className="flex flex-col gap-2 text-sm wrap-anywhere">
            <FileWithLocation file={locations.get(single.path)!} />
            {single.reason !== null && <span>{t('trash.blocked', { reason: single.reason })}</span>}
          </div>
        )}
        {!single && files.length > 0 && (
          <FileChoices
            files={files}
            retainedCopy={retainedCopy}
            locations={locations}
            selected={selected}
            disabled={mutation.isPending || submitted}
            legend={t('trash.disk')}
            onChange={(id, checked) =>
              setSelected((ids) => (checked ? [...ids, id] : ids.filter((value) => value !== id)))
            }
          />
        )}
        {chosen.length > 0 && (
          <output className="text-sm text-destructive-ink">
            {t('trash.warning', { count: chosen.length })}
          </output>
        )}
        <ErrorNotice error={mutation.error} message={stale ? t('trash.changed') : undefined} />
        <DialogFooter className="sm:flex-wrap">
          <Button
            variant="outline"
            className="rounded-full"
            disabled={mutation.isPending}
            onClick={() => setOpen(false)}
          >
            {t(submitted ? 'close' : 'cancel')}
          </Button>
          <ActionButton
            variant="destructive"
            className="rounded-full"
            busy={mutation.isPending}
            disabled={
              stale ||
              denied ||
              submitted ||
              !chosen.length ||
              (!retainedCopy && chosen.length >= files.length)
            }
            onClick={() => mutation.mutate(chosen)}
          >
            {t('trash.deleteFiles')}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
