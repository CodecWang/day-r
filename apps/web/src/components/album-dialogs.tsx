import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, FolderPlus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useContext, useLayoutEffect, useRef, useState } from 'react';

import { invalidateLibraryQueries, useAlbums, useLibraryMutation } from '@/hooks/use-library';
import { api, ApiError, DeletionTaskError, mergeAlbumPages } from '@/lib/api';
import { SearchFilterContext } from '@/lib/photo-search';
import {
  albumDatesSchema,
  type AlbumCreateBody,
  type AlbumDto,
  type AlbumSummaryDto,
} from '@day-r/dto';

import { AlbumDates, AlbumPreview } from './album-preview';
import { EmptyText, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { InfiniteScroll } from './infinite-scroll';
import { ActionButton, AlbumGridSkeleton } from './loading';
import { Button } from './ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from './ui/field';
import { Input } from './ui/input';
import type { MorphOrigin } from './ui/morph-origin';

function useAlbumMutation(onSuccess: (saved: AlbumDto) => void, albumId?: string) {
  return useLibraryMutation(
    (body: AlbumCreateBody) => (albumId ? api.updateAlbum(albumId, body) : api.createAlbum(body)),
    onSuccess,
    { invalidateOnSuccess: !albumId },
  );
}

export function AlbumTitleDialog({
  album,
  triggerProps,
  defaultOpen = false,
  hideTrigger = false,
  triggerVariant = 'ghost',
  onClose,
  morphFrom = 'toolbar',
  alignToolbar = false,
}: {
  album?: AlbumDto;
  triggerProps?: Pick<React.ComponentProps<'button'>, 'ref' | 'aria-keyshortcuts'>;
  defaultOpen?: boolean;
  hideTrigger?: boolean;
  triggerVariant?: 'default' | 'ghost';
  onClose?: () => void;
  morphFrom?: MorphOrigin;
  alignToolbar?: boolean;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(defaultOpen);
  const router = useRouter();
  const navigation = useContext(SearchFilterContext);
  const client = useQueryClient();
  const savedRef = useRef(false);
  const mutation = useAlbumMutation((saved) => {
    savedRef.current = true;
    setOpen(false);
    if (!album) {
      const href = `/albums/${saved.albumId}`;
      navigation?.markCollectionEntry(href, `regular:${saved.albumId}`);
      router.push(href);
    }
  }, album?.albumId);
  const label = t(album ? 'editAlbum' : 'createAlbum');

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) {
          setOpen(value);
          mutation.reset();
        }
      }}
    >
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button {...triggerProps} variant={triggerVariant} className="rounded-full">
            {!album && <Plus data-icon="inline-start" />}
            {label}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        {...(!album && { 'aria-describedby': undefined })}
        morphFrom={morphFrom}
        morphResize
        alignToolbar={alignToolbar}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          if (hideTrigger) event.preventDefault();
          onClose?.();
          if (album && savedRef.current) void invalidateLibraryQueries(client);
        }}
      >
        <AlbumTitleForm
          label={label}
          album={album}
          mutation={mutation}
          onCancel={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function AlbumTitleForm({
  label,
  album,
  inputRef,
  mutation,
  onCancel,
}: {
  label: string;
  album?: AlbumDto;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  mutation: ReturnType<typeof useAlbumMutation>;
  onCancel: () => void;
}) {
  const t = useTranslations();
  const [title, setTitle] = useState(album?.title ?? '');
  const [titleEdited, setTitleEdited] = useState(false);
  const localTitleRef = useRef<HTMLInputElement>(null);
  const titleRef = inputRef ?? localTitleRef;
  const [startDate, setStartDate] = useState(album?.startDate ?? '');
  const [endDate, setEndDate] = useState(album?.endDate ?? '');
  const fill = useMutation({
    mutationFn: api.albumCaptureRange,
    onSuccess: (dates) => {
      if (!dates.startDate) return;
      setStartDate(dates.startDate);
      setEndDate(dates.endDate ?? '');
    },
  });
  const conflict = mutation.error instanceof ApiError && mutation.error.status === 409;
  useLayoutEffect(() => {
    if (conflict) titleRef.current?.focus();
  }, [conflict, titleRef]);
  const invalid = conflict || (titleEdited && !title.trim());
  const dates = { startDate: startDate || null, endDate: endDate || null };
  const endOutOfRange = !albumDatesSchema.shape.endDate.safeParse(dates.endDate).success;
  const missingStart = !endOutOfRange && !!endDate && !startDate;
  const invalidStart =
    missingStart || !albumDatesSchema.shape.startDate.safeParse(dates.startDate).success;
  const reversed = !invalidStart && !endOutOfRange && !!endDate && endDate < startDate;
  const invalidEnd = endOutOfRange || reversed;
  const invalidDates = invalidStart || invalidEnd;
  const busy = mutation.isPending || fill.isPending;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{label}</DialogTitle>
        {album && (
          <DialogDescription className={invalid && !conflict ? 'sr-only' : undefined}>
            {t('invalidTitle')}
          </DialogDescription>
        )}
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy || !title.trim() || invalidDates || conflict) return;
          mutation.mutate({ title: title.trim(), ...dates });
        }}
      >
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor="album-title">{t('albumTitle')}</FieldLabel>
          <Input
            ref={titleRef}
            id="album-title"
            aria-invalid={invalid}
            aria-describedby={invalid ? 'album-title-error' : undefined}
            value={title}
            disabled={mutation.isPending}
            onChange={(e) => {
              setTitleEdited(true);
              setTitle(e.target.value);
              if (
                mutation.isError &&
                (!conflict || e.target.value.trim() !== mutation.variables?.title)
              )
                mutation.reset();
            }}
            maxLength={64}
            required
          />
          {invalid && (
            <FieldError id="album-title-error">
              {t(conflict ? 'albumTitleExists' : 'invalidTitle')}
            </FieldError>
          )}
        </Field>
        <Collapsible className="min-w-0">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="group h-auto min-h-9 w-full justify-between rounded-full text-left"
              disabled={busy}
              aria-describedby={invalidDates ? 'album-date-error' : undefined}
            >
              <span className="flex min-w-0 flex-col">
                {t('albumDates')}
                {startDate && !invalidDates && (
                  <span className="text-xs font-normal whitespace-normal text-muted-foreground group-data-[state=open]:hidden">
                    <AlbumDates album={dates} />
                  </span>
                )}
              </span>
              <ChevronDown
                data-icon="inline-end"
                className="transition-transform duration-200 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
              />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="@container flex min-w-0 flex-col gap-3 px-3 pt-3 text-sm [&_input]:text-sm [&_label:not([data-invalid=true]_*)]:text-muted-foreground">
              <FieldDescription className="nth-last-2:mt-0">{t('albumDateHint')}</FieldDescription>
              <div className="grid min-w-0 grid-cols-1 gap-3 @min-[21rem]:grid-cols-2">
                <Field className="min-w-0" data-invalid={invalidStart}>
                  <FieldLabel htmlFor="album-start">{t('albumStart')}</FieldLabel>
                  <Input
                    id="album-start"
                    className="px-2"
                    type="date"
                    min="1000-01-01"
                    max="9999-12-31"
                    value={startDate}
                    disabled={busy}
                    aria-invalid={invalidStart}
                    aria-describedby={invalidStart ? 'album-date-error' : undefined}
                    onChange={(event) => {
                      setStartDate(event.target.value);
                      fill.reset();
                    }}
                  />
                </Field>
                <Field className="min-w-0" data-invalid={invalidEnd}>
                  <FieldLabel htmlFor="album-end">{t('albumEnd')}</FieldLabel>
                  <Input
                    id="album-end"
                    className="px-2"
                    type="date"
                    min={startDate || '1000-01-01'}
                    max="9999-12-31"
                    value={endDate}
                    disabled={busy}
                    aria-invalid={invalidEnd}
                    aria-describedby={invalidEnd ? 'album-date-error' : undefined}
                    onChange={(event) => {
                      setEndDate(event.target.value);
                      fill.reset();
                    }}
                  />
                </Field>
              </div>
              {album && (
                <>
                  <ActionButton
                    type="button"
                    variant="ghost"
                    className="h-auto min-h-9 max-w-full self-start rounded-full whitespace-normal"
                    busy={fill.isPending}
                    disabled={mutation.isPending}
                    onClick={() => fill.mutate(album.albumId)}
                  >
                    {t('albumFillDates')}
                  </ActionButton>
                  {fill.isSuccess && !fill.data.startDate && (
                    <EmptyText>{t('albumNoDates')}</EmptyText>
                  )}
                  <ErrorNotice error={fill.error} />
                </>
              )}
            </div>
          </CollapsibleContent>
          {invalidDates && (
            <FieldError id="album-date-error" className="px-3">
              {t(
                missingStart
                  ? 'albumStartRequired'
                  : reversed
                    ? 'albumDateError'
                    : 'albumDateInvalid',
              )}
            </FieldError>
          )}
        </Collapsible>
        {!conflict && <ErrorNotice error={mutation.error} />}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            disabled={mutation.isPending}
            onClick={onCancel}
          >
            {t('cancel')}
          </Button>
          <ActionButton
            type="submit"
            className="rounded-full"
            busy={mutation.isPending}
            disabled={!title.trim() || invalidDates || fill.isPending || conflict}
          >
            {t('save')}
          </ActionButton>
        </DialogFooter>
      </form>
    </>
  );
}

