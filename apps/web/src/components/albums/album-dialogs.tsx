import { useQueryClient } from '@tanstack/react-query';
import { FolderPlus, Plus } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useContext, useLayoutEffect, useRef, useState } from 'react';

import { invalidateLibraryQueries, useAlbums, useLibraryMutation } from '@/hooks/use-library';
import { api } from '@/lib/api';
import { SearchFilterContext } from '@/lib/photo-search';
import type { AlbumDto } from '@day-r/dto';

import { IconButton } from '../icon-button';
import { InlineLoading } from '../loading';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';
import type { MorphOrigin } from '../ui/morph-origin';
import { useNotify } from '../ui/sonner';
import { useAlbumMutation, AlbumTitleForm } from './album-title-form';

const AlbumPicker = dynamic(() => import('./album-picker'), {
  ssr: false,
  loading: () => (
    <div className="h-[60dvh]">
      <InlineLoading />
    </div>
  ),
});

function AlbumChoices({
  opening,
  ...props
}: Omit<React.ComponentProps<typeof AlbumPicker>, 'query' | 'reserveHeight'> & {
  opening: boolean;
}) {
  const query = useAlbums('none', 'pinned');
  const [cold] = useState(query.isPending);
  return <AlbumPicker {...props} query={query} reserveHeight={opening && cold} />;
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

export function useAlbumCover(onDone?: () => void) {
  const t = useTranslations();
  const notify = useNotify();
  const cover = useLibraryMutation(({ albumId, photoId }: { albumId: string; photoId: string }) =>
    api.cover(albumId, photoId),
  );
  const setCover = (albumId: string, photoId: string) => {
    const key = `cover:${albumId}`;
    cover.mutate(
      { albumId, photoId },
      {
        onError: (error) => notify.error(key, t('errors.cover'), error),
        onSuccess: () => {
          notify.success(key, t('errors.coverSet'));
          onDone?.();
        },
      },
    );
  };
  return { setCover, isPending: cover.isPending };
}

export function useAddToAlbum(photoIds: string[], onDone: () => void) {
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
  const reduced = useReducedMotion();
  const [settled, setSettled] = useState(false);
  const [gridReady, setGridReady] = useState(false);
  const notify = useNotify();
  const completedRef = useRef(false);
  const [creating, setCreating] = useState(false);
  const [createdAlbum, setCreatedAlbum] = useState<AlbumDto | null>(null);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const createdButtonRef = useRef<HTMLButtonElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const add = useAddToAlbum(photoIds, () => {
    completedRef.current = true;
    setOpen(false);
  });
  const create = useAlbumMutation((saved) => {
    setCreatedAlbum(saved);
    add.mutate(saved.albumId, {
      onError: () => setCreating(false),
      onSuccess: () => notify.success(`album:${saved.albumId}`, t('savedAndAdded')),
    });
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
        if (value) {
          add.reset();
          setSettled(false);
          setGridReady(false);
        }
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
        onMorphLayoutComplete={() => setSettled(true)}
        alignToolbar={alignToolbar}
        placement="bottom"
        onCloseAutoFocus={(event) => {
          setCreating(false);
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
            submitLabel={t('saveAndAdd')}
            saving={create.isPending || add.isPending}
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
          <div hidden={creating} className="flex min-h-0 min-w-0 flex-col gap-3">
            <Button
              ref={createButtonRef}
              variant="outline"
              className="self-start rounded-full"
              onClick={() => {
                create.reset();
                setCreatedAlbum(null);
                setCreating(true);
              }}
              disabled={add.isPending}
            >
              <Plus data-icon="inline-start" />
              {t('createAlbum')}
            </Button>
            <AlbumChoices
              opening={!reduced && (!settled || !gridReady)}
              onReady={settled ? setGridReady : undefined}
              createdAlbum={createdAlbum}
              createdButtonRef={createdButtonRef}
              mutation={add}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
