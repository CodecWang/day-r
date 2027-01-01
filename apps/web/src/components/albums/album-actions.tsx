'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Ellipsis, ImageOff, Pencil, Pin, PinOff, Share2, Sparkles, Trash2 } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { findOrigin } from '@/hooks/use-browse-history';
import { useLibraryMutation } from '@/hooks/use-library';
import { updateAlbum, setAlbumCover, deleteAlbum } from '@/lib/api/albums';
import { invalidateAlbum } from '@/lib/query-invalidation';
import { cn } from '@/lib/utils';
import type { AlbumDto } from '@day-r/dto';

import { CardToggle } from '../card-toggle';
import { ConfirmDialog } from '../confirm-dialog';
import { IconButton } from '../icon-button';
import { ActionIcon } from '../loading';
import { useSession } from '../session';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { MorphOrigin } from '../ui/morph-origin';
import { useNotify } from '../ui/sonner';
import { AlbumTitleDialog } from './album-dialogs';
import { ShareDialog } from './shares';

import styles from '../collection-card.module.css';

export function AlbumActions({
  album,
  cardGroup,
  selectionItem,
  onDeleted,
  className,
  morphFrom = 'toolbar',
}: {
  album: AlbumDto;
  cardGroup?: string;
  selectionItem?: React.ReactNode;
  onDeleted?: () => void;
  className?: string;
  morphFrom?: MorphOrigin;
}) {
  const t = useTranslations();
  const notify = useNotify();
  const client = useQueryClient();
  const { role } = useSession().user;
  const canEdit = role !== 'VIEWER';
  const card = cardGroup !== undefined;
  const pinId = `pin:${album.albumId}`;
  const featureId = `feature:${album.albumId}`;
  const coverId = `cover:${album.albumId}`;
  const [dialog, setDialog] = useState<'edit' | 'delete' | 'share' | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeDialog = () => {
    setDialog(null);
    triggerRef.current?.focus();
  };
  const refresh = () => invalidateAlbum(client, album.albumId, 'presentation');
  const pin = useLibraryMutation(
    (pinned: boolean) => updateAlbum(album.albumId, { pinned }),
    refresh,
  );
  const reduced = useReducedMotion();
  const showResult = useEffectEvent((kind: 'pinned' | 'featured', saved: AlbumDto) => {
    const id = kind === 'pinned' ? pinId : featureId;
    const active = saved[kind];
    const label =
      kind === 'pinned'
        ? active
          ? 'albumPinned'
          : 'albumUnpinned'
        : active
          ? 'albumFeatured'
          : 'albumUnfeatured';
    const message = t(label, { title: saved.title });
    if (!card) {
      notify.success(id, message);
      return;
    }
    const key =
      kind === 'pinned' ? `featured:${saved.albumId}` : `showcase:${cardGroup}:${saved.albumId}`;
    const link = active && findOrigin(key);
    if (!link) {
      notify.dismiss(id);
      return;
    }
    const behavior = reduced ? 'instant' : 'smooth';
    const bounds = link.getBoundingClientRect();
    const headerBottom =
      link.closest('main')?.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    if (bounds.bottom > headerBottom && bounds.top < window.innerHeight) {
      link.closest('[data-return-scroll]')?.scrollTo({ left: 0, behavior });
      notify.dismiss(id);
      return;
    }
    notify.success(id, message, 5000, {
      label: t('viewAlbumResult'),
      onClick: () => {
        // Let Sonner restore the previous focus on blur before focusing the shortcut.
        const active = document.activeElement;
        if (active instanceof HTMLElement && active.closest('[data-sonner-toast]')) active.blur();
        link.focus({ preventScroll: true });
        link.scrollIntoView({ block: 'center', inline: 'start', behavior });
      },
    });
    return () => {
      notify.dismiss(id);
    };
  });
  const feature = useLibraryMutation(
    (featured: boolean) => updateAlbum(album.albumId, { featured }),
    refresh,
  );
  // Measure the destination after the refreshed row or showcase commits.
  useEffect(() => (pin.data ? showResult('pinned', pin.data) : undefined), [pin.data]);
  useEffect(
    () => (feature.data ? showResult('featured', feature.data) : undefined),
    [feature.data],
  );
  const cover = useLibraryMutation(() => setAlbumCover(album.albumId, null), refresh);
  const busy = pin.isPending || feature.isPending || cover.isPending;
  const pinLabel = t(album.pinned ? 'unpin' : 'pin');
  const featureLabel = t(album.featured ? 'unfeatureAlbum' : 'featureAlbum');
  const togglePin = () =>
    pin.mutate(!album.pinned, {
      onError: (error) => notify.error(pinId, t('errors.pin'), error),
    });
  const toggleFeature = () =>
    feature.mutate(!album.featured, {
      onError: (error) => notify.error(featureId, t('errors.feature'), error),
    });

  const menu = (
    <div
      className={
        card
          ? cn(
              styles.actions,
              'pointer-events-auto absolute top-2 right-2 motion-safe:transition-opacity',
            )
          : 'relative'
      }
    >
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <IconButton ref={triggerRef} label={t('more')} className={className} aria-busy={busy}>
            <ActionIcon busy={busy} icon={Ellipsis} />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-40"
          onCloseAutoFocus={(event) => {
            if (dialog) event.preventDefault();
          }}
        >
          {selectionItem}
          <DropdownMenuGroup>
            <DropdownMenuItem disabled={pin.isPending} onSelect={togglePin}>
              {album.pinned ? <PinOff /> : <Pin />}
              {pinLabel}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {canEdit && (
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={feature.isPending} onSelect={toggleFeature}>
                <Sparkles fill={album.featured ? 'currentColor' : 'none'} />
                {featureLabel}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog('edit')}>
                <Pencil />
                {t('editAlbum')}
              </DropdownMenuItem>
              {role === 'OWNER' && (
                <DropdownMenuItem onSelect={() => setDialog('share')}>
                  <Share2 />
                  {t('shares.manage')}
                </DropdownMenuItem>
              )}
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
            </DropdownMenuGroup>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === 'share' && role === 'OWNER' && (
        <ShareDialog album={album} morphFrom={morphFrom} onClose={closeDialog} />
      )}
      {dialog === 'edit' && (
        <AlbumTitleDialog
          album={album}
          defaultOpen
          hideTrigger
          morphFrom={morphFrom}
          alignToolbar={morphFrom === 'toolbar'}
          onClose={closeDialog}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          label={t('deleteAlbum')}
          description={t('deleteAlbumHint', { title: album.title })}
          defaultOpen
          hideTrigger
          morphFrom={morphFrom}
          alignToolbar={morphFrom === 'toolbar'}
          refreshAfterClose
          refresh={(client) => invalidateAlbum(client, album.albumId, 'delete')}
          action={() => deleteAlbum(album.albumId)}
          onClose={closeDialog}
          onDone={() => {
            client.removeQueries({ queryKey: ['album', album.albumId] });
            client.removeQueries({ queryKey: ['photos', album.albumId] });
            client.removeQueries({ queryKey: ['photos', 'timeline', album.albumId] });
            onDeleted?.();
          }}
        />
      )}
    </div>
  );
  if (!card) return menu;
  return (
    <>
      {menu}
      <CardToggle
        variant="album"
        icon={Pin}
        active={album.pinned}
        label={pinLabel}
        status={t('pinned')}
        className="bottom-2 left-2"
        disabled={pin.isPending}
        onClick={togglePin}
      />
      <CardToggle
        variant="album"
        icon={Sparkles}
        active={album.featured}
        label={featureLabel}
        status={t('featuredAlbum')}
        className="right-2 bottom-2"
        disabled={feature.isPending}
        onClick={canEdit ? toggleFeature : undefined}
      />
    </>
  );
}
