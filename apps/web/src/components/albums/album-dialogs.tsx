import { useQueryClient } from '@tanstack/react-query';
import { FolderPlus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useContext, useLayoutEffect, useRef, useState } from 'react';

import { useAlbums, useLibraryMutation } from '@/hooks/use-library';
import { patchAlbumPhotos, setAlbumCover, updateAlbumPhotos } from '@/lib/api/albums';
import { SearchFilterContext } from '@/lib/photo-search';
import { canSelectPhotos } from '@/lib/photo-selection';
import { invalidateAlbum } from '@/lib/query-invalidation';
import type { AlbumDto } from '@day-r/dto';

import { IconButton } from '../icon-button';
import { AlbumGridSkeleton } from '../loading';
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
  loading: () => <AlbumGridSkeleton grouped={false} picker />,
});

function AlbumChoices(props: Omit<React.ComponentProps<typeof AlbumPicker>, 'query'>) {
  const query = useAlbums('none', 'pinned');
  return <AlbumPicker {...props} query={query} />;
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
          if (album && savedRef.current) void invalidateAlbum(client, album.albumId, 'edit');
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
  const cover = useLibraryMutation(
    ({ albumId, photoId }: { albumId: string; photoId: string }) => setAlbumCover(albumId, photoId),
    (client, { albumId }) => invalidateAlbum(client, albumId, 'presentation'),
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

export function useRemoveFromAlbum() {
  const client = useQueryClient();
  const notify = useNotify();
  const t = useTranslations();
  return async (albumId: string, photoIds: string[]) => {
    const album = client.getQueryData<AlbumDto>(['album', albumId]);
    const { count } = await updateAlbumPhotos(albumId, photoIds, 'DELETE');
    await invalidateAlbum(client, albumId, 'membership');
    if (count !== photoIds.length) {
      notify.warning(
        `removed:${albumId}`,
        t('partialAlbumRemoval', { count, total: photoIds.length }),
      );
      return;
    }
    notify.undo(t('removedFromAlbum', { count }), async () => {
      // POST overwrites the cover. PATCH only fills an empty cover with the first addition.
      const cover = album?.coverId;
      const addPhotoIds =
        cover && photoIds.includes(cover)
          ? [cover, ...photoIds.filter((id) => id !== cover)]
          : photoIds;
      await patchAlbumPhotos(albumId, { addPhotoIds, removePhotoIds: [] });
      await invalidateAlbum(client, albumId, 'membership');
    });
  };
}

type Destination = Pick<AlbumDto, 'albumId' | 'title'> & { created?: boolean };

export function useAddToAlbum(photoIds: string[], onDone: () => void) {
  const t = useTranslations();
  const router = useRouter();
  const notify = useNotify();
  return useLibraryMutation(
    async (album: Destination) => {
      const { count } = await updateAlbumPhotos(album.albumId, photoIds, 'POST');
      return { ...album, count };
    },
    (client, album) => invalidateAlbum(client, album.albumId, 'membership'),
    ({ albumId, title, created, count }) => {
      onDone();
      const message = created
        ? t('savedAndAdded', { title })
        : t(count ? 'addedToAlbum' : 'alreadyInAlbum', { title });
      notify.success(`album:${albumId}`, message, 5000, {
        label: t('viewAlbumResult'),
        onClick: () => router.push(`/albums/${encodeURIComponent(albumId)}`),
      });
    },
  );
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
  const add = useAddToAlbum(photoIds, () => {
    completedRef.current = true;
    setOpen(false);
  });
  const create = useAlbumMutation((saved) => {
    setCreatedAlbum(saved);
    add.mutate(
      { ...saved, created: true },
      {
        onError: () => setCreating(false),
      },
    );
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
              disabled={!canSelectPhotos(photoIds.length)}
            >
              <FolderPlus />
            </IconButton>
          ) : (
            <Button
              {...triggerProps}
              variant="ghost"
              className="rounded-full"
              disabled={!canSelectPhotos(photoIds.length)}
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
