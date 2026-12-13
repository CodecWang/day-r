'use client';

import { Ellipsis, ImageOff, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { useLibraryMutation } from '@/hooks/use-library';
import { api } from '@/lib/api';
import type { AlbumDto } from '@day-r/dto';

import { AlbumTitleDialog, ConfirmDialog } from './album-dialogs';
import { ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import type { MorphOrigin } from './ui/morph-origin';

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
          <IconButton ref={triggerRef} label={t('more')} className={className}>
            <Ellipsis />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-40"
          onCloseAutoFocus={(event) => {
            if (dialog) event.preventDefault();
          }}
        >
          <DropdownMenuItem disabled={pin.isPending} onSelect={() => pin.mutate(!album.pinned)}>
            {album.pinned ? <PinOff /> : <Pin />}
            {t(album.pinned ? 'unpin' : 'pin')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('rename')}>
            <Pencil />
            {t('rename')}
          </DropdownMenuItem>
          {album.coverId && (
            <DropdownMenuItem disabled={cover.isPending} onSelect={() => cover.mutate(undefined)}>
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
      {(pin.error || cover.error) && (
        <div className="material-surface absolute top-12 right-0 z-30 w-72 rounded-2xl border shadow-lg">
          <ErrorNotice error={pin.error || cover.error} />
        </div>
      )}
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
