'use client';

import { Ellipsis, ImageOff, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { useLibraryMutation } from '@/hooks/use-library';
import { api } from '@/lib/api';
import type { AlbumDto } from '@day-r/dto';

import { AlbumTitleDialog, ConfirmDialog } from './album-dialogs';
import { IconButton } from './icon-button';
import { ActionIcon } from './loading';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import type { MorphOrigin } from './ui/morph-origin';
import { useNotify } from './ui/sonner';

export function AlbumActions({
  album,
  onDeleted,
  className,
  morphFrom = 'toolbar',
}: {
  album: AlbumDto;
  onDeleted?: () => void;
  className?: string;
  morphFrom?: MorphOrigin;
}) {
  const t = useTranslations();
  const notify = useNotify();
  const pinId = `pin:${album.albumId}`;
  const coverId = `cover:${album.albumId}`;
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeDialog = () => {
    setDialog(null);
    triggerRef.current?.focus();
  };
  const pin = useLibraryMutation((pinned: boolean) => api.updateAlbum(album.albumId, { pinned }));
  const cover = useLibraryMutation(() => api.cover(album.albumId, null));

  return (
    <div className="relative">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <IconButton
            ref={triggerRef}
            label={t('more')}
            className={className}
            aria-busy={pin.isPending || cover.isPending}
          >
            <ActionIcon busy={pin.isPending || cover.isPending} icon={Ellipsis} />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-40"
          onCloseAutoFocus={(event) => {
            if (dialog) event.preventDefault();
          }}
        >
          <DropdownMenuItem
            disabled={pin.isPending}
            onSelect={() =>
              pin.mutate(!album.pinned, {
                onError: (error) => notify.error(pinId, t('errors.pin'), error),
                onSuccess: () => notify.dismiss(pinId),
              })
            }
          >
            {album.pinned ? <PinOff /> : <Pin />}
            {t(album.pinned ? 'unpin' : 'pin')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('rename')}>
            <Pencil />
            {t('rename')}
          </DropdownMenuItem>
          {album.coverId && (
            <DropdownMenuItem
              disabled={cover.isPending}
              onSelect={() =>
                cover.mutate(undefined, {
                  onError: (error) => notify.error(coverId, t('errors.cover'), error),
                  onSuccess: () => notify.dismiss(coverId),
                })
              }
            >
              <ImageOff />
              {t('clearCover')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
            <Trash2 />
            {t('delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === 'rename' && (
        <AlbumTitleDialog
          albumId={album.albumId}
          initialTitle={album.title}
          defaultOpen
          hideTrigger
          morphFrom={morphFrom}
          alignToolbar={morphFrom === 'toolbar'}
          onClose={closeDialog}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          label={t('delete')}
          description={t('deleteAlbumHint')}
          defaultOpen
          hideTrigger
          morphFrom={morphFrom}
          alignToolbar={morphFrom === 'toolbar'}
          refreshAfterClose={morphFrom === 'shell'}
          action={() => api.deleteAlbum(album.albumId)}
          onClose={closeDialog}
          onDone={onDeleted}
        />
      )}
    </div>
  );
}
