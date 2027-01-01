'use client';

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { getAlbumPickerPhotos, patchAlbumPhotos } from '@/lib/api/albums';
import { nextPhotoPage, type PhotoPage } from '@/lib/api/pagination';
import { invalidateAlbum } from '@/lib/query-invalidation';
import { maxAlbumPhotoChanges } from '@day-r/dto';

import { ErrorNotice } from '../feedback';
import { ActionButton, PhotoGridSkeleton } from '../loading';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import type { MorphOrigin } from '../ui/morph-origin';
import { UploadButton } from '../upload';

const AlbumPhotoGrid = dynamic(() => import('./album-photo-grid'), {
  ssr: false,
  loading: () => <PhotoGridSkeleton picker />,
});

export function useAlbumPickerPhotos(albumId: string, open: boolean) {
  const sessionId = useId();
  const initialPageParam: PhotoPage = { skip: 0, cursor: 'start' };
  return useInfiniteQuery({
    queryKey: ['photos', 'album-picker', albumId, sessionId],
    initialPageParam,
    queryFn: ({ pageParam, signal }) => getAlbumPickerPhotos(albumId, pageParam, signal),
    getNextPageParam: nextPhotoPage,
    // Keep the membership baseline stable for this editing session.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: open,
  });
}

export default function AlbumPhotoPicker({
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
  const [open, setOpen] = useState(true);
  const query = useAlbumPickerPhotos(albumId, open);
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
  const closingRef = useRef(false);
  const closePicker = () => {
    closingRef.current = true;
    setOpen(false);
  };
  const addPhotoIds = [...changes].filter(([, checked]) => checked).map(([id]) => id);
  const removePhotoIds = [...changes].filter(([, checked]) => !checked).map(([id]) => id);
  const overLimit = changes.size > maxAlbumPhotoChanges;
  const mutation = useMutation({
    mutationFn: () => patchAlbumPhotos(albumId, { addPhotoIds, removePhotoIds }),
    onSuccess: () => {
      completedRef.current = true;
      closePicker();
    },
  });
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
    else closePicker();
  };
  const save = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (removePhotoIds.length) showConfirmation('remove', event.currentTarget);
    else mutation.mutate(undefined);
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
          // A native chooser can return before the previous focus scope finishes unmounting.
          if (!closingRef.current) return;
          onClose();
          if (completedRef.current) void invalidateAlbum(client, albumId, 'membership');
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
            data-photo-scroll=""
          >
            <AlbumPhotoGrid
              query={query}
              selectionDelta={addPhotoIds.length - removePhotoIds.length}
              changes={changes}
              disabled={mutation.isPending}
              onChange={(update) => {
                mutation.reset();
                setChanges(update);
              }}
            />
          </div>
          <div className="flex shrink-0 flex-col gap-3 border-t p-4">
            {!confirmation && <ErrorNotice error={mutation.error} />}
            {overLimit && (
              <Alert variant="warning">
                {t('albumPhotoChangeLimit', { count: maxAlbumPhotoChanges })}
              </Alert>
            )}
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
                  flushSync(() => setOpen(false));
                }}
                onFilePickerReturn={() => {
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
                  if (confirmation === 'discard') closePicker();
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
