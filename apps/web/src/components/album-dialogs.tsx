'use client';

import { useQueryClient } from '@tanstack/react-query';
import { FolderPlus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { invalidateLibraryQueries, useAlbums, useLibraryMutation } from '@/hooks/use-library';
import { api, mergeAlbumPages } from '@/lib/api';

import { ErrorNotice, Loading } from './feedback';
import { IconButton } from './icon-button';
import { InfiniteScroll } from './infinite-scroll';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import type { MorphOrigin } from './ui/morph-origin';

export function AlbumTitleDialog({
  albumId,
  initialTitle = '',
  defaultOpen = false,
  hideTrigger = false,
  onClose,
  morphFrom = 'toolbar',
  alignToolbar = false,
}: {
  albumId?: string;
  initialTitle?: string;
  defaultOpen?: boolean;
  hideTrigger?: boolean;
  onClose?: () => void;
  morphFrom?: MorphOrigin;
  alignToolbar?: boolean;
}) {
  const t = useTranslations();
  const [open, setInternalOpen] = useState(defaultOpen);
  const setOpen = (value: boolean) => {
    setInternalOpen(value);
  };
  const [title, setTitle] = useState(initialTitle);
  const mutation = useLibraryMutation(
    async (value: string) => {
      const trimmed = value.trim();
      if (!trimmed || trimmed.length > 64) throw new Error(t('invalidTitle'));
      return albumId ? api.updateAlbum(albumId, { title: trimmed }) : api.createAlbum(trimmed);
    },
    () => {
      setOpen(false);
    },
  );
  const label = t(albumId ? 'rename' : 'createAlbum');

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) {
          setOpen(value);
          setTitle(initialTitle);
          mutation.reset();
        }
      }}
    >
      {!hideTrigger && (
        <DialogTrigger asChild>
          <Button variant="ghost" className="rounded-full">
            {!albumId && <Plus />}
            {label}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        morphFrom={morphFrom}
        alignToolbar={alignToolbar}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          if (hideTrigger) event.preventDefault();
          onClose?.();
        }}
      >
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>{t('invalidTitle')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate(title);
          }}
        >
          <Label htmlFor="album-title">{t('albumTitle')}</Label>
          <Input
            id="album-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={64}
            required
          />
          <ErrorNotice error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button disabled={mutation.isPending || !title.trim()}>{t('save')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({
  label,
  description,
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
  triggerRef,
}: {
  label: string;
  description: React.ReactNode;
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
  triggerRef?: React.Ref<HTMLButtonElement>;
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
          {iconOnly ? (
            <IconButton ref={triggerRef} label={label} disabled={disabled}>
              {icon}
            </IconButton>
          ) : (
            <Button ref={triggerRef} variant="ghost" className="rounded-full" disabled={disabled}>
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
        <ErrorNotice error={mutation.error} />
        <div className="flex justify-end gap-2">
          <Button
            className="rounded-full"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => setOpen(false)}
          >
            {t('cancel')}
          </Button>
          <Button
            className="rounded-full"
            variant="destructive"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate(undefined)}
          >
            {mutation.isPending ? t('loading') : label}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AddToAlbumDialog({
  photoIds,
  onDone,
  iconOnly = false,
  alignToolbar = false,
}: {
  photoIds: string[];
  onDone: () => void;
  iconOnly?: boolean;
  alignToolbar?: boolean;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const completedRef = useRef(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {iconOnly ? (
          <IconButton label={t('addToAlbum')} disabled={photoIds.length > 1000}>
            <FolderPlus />
          </IconButton>
        ) : (
          <Button variant="ghost" className="rounded-full" disabled={photoIds.length > 1000}>
            <FolderPlus />
            {t('addToAlbum')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        morphFrom="toolbar"
        alignToolbar={alignToolbar}
        placement="bottom"
        onCloseAutoFocus={() => {
          if (completedRef.current) {
            completedRef.current = false;
            onDone();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('addToAlbum')}</DialogTitle>
          <DialogDescription>{t('selectedCount', { count: photoIds.length })}</DialogDescription>
        </DialogHeader>
        {open && (
          <AlbumPicker
            photoIds={photoIds}
            onDone={() => {
              completedRef.current = true;
              setOpen(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function AlbumPicker({ photoIds, onDone }: { photoIds: string[]; onDone: () => void }) {
  const t = useTranslations();
  const query = useAlbums();
  const mutation = useLibraryMutation(
    (id: string) => api.albumPhotos(id, photoIds, 'POST'),
    onDone,
  );
  const albums = mergeAlbumPages(query.data?.pages.map((page) => page.groups) ?? []).flatMap(
    (group) => group.albums,
  );
  return (
    <div className="max-h-[60vh] space-y-2 overflow-y-auto">
      {query.isPending && <Loading />}
      <ErrorNotice
        error={query.isFetchNextPageError ? null : query.error}
        retry={() => void query.refetch()}
      />
      <ErrorNotice error={mutation.error} />
      {albums.map((album) => (
        <Button
          key={album.albumId}
          className="w-full justify-between"
          variant="outline"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate(album.albumId)}
        >
          {album.title}
          <span>{album.photosCount}</span>
        </Button>
      ))}
      {!query.isPending && !query.isError && !albums.length && (
        <p className="py-4">{t('emptyAlbums')}</p>
      )}
      <InfiniteScroll query={query} />
      <AlbumTitleDialog />
    </div>
  );
}
