'use client';

import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { invalidateLibraryQueries, useLibraryMutation } from '@/hooks/use-library';
import { api, mergePhotoPages, nextPageOffset } from '@/lib/api';
import { ALBUM_PICKER_PHOTO_SIZE } from '@/lib/store';

import { EmptyState, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { InfiniteScroll } from './infinite-scroll';
import { ActionButton, PhotoGridSkeleton } from './loading';
import { PhotoList } from './photo-list';
import { UploadButton } from './tasks';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import type { MorphOrigin } from './ui/morph-origin';

export function AddPhotosDialog({
  albumId,
  albumTitle,
  compact = false,
  morphFrom = 'toolbar',
}: {
  albumId: string;
  albumTitle: string;
  compact?: boolean;
  morphFrom?: MorphOrigin;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      {compact ? (
        <IconButton
          ref={triggerRef}
          label={t('addPhotos')}
          className="sm:@min-[38rem]/header:w-auto sm:@min-[38rem]/header:gap-2 sm:@min-[38rem]/header:px-3"
          onClick={() => setOpen(true)}
        >
          <ImagePlus />
          <span className="hidden sm:@min-[38rem]/header:inline">{t('addPhotosAction')}</span>
        </IconButton>
      ) : (
        <Button ref={triggerRef} className="rounded-full" onClick={() => setOpen(true)}>
          <ImagePlus data-icon="inline-start" />
          {t('addPhotos')}
        </Button>
      )}
      {open && (
        <AlbumPhotoPicker
          albumId={albumId}
          albumTitle={albumTitle}
          morphFrom={morphFrom}
          onClose={() => {
            setOpen(false);
            triggerRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

function AlbumPhotoPicker({
  albumId,
  albumTitle,
  morphFrom,
  onClose,
}: {
  albumId: string;
  albumTitle: string;
  morphFrom: MorphOrigin;
  onClose: () => void;
}) {
  const t = useTranslations();
  const client = useQueryClient();
  const sessionId = useId();
  const [open, setOpen] = useState(true);
  const [changes, setChanges] = useState<Map<string, boolean>>(() => new Map());
  const [confirmation, setConfirmation] = useState<'remove' | 'discard' | null>(null);
  const confirmationTriggerRef = useRef<HTMLElement | null>(null);
  const confirmationTitleRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (confirmation) confirmationTitleRef.current?.focus();
    else {
      confirmationTriggerRef.current?.focus({ preventScroll: true });
      confirmationTriggerRef.current = null;
    }
  }, [confirmation]);
  const completedRef = useRef(false);
  const handoffRef = useRef(false);
  const query = useInfiniteQuery({
    queryKey: ['photos', 'album-picker', albumId, sessionId],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.albumPhotoPicker(albumId, pageParam, signal),
    getNextPageParam: nextPageOffset,
    // Keep the membership baseline stable for this editing session.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: open,
  });
  const groups = mergePhotoPages(query.data?.pages.map((page) => page.groups) ?? []);
  const members = new Set(query.data?.pages.flatMap((page) => page.memberPhotoIds) ?? []);
  const selected = groups.flatMap((group) =>
    group.photos
      .filter((photo) => changes.get(photo.photoId) ?? members.has(photo.photoId))
      .map((photo) => photo.photoId),
  );
  const addPhotoIds = [...changes].filter(([, checked]) => checked).map(([id]) => id);
  const removePhotoIds = [...changes].filter(([, checked]) => !checked).map(([id]) => id);
  const overLimit = changes.size > 1000;
  const mutation = useLibraryMutation(
    () => api.patchAlbumPhotos(albumId, { addPhotoIds, removePhotoIds }),
    () => {
      completedRef.current = true;
      setOpen(false);
    },
    { invalidateOnSuccess: false },
  );
  const showConfirmation = (value: 'remove' | 'discard', trigger = document.activeElement) => {
    confirmationTriggerRef.current = trigger instanceof HTMLElement ? trigger : null;
    setConfirmation(value);
  };
  const cancelConfirmation = () => {
    mutation.reset();
    setConfirmation(null);
  };
  const requestClose = () => {
    if (mutation.isPending) return;
    if (confirmation) cancelConfirmation();
    else if (changes.size) showConfirmation('discard');
    else setOpen(false);
  };
  const save = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (removePhotoIds.length) showConfirmation('remove', event.currentTarget);
    else mutation.mutate(undefined);
  };
  const setPhotoSelection = (photoIds: string[], checked: boolean) => {
    mutation.reset();
    setChanges((previous) => {
      const next = new Map(previous);
      for (const id of photoIds) {
        if (checked === members.has(id)) next.delete(id);
        else next.set(id, checked);
      }
      return next;
    });
  };

  return (
    <Dialog
      open={open}
      dismissDisabled={mutation.isPending}
      onOpenChange={(value) => {
        if (!value) requestClose();
      }}
    >
      <DialogContent
        morphFrom={morphFrom}
        alignToolbar={morphFrom === 'toolbar'}
        morphResize
        morphFrameClassName={confirmation ? undefined : 'w-5xl'}
        className={confirmation ? undefined : 'p-0 sm:max-w-5xl'}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (handoffRef.current) return;
          onClose();
          if (completedRef.current) void invalidateLibraryQueries(client);
        }}
      >
        <div
          hidden={!!confirmation}
          className="flex h-[calc(100dvh-6rem)] min-h-0 min-w-0 flex-col sm:h-[min(48rem,calc(100dvh-6rem))]"
        >
          {!confirmation && (
            <DialogHeader className="shrink-0 p-6">
              <DialogTitle>{t('addPhotosTo', { title: albumTitle })}</DialogTitle>
              <DialogDescription>{t('addPhotosHint')}</DialogDescription>
            </DialogHeader>
          )}
          <div
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2"
            data-slot="photo-picker-scroll"
          >
            {query.isPending && <PhotoGridSkeleton picker />}
            <ErrorNotice
              error={query.isFetchNextPageError ? null : query.error}
              retry={() => void query.refetch()}
            />
            {!query.isPending && !query.isError && !groups.length && (
              <EmptyState
                icon={ImagePlus}
                title={t('emptyPhotos')}
                description={t('emptyPhotosHint')}
              />
            )}
            <PhotoList
              groups={groups}
              photoSize={ALBUM_PICKER_PHOTO_SIZE}
              pagination={query}
              total={query.data?.pages[0].total}
              selected={selected}
              selecting
              disabled={mutation.isPending}
              onSelect={(photo) => {
                setPhotoSelection(
                  [photo.photoId],
                  !(changes.get(photo.photoId) ?? members.has(photo.photoId)),
                );
              }}
              onSelectGroup={(photos, allSelected) =>
                setPhotoSelection(
                  photos.map((photo) => photo.photoId),
                  !allSelected,
                )
              }
            />
            <InfiniteScroll query={query} />
          </div>
          <div className="flex shrink-0 flex-col gap-3 border-t p-4">
            {!confirmation && <ErrorNotice error={mutation.error} />}
            {overLimit && <Alert variant="warning">{t('albumPhotoChangeLimit')}</Alert>}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <output className="text-sm text-muted-foreground tabular-nums">
                {t('albumPhotoChanges', {
                  added: addPhotoIds.length,
                  removed: removePhotoIds.length,
                })}
              </output>
              {!!changes.size && (
                <Button
                  variant="ghost"
                  className="rounded-full"
                  disabled={mutation.isPending}
                  onClick={() => {
                    setChanges(new Map());
                    mutation.reset();
                  }}
                >
                  <RotateCcw data-icon="inline-start" />
                  {t('resetChanges')}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <UploadButton
                variant="outline"
                disabled={mutation.isPending}
                onBeforeOpenFilePicker={() => {
                  handoffRef.current = true;
                  flushSync(() => setOpen(false));
                }}
                onFilePickerReturn={() => {
                  handoffRef.current = false;
                  setOpen(true);
                }}
              />
              <div className="ml-auto flex shrink-0 gap-2">
                <Button
                  variant="outline"
                  className="rounded-full"
                  disabled={mutation.isPending}
                  onClick={requestClose}
                >
                  {t('cancel')}
                </Button>
                <ActionButton
                  className="rounded-full"
                  busy={mutation.isPending}
                  disabled={!changes.size || overLimit}
                  onClick={save}
                >
                  {t('saveChanges')}
                </ActionButton>
              </div>
            </div>
          </div>
        </div>
        {confirmation && (
          <>
            <DialogHeader>
              <DialogTitle ref={confirmationTitleRef} tabIndex={-1}>
                {t(confirmation === 'discard' ? 'discardChanges' : 'confirmAlbumPhotoRemoval')}
              </DialogTitle>
              <DialogDescription>
                {confirmation === 'discard'
                  ? t('discardChangesHint')
                  : t('confirmAlbumPhotoRemovalHint', {
                      count: removePhotoIds.length,
                      title: albumTitle,
                    })}
              </DialogDescription>
            </DialogHeader>
            <ErrorNotice error={mutation.error} />
            <DialogFooter>
              <Button
                variant="outline"
                className="rounded-full"
                disabled={mutation.isPending}
                onClick={cancelConfirmation}
              >
                {t('cancel')}
              </Button>
              <ActionButton
                busy={mutation.isPending}
                variant="destructive"
                className="rounded-full"
                onClick={() => {
                  if (confirmation === 'discard') setOpen(false);
                  else mutation.mutate(undefined);
                }}
              >
                {t(confirmation === 'discard' ? 'discardChanges' : 'confirmAndSave')}
              </ActionButton>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
