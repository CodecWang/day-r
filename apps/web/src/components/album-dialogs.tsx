'use client';

import { useQueryClient } from '@tanstack/react-query';
import { FolderPlus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { invalidateLibraryQueries, useAlbums, useLibraryMutation } from '@/hooks/use-library';
import { api, mergeAlbumPages } from '@/lib/api';

import { EmptyText, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { InfiniteScroll } from './infinite-scroll';
import { ActionButton, SectionSkeleton } from './loading';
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
import { Field, FieldError } from './ui/field';
import { Input } from './ui/input';
import { Label } from './ui/label';
import type { MorphOrigin } from './ui/morph-origin';

export function AlbumTitleDialog({
  albumId,
  initialTitle = '',
  defaultOpen = false,
  hideTrigger = false,
  triggerVariant = 'ghost',
  onClose,
  morphFrom = 'toolbar',
  alignToolbar = false,
}: {
  albumId?: string;
  initialTitle?: string;
  defaultOpen?: boolean;
  hideTrigger?: boolean;
  triggerVariant?: 'default' | 'ghost';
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
  const invalid = title.length > 0 && !title.trim();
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
          <Button variant={triggerVariant} className="rounded-full">
            {!albumId && <Plus data-icon="inline-start" />}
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
          <DialogDescription className={invalid ? 'sr-only' : undefined}>
            {t('invalidTitle')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            mutation.mutate(title);
          }}
        >
          <Field data-invalid={invalid}>
            <Label htmlFor="album-title">{t('albumTitle')}</Label>
            <Input
              id="album-title"
              aria-invalid={invalid}
              aria-describedby={invalid ? 'album-title-error' : undefined}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (mutation.isError) mutation.reset();
              }}
              maxLength={64}
              required
            />
            {invalid && <FieldError id="album-title-error">{t('invalidTitle')}</FieldError>}
          </Field>
          <ErrorNotice error={mutation.error} />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-full"
              disabled={mutation.isPending}
              onClick={() => setOpen(false)}
            >
              {t('cancel')}
            </Button>
            <ActionButton
              type="submit"
              className="rounded-full"
              busy={mutation.isPending}
              disabled={!title.trim()}
            >
              {t('save')}
            </ActionButton>
          </DialogFooter>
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
          <ActionButton
            className="rounded-full"
            variant="destructive"
            busy={mutation.isPending}
            onClick={() => mutation.mutate(undefined)}
          >
            {label}
          </ActionButton>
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
      {query.isPending && <SectionSkeleton variant="list" />}
      <ErrorNotice
        error={query.isFetchNextPageError ? null : query.error}
        retry={() => void query.refetch()}
      />
      <ErrorNotice error={mutation.error} />
      {albums.map((album) => (
        <ActionButton
          key={album.albumId}
          busy={mutation.isPending && mutation.variables === album.albumId}
          className="w-full justify-between"
          variant="outline"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate(album.albumId)}
        >
          <span className="flex w-full justify-between gap-2">
            {album.title}
            <span>{album.photosCount}</span>
          </span>
        </ActionButton>
      ))}
      {!query.isPending && !query.isError && !albums.length && (
        <EmptyText>{t('emptyAlbums')}</EmptyText>
      )}
      <InfiniteScroll query={query} />
      <AlbumTitleDialog />
    </div>
  );
}
