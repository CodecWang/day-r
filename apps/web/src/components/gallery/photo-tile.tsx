import { Check, Heart, ImageOff, Maximize2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { memo, useLayoutEffect, useRef } from 'react';

import { isPlainKey } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';
import type { PhotoDto } from '@day-r/dto';

import { CardToggle } from '../card-toggle';
import { IconButton } from '../icon-button';
import { PhotoImage } from '../photo-image';
import { Badge } from '../ui/badge';

import styles from './photo-list.module.css';

const TileImage = memo(PhotoImage);
const thumbnailKeys = 'ArrowLeft ArrowRight ArrowUp ArrowDown Home End Space Enter';
const rangeKeys = 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown';
const tileAction =
  'absolute z-21 bg-black/45 text-white hover:bg-black/65 hover:text-white active:bg-black/75 motion-reduce:transition-none dark:hover:bg-black/65 dark:active:bg-black/75';

function PhotoPreviewButton({
  id,
  inset,
  disabled,
  onPreview,
}: {
  id: string;
  inset: string;
  disabled?: boolean;
  onPreview: (trigger: HTMLButtonElement) => void;
}) {
  const t = useTranslations();
  return (
    <IconButton
      label={t('previewPhoto')}
      data-photo-preview=""
      aria-label={t('previewPhotoLabel', { id })}
      size="icon-sm"
      disabled={disabled}
      style={{ bottom: inset, right: inset }}
      className={cn(
        tileAction,
        'group-hover:opacity-100 focus-visible:opacity-100 fine-hover:opacity-0',
      )}
      onClick={(event) => onPreview(event.currentTarget)}
    >
      <Maximize2 />
    </IconButton>
  );
}

export function photoInsets(radius: number) {
  // Keep controls inside the corner arc, capped at the center of narrow tiles.
  const corner = radius * (1 - Math.SQRT1_2);
  return {
    selectionInset: `clamp(0px, ${corner}px - 0.25rem, 50% - 1rem)`,
    previewInset: `clamp(0px, max(0.375rem, ${corner}px), 50% - 1rem)`,
  };
}

function usePhotoLongPress(enabled: boolean, onSelect: () => void) {
  const cancelRef = useRef<(() => void) | null>(null);
  const heldRef = useRef(false);
  useLayoutEffect(() => () => cancelRef.current?.(), [enabled]);

  return {
    onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
      heldRef.current = false;
      if (!enabled || event.pointerType !== 'touch' || !event.isPrimary) return;
      const { clientX, clientY } = event;
      const controller = new AbortController();
      const cancel = () => {
        controller.abort();
        window.clearTimeout(timer);
        cancelRef.current = null;
      };
      cancelRef.current = cancel;
      const options = { signal: controller.signal, capture: true };
      const timer = window.setTimeout(() => {
        cancel();
        heldRef.current = true;
        onSelect();
      }, 450);
      window.addEventListener('pointerdown', cancel, options);
      window.addEventListener('pointerup', cancel, options);
      window.addEventListener('pointercancel', cancel, options);
      window.addEventListener('blur', cancel, options);
      window.addEventListener(
        'pointermove',
        (move) => {
          if (Math.hypot(move.clientX - clientX, move.clientY - clientY) > 10) cancel();
        },
        options,
      );
    },
    onContextMenu(event: React.MouseEvent<HTMLButtonElement>) {
      if (cancelRef.current || heldRef.current) event.preventDefault();
    },
    onClickCapture(event: React.MouseEvent<HTMLButtonElement>) {
      // A touch release can synthesize a click after selection mode has started.
      if (heldRef.current && event.detail > 0) {
        heldRef.current = false;
        event.stopPropagation();
      }
    },
  };
}

