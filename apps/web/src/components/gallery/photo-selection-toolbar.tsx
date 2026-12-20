'use client';

import {
  FolderPlus,
  ImageIcon,
  ImageMinus,
  SquareDashedMousePointer,
  SquareDashedXCorner,
  Trash2,
  Star,
  Tags,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';

import { useLibraryMutation } from '@/hooks/use-library';
import { useButtonShortcut, useShortcut } from '@/hooks/use-shortcut';
import { api } from '@/lib/api';
import { SELECT_ALL_SHORTCUTS } from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';
import type { PhotoDto } from '@day-r/dto';

import { AddToAlbumDialog } from '../albums/album-dialogs';
import { ConfirmDialog } from '../confirm-dialog';
import { IconButton } from '../icon-button';
import { ActionIcon } from '../loading';
import { PhotoSelectionMenu } from '../photo-download';
import { ActionToolbar } from '../ui/action-toolbar';
import { DropdownMenuGroup, DropdownMenuItem } from '../ui/dropdown-menu';
import { useNotify } from '../ui/sonner';

const BulkPhotoAttributesDialog = dynamic(
  () => import('../photo-attributes').then((module) => module.BulkPhotoAttributesDialog),
  { ssr: false },
);

export default function PhotoSelectionToolbar({
  selected,
  photos,
  scope,
  albumId,
  canEdit,
  pending,
}: {
  selected: string[];
  photos: PhotoDto[];
  scope: string;
  albumId?: string;
  canEdit: boolean;
  pending: boolean;
}) {
  const t = useTranslations();
  const notify = useNotify();
  const clear = useAppStore((state) => state.clearSelection);
  const selectPhotos = useAppStore((state) => state.selectPhotos);
  const selectionMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const selectAllRef = useRef<HTMLButtonElement>(null);
  const [compactMenu, setCompactMenu] = useState(false);
  const [selectionDialog, setSelectionDialog] = useState<
    'album' | 'delete' | 'rating' | 'tags' | null
  >(null);
  const closeSelectionDialog = () => {
    setSelectionDialog(null);
    const trigger = deleteTriggerRef.current;
    if (selectionDialog === 'delete' && trigger?.getClientRects().length) trigger.focus();
    else selectionMenuTriggerRef.current?.focus();
  };

  const cover = useLibraryMutation(({ albumId, photoId }: { albumId: string; photoId: string }) =>
    api.cover(albumId, photoId),
  );
  const setCover = (id: string) => {
    const key = `cover:${id}`;
    cover.mutate(
      { albumId: id, photoId: selected[0] },
      {
        onError: (error) => notify.error(key, t('errors.cover'), error),
        onSuccess: () => {
          notify.success(key, t('errors.coverSet'));
          clear();
        },
      },
    );
  };

  const selectAll = () =>
    selectPhotos(
      photos.map((photo) => photo.photoId),
      scope,
    );

  const selectionDisabled = !selected.length || selected.length > 1000;
  const selectAllDisabled = !photos.length || photos.length > 1000;

  const selectAllShortcut = useShortcut(
    'selection',
    SELECT_ALL_SHORTCUTS,
    () => {
      selectAll();
      return true;
    },
    () => !selectAllDisabled && !selectionDialog,
  );

  const clearShortcut = useButtonShortcut('selection', 'Escape');
  const canEditSelection = () => canEdit && !selectionDisabled && !pending && !selectionDialog;
  const albumTriggerRef = useRef<HTMLButtonElement>(null);
  const albumShortcut = useShortcut(
    'selection',
    'a',
    () => {
      if (albumId) setSelectionDialog('album');
      else albumTriggerRef.current?.click();
      return true;
    },
    canEditSelection,
  );
  const tagsShortcut = useShortcut(
    'selection',
    't',
    () => {
      setSelectionDialog('tags');
      return true;
    },
    canEditSelection,
  );
  const deleteShortcut = useShortcut(
    'selection',
    'd',
    () => {
      setSelectionDialog('delete');
      return true;
    },
    canEditSelection,
  );

  return (
    <ActionToolbar disabled={pending}>
      <IconButton
        ref={selectAllRef}
        {...selectAllShortcut}
        label={t('selectAll')}
        className="hidden sm:@min-[38rem]/header:inline-flex"
        disabled={selectAllDisabled}
        onClick={selectAll}
      >
        <SquareDashedMousePointer />
      </IconButton>
      <IconButton label={t('clear')} onClick={clear} {...clearShortcut}>
        <SquareDashedXCorner />
      </IconButton>
      <output className="text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:@min-[38rem]/header:px-2 sm:@min-[38rem]/header:text-sm">
        {t('selectedCount', { count: selected.length })}
      </output>
      <hr aria-hidden="true" className="mx-1 h-5 w-px shrink-0 border-0 bg-muted-foreground" />
      {canEdit && !albumId && (
        <AddToAlbumDialog
          triggerProps={{ ref: albumTriggerRef, ...albumShortcut }}
          photoIds={selected}
          onDone={clear}
          iconOnly
          alignToolbar
        />
      )}
      {canEdit && (
        <>
          {albumId && selected.length === 1 && (
            <IconButton
              label={t('cover')}
              className="hidden sm:@min-[38rem]/header:inline-flex"
              disabled={cover.isPending}
              aria-busy={cover.isPending}
              onClick={() => setCover(albumId)}
            >
              <ActionIcon busy={cover.isPending} icon={ImageIcon} />
            </IconButton>
          )}
          {albumId && (
            <ConfirmDialog
              label={t('removeFromAlbum')}
              alignToolbar
              description={t('removeHint')}
              icon={<ImageMinus />}
              iconOnly
              disabled={selectionDisabled}
              action={() => api.albumPhotos(albumId, selected, 'DELETE')}
              onDone={clear}
            />
          )}
          <IconButton
            ref={deleteTriggerRef}
            {...deleteShortcut}
            className="hidden sm:@min-[38rem]/header:inline-flex"
            label={t('trash.move')}
            disabled={selectionDisabled}
            onClick={() => setSelectionDialog('delete')}
          >
            <Trash2 />
          </IconButton>
        </>
      )}
      <PhotoSelectionMenu
        triggerRef={selectionMenuTriggerRef}
        photoIds={selected}
        albumId={albumId}
        dialogOpen={!!selectionDialog}
        onOpen={() => {
          // The portalled menu cannot query the header container.
          setCompactMenu(!selectAllRef.current?.getClientRects().length);
        }}
      >
        <DropdownMenuGroup>
          {canEdit && albumId && (
            <DropdownMenuItem
              {...albumShortcut}
              disabled={selectionDisabled}
              onSelect={() => setSelectionDialog('album')}
            >
              <FolderPlus />
              {t('addToAlbum')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            disabled={selectionDisabled}
            onSelect={() => setSelectionDialog('rating')}
          >
            <Star />
            {t('photoAttributes.setRating')}
          </DropdownMenuItem>
          {canEdit && (
            <DropdownMenuItem
              disabled={selectionDisabled}
              {...tagsShortcut}
              onSelect={() => setSelectionDialog('tags')}
            >
              <Tags />
              {t('photoAttributes.editTags')}
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        {compactMenu && (
          <DropdownMenuGroup>
            <DropdownMenuItem
              {...selectAllShortcut}
              disabled={selectAllDisabled}
              onSelect={selectAll}
            >
              <SquareDashedMousePointer />
              {t('selectAll')}
            </DropdownMenuItem>
            {canEdit && albumId && selected.length === 1 && (
              <DropdownMenuItem disabled={cover.isPending} onSelect={() => setCover(albumId)}>
                <ImageIcon />
                {t('cover')}
              </DropdownMenuItem>
            )}
            {canEdit && (
              <DropdownMenuItem
                variant="destructive"
                {...deleteShortcut}
                disabled={selectionDisabled}
                onSelect={() => setSelectionDialog('delete')}
              >
                <Trash2 />
                {t('trash.move')}
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
        )}
      </PhotoSelectionMenu>
      {(selectionDialog === 'rating' || selectionDialog === 'tags') && (
        <BulkPhotoAttributesDialog
          kind={selectionDialog}
          photoIds={selected}
          onClose={closeSelectionDialog}
          onDone={clear}
        />
      )}
      {canEdit && selectionDialog === 'album' && albumId && (
        <AddToAlbumDialog
          photoIds={selected}
          onMenuClose={closeSelectionDialog}
          onDone={clear}
          alignToolbar
        />
      )}
      {canEdit && selectionDialog === 'delete' && (
        <ConfirmDialog
          label={t('trash.move')}
          alignToolbar
          description={t('deletePhotosHint')}
          defaultOpen
          hideTrigger
          action={() => api.deletePhotos(selected)}
          onClose={closeSelectionDialog}
          onDone={clear}
        />
      )}
    </ActionToolbar>
  );
}
