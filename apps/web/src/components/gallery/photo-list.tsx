import { Check, Heart, ImageOff, Maximize2, Minus } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useFormatter, useTranslations } from 'next-intl';
import { Checkbox } from 'radix-ui';
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import PhotoAlbum from 'react-photo-album';

import 'react-photo-album/styles.css';

import { useShortcut } from '@/hooks/use-shortcut';
import { thumbnailUrl } from '@/lib/api';
import { firstVisiblePhoto, PHOTO_SCROLL_INSET } from '@/lib/photo-timeline';
import { isPlainKey } from '@/lib/shortcuts';
import { photoSizeRange, useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { PhotoDto, PhotoGroupDto } from '@day-r/dto';

import { IconButton } from '../icon-button';
import type { PaginationQuery } from '../infinite-scroll';
import { PhotoImage } from '../photo-image';
import { PhotoViewer } from '../photo-viewer/photo-viewer';
import {
  galleryImageOrigin,
  readImageOrigin,
  type ImageOrigin,
} from '../photo-viewer/photo-viewer-image';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { useNotify } from '../ui/sonner';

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

function photoInsets(radius: number) {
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

function PhotoTile({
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
      {onFavorite && photo.favorite && (
        <span
          style={heartStyle}
          className={cn(
            'pointer-events-none absolute flex size-8 max-h-1/2 max-w-1/2 items-center justify-center text-white',
            !selecting && 'fine-hover:hidden',
          )}
        >
          <Heart
            aria-label={t('photoAttributes.favorited')}
            className="size-4 fill-current drop-shadow-md"
          />
        </span>
      )}
      {onFavorite && !selecting && (
        <Button
          variant="ghost"
          size="icon-sm"
          style={heartStyle}
          aria-label={t(photo.favorite ? 'favorites.removePhoto' : 'favorites.addPhoto', {
            id: photo.photoId,
          })}
          aria-pressed={!!photo.favorite}
          disabled={disabled || favoritePending}
          className={cn(
            'absolute z-10 hidden max-h-1/2 max-w-1/2 rounded-full text-white hover:bg-black/45 hover:text-white focus-visible:bg-black/45 motion-reduce:transition-none fine-hover:inline-flex',
            !photo.favorite &&
              'opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 focus-visible:opacity-100 disabled:opacity-0',
          )}
          onClick={() => onFavorite(photo)}
        >
          <Heart fill={photo.favorite ? 'currentColor' : 'none'} className="drop-shadow-md" />
        </Button>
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

export type GalleryViewerProps = Pick<
  React.ComponentProps<typeof PhotoViewer>,
  'albumId' | 'coverId'
> &
  Required<Pick<React.ComponentProps<typeof PhotoViewer>, 'picking'>>;

type PhotoListProps = {
  selectedTotal?: number;
  galleryViewer?: GalleryViewerProps;
  onFavorite?: (photo: PhotoDto) => void;
  favoritePending?: boolean;
  groups: PhotoGroupDto[];
  selected: string[];
  selecting: boolean;
  onSelect: (photo: PhotoDto) => void;
  onRange: (ids: Set<string>) => void;
  selectionLimit?: number;
  onOpen?: (photo: PhotoDto) => void;
  onSelectGroup?: (photos: PhotoDto[], allSelected: boolean) => void;
  hiddenPhoto?: string | null;
  disabled?: boolean;
  offsets?: ReadonlyMap<string, number>;
  photoSize?: number;
  pagination?: PaginationQuery;
  trash?: ReadonlySet<string>;
  total: number | undefined;
};

export function PhotoList({
  selected,
  selectedTotal,
  pagination,
  total,
  galleryViewer,
  ...list
}: PhotoListProps) {
  const sectionsRef = useRef<HTMLDivElement>(null);
  const getSource = useCallback(
    (id: string, scroll = false) => galleryImageOrigin(sectionsRef.current, id, scroll),
    [],
  );
  const [preview, setPreview] = useState<{
    id: string;
    origin: ImageOrigin;
    trigger: HTMLButtonElement;
  } | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const hiddenPhoto = previewPhoto ?? list.hiddenPhoto;
  const pageCount = pagination?.data?.pages.length ?? 0;
  const returnRef = useRef<{ id: string; pageCount: number; scrollY?: number } | null>(null);
  useLayoutEffect(() => {
    if (hiddenPhoto) {
      returnRef.current = pageCount ? { id: hiddenPhoto, pageCount } : null;
      return;
    }
    const anchor = returnRef.current;
    if (!anchor) return;
    const scrollY =
      sectionsRef.current?.closest('[data-photo-scroll]')?.scrollTop ?? window.scrollY;
    if (anchor.scrollY === undefined) {
      anchor.scrollY = scrollY;
      return;
    }
    // The first append after resuming infinite scroll may rebalance columns.
    returnRef.current = null;
    if (pageCount > anchor.pageCount && scrollY === anchor.scrollY) getSource(anchor.id, true);
  }, [hiddenPhoto, pageCount, getSource]);
  const previewOpen = preview !== null;
  useLayoutEffect(() => {
    if (!previewOpen) return;
    const close = () => setPreview(null);
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [previewOpen]);
  const selectedIds = galleryViewer?.picking.selectedIds ?? new Set(selected);
  const photos = preview
    ? list.groups
        .flatMap((group) => group.photos)
        .filter((photo) => !list.trash?.has(photo.photoId))
    : [];
  return (
    <>
      <PhotoSections
        {...list}
        sectionsRef={sectionsRef}
        pagination={pagination}
        selectedIds={selectedIds}
        hiddenPhoto={hiddenPhoto}
        onPreview={(id, trigger) => {
          const tile = trigger.closest<HTMLElement>('[data-photo-id]')!;
          // Keep one same-URL history entry for the entire selection preview.
          window.history.pushState({ ...window.history.state, selectionPreview: true }, '');
          setPreview({ id, origin: readImageOrigin(tile, id, false), trigger });
        }}
      />
      <AnimatePresence>
        {preview && (galleryViewer || photos.some((photo) => photo.photoId === preview.id)) && (
          <PhotoViewer
            key="selection-preview"
            id={preview.id}
            ids={photos.map((photo) => photo.photoId)}
            photos={photos}
            {...galleryViewer}
            previewTrigger={preview.trigger}
            selection={
              galleryViewer
                ? undefined
                : { selectedIds, selectedTotal, onSelect: list.onSelect, trash: !!list.trash }
            }
            origin={preview.origin}
            getSource={getSource}
            onDisplayChange={setPreviewPhoto}
            onNavigate={(id) => setPreview({ ...preview, id })}
            onClose={() => {
              if (window.history.state?.selectionPreview) window.history.back();
              else setPreview(null);
            }}
            offsets={list.offsets}
            total={list.trash ? photos.length : total}
            pagination={pagination}
          />
        )}
      </AnimatePresence>
    </>
  );
}

function spatialNeighbor(container: HTMLElement, current: HTMLElement, key: string) {
  const origin = current.getBoundingClientRect();
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const forward = key === 'ArrowRight' || key === 'ArrowDown';
  const start = horizontal ? 'left' : 'top';
  const end = horizontal ? 'right' : 'bottom';
  const crossStart = horizontal ? 'top' : 'left';
  const crossEnd = horizontal ? 'bottom' : 'right';
  const center = (origin[crossStart] + origin[crossEnd]) / 2;
  let nearest: HTMLElement | undefined;
  let bestGap = Infinity;
  let bestOffset = Infinity;
  for (const tile of container.querySelectorAll<HTMLElement>('[data-photo-id]')) {
    const rect = tile.getBoundingClientRect();
    const gap = forward ? rect[start] - origin[end] : origin[start] - rect[end];
    // Require overlap across the movement axis so edge keys never wrap diagonally.
    if (
      gap < -1 ||
      !rect.width ||
      rect[crossEnd] <= origin[crossStart] ||
      rect[crossStart] >= origin[crossEnd]
    )
      continue;
    const offset = Math.abs((rect[crossStart] + rect[crossEnd]) / 2 - center);
    if (gap < bestGap || (gap === bestGap && offset < bestOffset)) {
      nearest = tile;
      bestGap = gap;
      bestOffset = offset;
    }
  }
  return nearest;
}

function PhotoSections({
  groups,
  onFavorite,
  favoritePending,
  sectionsRef,
  pagination,
  trash,
  selectedIds,
  selecting,
  onSelect,
  onRange,
  selectionLimit = 1000,
  onOpen,
  onPreview,
  onSelectGroup,
  hiddenPhoto,
  disabled = false,
  offsets,
  photoSize: sizeOverride,
}: Omit<PhotoListProps, 'selected' | 'total'> & {
  sectionsRef: React.RefObject<HTMLDivElement | null>;
  selectedIds: ReadonlySet<string>;
  onPreview: (id: string, trigger: HTMLButtonElement) => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const preferredLayout = useAppStore((state) => state.arrangement);
  const preferredSize = useAppStore((state) => state.photoSize);
  const photoSpacing = useAppStore((state) => state.photoSpacing);
  const photoRadius = useAppStore((state) => state.photoRadius);
  const insets = photoInsets(photoRadius);
  const arrangement = trash ? 'square' : preferredLayout;
  const photoSize = sizeOverride ?? preferredSize;
  const setPreferences = useAppStore((state) => state.setPreferences);
  const sizeAnchorRef = useRef<{ id: string; top: number; focused: boolean } | null>(null);
  const canResize =
    !selecting &&
    !disabled &&
    sizeOverride === undefined &&
    groups.some((group) => group.photos.length > 0);
  const sizeShortcut = useShortcut(
    'gallery',
    '[ ]',
    (key) => {
      const { min, max, step } = photoSizeRange;
      const next = Math.min(max, Math.max(min, photoSize + (key === ']' ? step : -step)));
      if (next === photoSize) return true;
      const container = sectionsRef.current;
      if (!container) return false;
      const focused = container.querySelector<HTMLElement>('[data-photo-id]:focus-within');
      const rect = focused?.getBoundingClientRect();
      const anchor =
        rect && rect.bottom > PHOTO_SCROLL_INSET && rect.top < window.innerHeight
          ? focused
          : firstVisiblePhoto(container);
      if (anchor?.dataset.photoId) {
        sizeAnchorRef.current = {
          id: anchor.dataset.photoId,
          top: anchor.getBoundingClientRect().top,
          focused: anchor === focused,
        };
      }
      setPreferences({ photoSize: next });
      return true;
    },
    () => canResize,
  );

  useLayoutEffect(() => {
    const anchor = sizeAnchorRef.current;
    if (!anchor) return;
    sizeAnchorRef.current = null;
    const restore = () => {
      const tile = sectionsRef.current?.querySelector<HTMLElement>(
        `[data-photo-id="${CSS.escape(anchor.id)}"]`,
      );
      if (!tile) return;
      if (anchor.focused && document.activeElement === document.body) {
        tile
          .querySelector<HTMLButtonElement>('[data-photo-action]')
          ?.focus({ preventScroll: true });
      }
      // WebKit truncates fractional scroll deltas, which can drift on repeated resizes.
      const delta = Math.round(tile.getBoundingClientRect().top - anchor.top);
      if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
    };
    restore();
    const frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [photoSize, sectionsRef]);
  const shortcuts = useAppStore((state) => state.keyboardShortcuts);
  const notify = useNotify();
  const rangeRef = useRef<{ anchor: string; base: Set<string>; result: Set<string> } | null>(null);

  function selectRange(target: string, origin = target) {
    const ids = groups.flatMap((group) => group.photos.map((photo) => photo.photoId));
    const last = rangeRef.current;
    const continuing =
      last &&
      ids.includes(last.anchor) &&
      last.result.size === selectedIds.size &&
      [...selectedIds].every((id) => last.result.has(id));
    const anchor = continuing ? last.anchor : origin;
    const base = continuing ? last.base : new Set(selectedIds);
    const start = ids.indexOf(anchor);
    const end = ids.indexOf(target);
    const result = new Set(base);
    for (let i = Math.min(start, end); i <= Math.max(start, end); i++) result.add(ids[i]);
    if (result.size > selectionLimit) {
      notify.warning('selection-limit', t('selectionLimit', { count: selectionLimit }));
      return;
    }
    rangeRef.current = { anchor, base, result };
    onRange(result);
  }

  function moveFocus(photo: PhotoDto, key: string, extend: boolean) {
    const container = sectionsRef.current;
    if (!container) return;
    const findTile = (id: string) =>
      container.querySelector<HTMLElement>(`[data-photo-id="${CSS.escape(id)}"]`);
    const current = findTile(photo.photoId);
    if (!current) return;
    let tile;
    if (key === 'Home' || key === 'End') {
      const photos = groups.flatMap((group) => group.photos);
      const target = key === 'Home' ? photos[0] : photos.at(-1);
      tile = target && findTile(target.photoId);
    } else {
      tile = spatialNeighbor(container, current, key);
    }
    if (!tile || tile === current) return;
    if (extend && tile.dataset.photoId) selectRange(tile.dataset.photoId, photo.photoId);
    tile.querySelector<HTMLButtonElement>('[data-photo-action]')?.focus({ preventScroll: true });
    tile.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const tileProps = (photo: PhotoDto) => {
    return {
      photo,
      onFavorite,
      favoritePending,
      radius: photoRadius,
      insets,
      cover: arrangement === 'square',
      trash,
      offset: offsets?.get(photo.photoId),
      selected: selectedIds.has(photo.photoId),
      selecting,
      hidden: hiddenPhoto === photo.photoId,
      disabled,
      onSelect: () => {
        const result = new Set(selectedIds);
        if (result.has(photo.photoId)) result.delete(photo.photoId);
        else result.add(photo.photoId);
        rangeRef.current = result.size ? { anchor: photo.photoId, base: result, result } : null;
        onSelect(photo);
      },
      onRange: shortcuts ? () => selectRange(photo.photoId) : undefined,
      onOpen: () => onOpen?.(photo),
      onNavigate: (key: string, extend: boolean) => moveFocus(photo, key, extend),
      onPreview: (trigger: HTMLButtonElement) => onPreview(photo.photoId, trigger),
    };
  };

  const grouped =
    groups.length > 1 && !groups.some(({ title }) => title === 'metadata' || title === 'visual');
  const groupKeys = groups.map((group) => group.title).join('|');
  useLayoutEffect(() => {
    const container = sectionsRef.current;
    if (!container) return;
    if (!grouped) {
      container
        .querySelector<HTMLElement>(':scope > section > h2')
        ?.style.removeProperty('--date-inset');
      return;
    }
    const headings = container.querySelectorAll<HTMLElement>(':scope > section > h2');
    const nearby = new Set<HTMLElement>();
    const align = () => {
      if (!nearby.size) return;
      const left = headings[0].offsetLeft;
      const positions = Array.from(nearby, (heading) => ({
        heading,
        inset: heading.offsetLeft === left ? '1rem' : '0px',
      }));
      for (const { heading, inset } of positions) {
        if (heading.style.getPropertyValue('--date-inset') !== inset) {
          heading.style.setProperty('--date-inset', inset);
        }
      }
    };
    // IntersectionObserver runs after paint. Position the initial rows before the first frame.
    const margin = 400;
    const bottom = window.innerHeight + margin;
    let start = 0;
    let end = headings.length;
    // Wrapped rows stay in document order, even when restoring a deep scroll position.
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      if (headings[mid].getBoundingClientRect().bottom < -margin) start = mid + 1;
      else end = mid;
    }
    for (let i = start; i < headings.length; i++) {
      if (headings[i].getBoundingClientRect().top > bottom) break;
      nearby.add(headings[i]);
    }
    align();
    const resize = new ResizeObserver(align);
    // Observe headings, not whole date sections that can span many screens.
    const visibility = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (!(target instanceof HTMLElement)) continue;
          if (isIntersecting) {
            nearby.add(target);
            target.style.setProperty('--date-duration', '200ms');
            resize.observe(target);
          } else if (nearby.delete(target)) {
            resize.unobserve(target);
          }
        }
      },
      { rootMargin: `${margin}px 0px` },
    );
    resize.observe(container);
    headings.forEach((heading) => visibility.observe(heading));
    return () => {
      visibility.disconnect();
      resize.disconnect();
    };
  }, [grouped, groupKeys, photoSpacing, sectionsRef]);
  const sections = groups.map((group, index) => {
    const partial =
      (index === 0 && pagination?.hasPreviousPage) ||
      (index === groups.length - 1 && pagination?.hasNextPage);
    // Size a group to one natural row. Flex wraps the entire group, not individual dates.
    const rowWidth = grouped
      ? Math.ceil(
          (arrangement === 'rows'
            ? group.photos.reduce((width, photo) => width + photo.ratio * photoSize, 0)
            : group.photos.length * photoSize) +
            (group.photos.length - 1) * photoSpacing,
        )
      : undefined;
    const single = grouped && group.photos.length === 1;
    const [year, month = '01', day = '01'] = group.title.split('-');
    const title = /^\d{4}(?:-\d{2}){0,2}$/.test(group.title)
      ? format.dateTime(new Date(`${year}-${month}-${day}T00:00:00Z`), {
          year: 'numeric',
          ...(group.title.length >= 7 && { month: 'short' }),
          ...(group.title.length === 10 && { day: 'numeric' }),
          timeZone: 'UTC',
        })
      : group.title === 'metadata' || group.title === 'visual'
        ? t(`photoSearch.${group.title}`)
        : group.title;
    const selectedCount = group.photos.reduce(
      (count, photo) => count + Number(selectedIds.has(photo.photoId)),
      0,
    );
    const allSelected = selectedCount > 0 && selectedCount === group.photos.length;
    const label = (
      <>
        <span>{title}</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {partial
            ? t('loadedPhotoCount', { count: group.photos.length })
            : format.number(group.photos.length)}
        </span>
      </>
    );
    return (
      <section
        key={group.title}
        data-photo-group={group.title}
        className={cn(
          'scroll-mt-14',
          grouped && 'max-w-full min-w-[min(100%,11rem)] flex-none',
          grouped && group.title.length === 10 && 'min-w-[min(100%,14rem)]',
          grouped && partial && 'min-w-[min(100%,16rem)]',
        )}
        style={{ width: rowWidth }}
      >
        {group.title && (
          <h2
            aria-label={title}
            className={cn(
              'flex h-12 items-center gap-3 text-sm font-medium',
              !onSelectGroup && 'px-4',
            )}
          >
            {onSelectGroup ? (
              <Checkbox.Root
                asChild
                aria-label={t('selectGroup', { title })}
                checked={selectedCount > 0 && !allSelected ? 'indeterminate' : allSelected}
                disabled={disabled}
                onCheckedChange={() => onSelectGroup(group.photos, allSelected)}
              >
                <Button
                  variant="ghost"
                  style={
                    {
                      '--indicator-inset': `calc(0.5rem + ${insets.selectionInset})`,
                    } as React.CSSProperties
                  }
                  className="group/header h-10 gap-3 rounded-full pr-3 pl-(--indicator-inset) transition-colors duration-200 ease-out motion-reduce:transition-none"
                >
                  <span
                    data-slot="group-indicator"
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-full border border-primary shadow-xs',
                      'motion-safe:transition-[margin-right,opacity,scale] motion-safe:ease-out',
                      grouped
                        ? 'motion-safe:duration-(--date-duration,0ms)'
                        : 'motion-safe:duration-200',
                      selectedCount > 0 && 'bg-primary text-primary-foreground',
                      !selecting &&
                        !selectedCount &&
                        'group-hover/header:mr-0 group-hover/header:scale-100 group-hover/header:opacity-100 group-focus-visible/header:mr-0 group-focus-visible/header:scale-100 group-focus-visible/header:opacity-100 sm:fine-hover:mr-[calc(var(--date-inset,1rem)-var(--indicator-inset)-1.75rem)] sm:fine-hover:scale-90 sm:fine-hover:opacity-0',
                    )}
                  >
                    <Checkbox.Indicator>{allSelected ? <Check /> : <Minus />}</Checkbox.Indicator>
                  </span>
                  {label}
                </Button>
              </Checkbox.Root>
            ) : (
              label
            )}
          </h2>
        )}
        {arrangement !== 'grid' && arrangement !== 'square' ? (
          <PhotoAlbum
            layout={arrangement}
            photos={group.photos.map((photo) => ({
              ...photo,
              src: photo.thumbnails[0] ? thumbnailUrl(photo.photoId, photo.thumbnails[0]) : '',
              width: photo.ratio * 1000,
              height: 1000,
              key: photo.photoId,
            }))}
            spacing={photoSpacing}
            {...(arrangement === 'rows'
              ? {
                  targetRowHeight: photoSize,
                  rowConstraints: { singleRowMaxHeight: photoSize },
                  componentsProps: {
                    track: { style: { gap: photoSpacing, justifyContent: 'flex-start' } },
                  },
                }
              : {
                  columns: (width: number) =>
                    single
                      ? 1
                      : Math.max(
                          2,
                          Math.round((width + photoSpacing) / (photoSize + photoSpacing)),
                        ),
                  componentsProps: single
                    ? { container: { style: { maxWidth: photoSize } } }
                    : undefined,
                })}
            render={{
              photo: (_, { photo, width, height }) => (
                <PhotoTile key={photo.photoId} {...tileProps(photo)} style={{ width, height }} />
              ),
            }}
          />
        ) : (
          <div
            className="grid"
            style={{
              gap: photoSpacing,
              gridTemplateColumns: single
                ? `min(100%, ${photoSize}px)`
                : `repeat(auto-fill, minmax(min(${photoSize}px, calc((100% - ${photoSpacing}px) / 2)), 1fr))`,
            }}
          >
            {group.photos.map((photo) => (
              <PhotoTile key={photo.photoId} {...tileProps(photo)} />
            ))}
          </div>
        )}
      </section>
    );
  });
  return (
    <div
      ref={sectionsRef}
      aria-keyshortcuts={canResize ? sizeShortcut['aria-keyshortcuts'] : undefined}
      className={grouped ? 'flex flex-wrap items-start' : 'contents'}
      style={{ columnGap: Math.max(16, photoSpacing) }}
    >
      {sections}
    </div>
  );
}