export function PhotoTile({
  photo,
  onFavorite,
  favoritePending,
  radius,
  insets,
  cover,
  trash,
  selected,
  selecting,
  onSelect,
  onRange,
  onOpen,
  onNavigate,
  onPreview,
  style,
  hidden,
  disabled,
  offset,
}: {
  photo: PhotoDto;
  onFavorite?: (photo: PhotoDto) => void;
  favoritePending?: boolean;
  radius: number;
  insets: ReturnType<typeof photoInsets>;
  cover: boolean;
  trash?: ReadonlySet<string>;
  selected: boolean;
  selecting: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onRange?: () => void;
  onNavigate: (key: string, extend: boolean) => void;
  onPreview: (trigger: HTMLButtonElement) => void;
  style?: React.CSSProperties;
  hidden: boolean;
  disabled: boolean;
  offset?: number;
}) {
  const t = useTranslations();
  const unavailable = trash?.has(photo.photoId);
  const handleClick = (event: React.MouseEvent, action: () => void) => {
    if (onRange && event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) onRange();
    else action();
  };
  const longPress = usePhotoLongPress(!selecting && !disabled && !hidden, onSelect);
  const { selectionInset, previewInset } = insets;
  const heartStyle = { bottom: selectionInset, left: selectionInset };
  const tileRef = useRef<HTMLDivElement>(null);
  const previousSelectedRef = useRef(selected);
  useLayoutEffect(() => {
    if (previousSelectedRef.current === selected) return;
    previousSelectedRef.current = selected;
    tileRef.current?.setAttribute('data-selection-motion', '');
  }, [selected]);

  return (
    <div
      ref={tileRef}
      data-photo-id={photo.photoId}
      data-selected={selected || undefined}
      data-photo-offset={offset}
      className={cn(
        'group relative shrink-0 scroll-mt-14 scroll-mb-(--shell-clearance) overflow-hidden bg-muted',
        !style && 'aspect-square',
        hidden && 'opacity-0',
      )}
      style={{ ...style, borderRadius: radius }}
    >
      {unavailable ? (
        <div className="flex size-full items-center justify-center text-warning">
          <ImageOff aria-hidden />
          <span id={`missing-${photo.photoId}`} className="sr-only">
            {t('trash.missing')}
          </span>
        </div>
      ) : (
        <TileImage
          id={photo.photoId}
          trash={!!trash}
          hash={photo.blurHash}
          thumbnails={photo.thumbnails}
          fit={cover ? 'cover' : 'contain'}
          selectionRadius={radius}
          className={cn(styles.preview, 'rounded-[inherit] motion-reduce:transition-none')}
        />
      )}
      <button
        {...longPress}
        data-photo-action=""
        aria-label={t('photoLabel', { id: photo.photoId })}
        aria-keyshortcuts={onRange ? `${thumbnailKeys} ${rangeKeys}` : thumbnailKeys}
        aria-describedby={unavailable ? `missing-${photo.photoId}` : undefined}
        aria-pressed={selecting ? selected : undefined}
        disabled={disabled}
        className={cn(
          styles.action,
          'absolute inset-0 h-full w-full rounded-[inherit] focus-visible:z-1 focus-visible:inset-ring-4 focus-visible:inset-ring-black focus-visible:-outline-offset-2 focus-visible:outline-white',
        )}
        onClick={(event) => handleClick(event, selecting ? onSelect : onOpen)}
        onKeyDown={(event) => {
          if (event.defaultPrevented) return;
          if (event.key === 'Enter' && selecting && !unavailable && isPlainKey(event.nativeEvent)) {
            event.preventDefault();
            if (!event.repeat) onPreview(event.currentTarget);
          } else if (event.key === ' ') {
            event.preventDefault();
            if (!event.repeat && isPlainKey(event.nativeEvent)) onSelect();
          } else if (
            isPlainKey(event.nativeEvent, !!onRange && event.key.startsWith('Arrow')) &&
            ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
          ) {
            event.preventDefault();
            onNavigate(event.key, event.shiftKey);
          }
        }}
      />
      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-16 bg-linear-to-b from-black/25 to-transparent opacity-0 group-hover:opacity-100 motion-safe:transition-opacity',
          selected && 'opacity-100',
        )}
      />
      <button
        aria-label={t('selectPhotoLabel', { id: photo.photoId })}
        aria-pressed={selected}
        disabled={disabled}
        style={{ top: selectionInset, left: selectionInset }}
        className={cn(
          'absolute z-10 flex size-8 max-h-1/2 min-h-4 max-w-1/2 min-w-4 items-center justify-center rounded-full transition-opacity motion-reduce:transition-none',
          !selecting &&
            !selected &&
            'group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:hidden sm:fine-hover:opacity-0',
        )}
        onClick={(event) => handleClick(event, onSelect)}
      >
        <span
          data-slot="photo-selection-indicator"
          className={cn(
            'flex size-4 items-center justify-center rounded-full border border-white/80 bg-black/20 text-white',
            selected && 'border-primary bg-primary text-primary-foreground',
          )}
        >
          {selected && <Check className="size-4" />}
        </span>
      </button>
      {onFavorite && (
        <CardToggle
          variant="photo"
          icon={Heart}
          active={!!photo.favorite}
          status={t('photoAttributes.favorited')}
          style={heartStyle}
          label={t(photo.favorite ? 'favorites.removePhoto' : 'favorites.addPhoto', {
            id: photo.photoId,
          })}
          disabled={disabled || favoritePending}
          className="z-10"
          onClick={selecting ? undefined : () => onFavorite(photo)}
        />
      )}
      {photo.animation && (
        <Badge
          variant="secondary"
          className="pointer-events-none absolute"
          style={
            onFavorite
              ? { top: previewInset, right: previewInset }
              : { bottom: previewInset, left: previewInset }
          }
        >
          {t('animatedPhoto')}
        </Badge>
      )}
      {selecting && !unavailable && (
        <PhotoPreviewButton
          id={photo.photoId}
          inset={previewInset}
          disabled={disabled}
          onPreview={onPreview}
        />
      )}
    </div>
  );
}