export function ConfirmDialog({
  label,
  description,
  destructive = true,
  details,
  action,
  onDone,
  disabled = false,
  icon,
  iconOnly = false,
  defaultOpen = false,
  hideTrigger = false,
  onClose,
  morphFrom = 'toolbar',
  refreshAfterClose = false,
  alignToolbar = false,
  triggerProps,
}: {
  label: string;
  description: React.ReactNode;
  destructive?: boolean;
  details?: React.ReactNode;
  action: () => Promise<unknown>;
  onDone?: () => void;
  disabled?: boolean;
  icon?: React.ReactNode;
  iconOnly?: boolean;
  defaultOpen?: boolean;
  hideTrigger?: boolean;
  onClose?: () => void;
  morphFrom?: MorphOrigin;
  refreshAfterClose?: boolean;
  alignToolbar?: boolean;
  triggerProps?: Pick<React.ComponentProps<'button'>, 'ref' | 'aria-keyshortcuts'>;
}) {
  const t = useTranslations();
  const client = useQueryClient();
  const completedRef = useRef(false);
  const refreshAfterExitRef = useRef(false);
  const [open, setInternalOpen] = useState(defaultOpen);
  const setOpen = (value: boolean) => {
    setInternalOpen(value);
  };
  const mutation = useLibraryMutation(
    action,
    () => {
      completedRef.current = true;
      refreshAfterExitRef.current = refreshAfterClose;
      setOpen(false);
    },
    { invalidateOnSuccess: !refreshAfterClose },
  );
  const submitted = mutation.error instanceof DeletionTaskError;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) {
          setOpen(value);
          if (value) mutation.reset();
        }
      }}
    >
      {!hideTrigger && (
        <DialogTrigger asChild>
          {iconOnly ? (
            <IconButton {...triggerProps} label={label} disabled={disabled}>
              {icon}
            </IconButton>
          ) : (
            <Button {...triggerProps} variant="ghost" className="rounded-full" disabled={disabled}>
              {icon}
              {label}
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent
        morphFrom={morphFrom}
        alignToolbar={alignToolbar}
        placement="bottom"
        showCloseButton={false}
        onMorphExitComplete={() => {
          if (refreshAfterExitRef.current) {
            refreshAfterExitRef.current = false;
            void invalidateLibraryQueries(client);
          }
        }}
        onCloseAutoFocus={(event) => {
          if (hideTrigger) event.preventDefault();
          onClose?.();
          if (submitted) {
            void invalidateLibraryQueries(client);
            void client.invalidateQueries({ queryKey: ['deletions'] });
            onDone?.();
          }
          if (completedRef.current) {
            completedRef.current = false;
            onDone?.();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {details}
        <ErrorNotice error={mutation.error} />
        <DialogFooter>
          <Button
            className="rounded-full"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => setOpen(false)}
          >
            {t('cancel')}
          </Button>
          <ActionButton
            className="rounded-full"
            variant={destructive ? 'destructive' : 'default'}
            busy={mutation.isPending}
            disabled={submitted}
            onClick={() => mutation.mutate(undefined)}
          >
            {label}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useAddToAlbum(photoIds: string[], onDone: () => void) {
  return useLibraryMutation((id: string) => api.albumPhotos(id, photoIds, 'POST'), onDone);
}

export function AddToAlbumDialog({
  photoIds,
  onDone,
  onMenuClose,
  triggerProps,
  iconOnly = false,
  alignToolbar = false,
}: {
  photoIds: string[];
  onDone: () => void;
  onMenuClose?: () => void;
  triggerProps?: Pick<React.ComponentProps<'button'>, 'ref' | 'aria-keyshortcuts'>;
  iconOnly?: boolean;
  alignToolbar?: boolean;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(!!onMenuClose);
  const completedRef = useRef(false);
  const [creating, setCreating] = useState(false);
  const [createdAlbum, setCreatedAlbum] = useState<AlbumDto | null>(null);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const createdButtonRef = useRef<HTMLButtonElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const create = useAlbumMutation((saved) => {
    setCreatedAlbum(saved);
    setCreating(false);
  });
  const add = useAddToAlbum(photoIds, () => {
    completedRef.current = true;
    setOpen(false);
  });
  useLayoutEffect(() => {
    if (creating) titleInputRef.current?.focus();
    else (createdButtonRef.current ?? createButtonRef.current)?.focus();
  }, [creating]);
  return (
    <Dialog
      open={open}
      dismissDisabled={create.isPending || add.isPending}
      onOpenChange={(value) => {
        if (value) add.reset();
        if (!value && creating) setCreating(false);
        else setOpen(value);
      }}
    >
      {!onMenuClose && (
        <DialogTrigger asChild>
          {iconOnly ? (
            <IconButton
              {...triggerProps}
              label={t('addToAlbum')}
              disabled={!photoIds.length || photoIds.length > 1000}
            >
              <FolderPlus />
            </IconButton>
          ) : (
            <Button
              {...triggerProps}
              variant="ghost"
              className="rounded-full"
              disabled={!photoIds.length || photoIds.length > 1000}
            >
              <FolderPlus />
              {t('addToAlbum')}
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent
        {...(creating && { 'aria-describedby': undefined })}
        morphFrom="toolbar"
        morphResize
        morphFrameClassName={creating ? undefined : 'w-120'}
        alignToolbar={alignToolbar}
        placement="bottom"
        onCloseAutoFocus={(event) => {
          setCreatedAlbum(null);
          if (onMenuClose) {
            event.preventDefault();
            onMenuClose();
          }
          if (completedRef.current) {
            completedRef.current = false;
            onDone();
          }
        }}
      >
        {creating ? (
          <AlbumTitleForm
            label={t('createAlbum')}
            inputRef={titleInputRef}
            mutation={create}
            onCancel={() => setCreating(false)}
          />
        ) : (
          <DialogHeader>
            <DialogTitle>{t('addToAlbum')}</DialogTitle>
            <DialogDescription>{t('selectedCount', { count: photoIds.length })}</DialogDescription>
          </DialogHeader>
        )}
        {open && (
          <AlbumPicker
            hidden={creating}
            createButtonRef={createButtonRef}
            createdAlbum={createdAlbum}
            createdButtonRef={createdButtonRef}
            onCreate={() => {
              create.reset();
              setCreatedAlbum(null);
              setCreating(true);
            }}
            mutation={add}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function AlbumPicker({
  mutation,
  hidden,
  createButtonRef,
  createdAlbum,
  createdButtonRef,
  onCreate,
}: {
  mutation: ReturnType<typeof useAddToAlbum>;
  hidden: boolean;
  createButtonRef: React.Ref<HTMLButtonElement>;
  createdAlbum: AlbumDto | null;
  createdButtonRef: React.Ref<HTMLButtonElement>;
  onCreate: () => void;
}) {
  const t = useTranslations();
  const query = useAlbums('none', 'pinned');
  const gridClassName = 'grid grid-cols-2 gap-3 p-1 @2xs:grid-cols-3';
  const albums: Omit<AlbumSummaryDto, 'createdAt'>[] = mergeAlbumPages(
    query.data?.pages.map((page) => page.groups) ?? [],
  ).flatMap((group) => group.albums);
  // Pinned albums may fill every loaded page.
  if (createdAlbum && !albums.some((album) => album.albumId === createdAlbum.albumId)) {
    albums.push({ ...createdAlbum, cover: null, photosCount: 0 });
  }
  return (
    <div hidden={hidden} className="flex min-h-0 min-w-0 flex-col gap-3">
      <Button
        ref={createButtonRef}
        variant="outline"
        className="self-start rounded-full"
        onClick={onCreate}
        disabled={mutation.isPending}
      >
        <Plus data-icon="inline-start" />
        {t('createAlbum')}
      </Button>
      <ErrorNotice
        error={query.isFetchNextPageError ? null : query.error}
        retry={() => void query.refetch()}
      />
      <ErrorNotice error={mutation.error} />
      <div className="@container max-h-[60dvh] overflow-y-auto overscroll-contain">
        {query.isPending && <AlbumGridSkeleton grouped={false} gridClassName={gridClassName} />}
        {!!albums.length && (
          <div className={gridClassName}>
            {albums.map((album) => (
              <div key={album.albumId} className="relative min-w-0">
                <AlbumPreview album={album} variant="picker" />
                <ActionButton
                  ref={album.albumId === createdAlbum?.albumId ? createdButtonRef : undefined}
                  aria-label={`${album.title} ${t('photoCount', { count: album.photosCount })}`}
                  title={album.title}
                  busy={mutation.isPending && mutation.variables === album.albumId}
                  className="absolute inset-0 h-full w-full rounded-2xl p-0 hover:bg-accent/30 focus:ring-2 focus:ring-ring"
                  variant="ghost"
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate(album.albumId)}
                />
              </div>
            ))}
          </div>
        )}
        {!query.isPending && !query.isError && !albums.length && (
          <EmptyText>{t('emptyAlbums')}</EmptyText>
        )}
        <InfiniteScroll query={query} />
      </div>
    </div>
  );
}
