import { Check, Minus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Checkbox } from 'radix-ui';
import PhotoAlbum from 'react-photo-album';

import { thumbnailUrl } from '@/lib/api/photos';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { PhotoDto, PhotoGroupDto } from '@day-r/dto';

import type { PaginationQuery } from '../infinite-scroll';
import { Button } from '../ui/button';
import { PhotoTile, photoInsets } from './photo-tile';
import type { usePhotoSelection } from './use-photo-selection';
import { useThumbnailResize, useGroupAlignment } from './use-section-layout';

import 'react-photo-album/styles.css';

export type PhotoGridProps = {
  onFavorite?: (photo: PhotoDto) => void;
  favoritePending?: boolean;
  groups: PhotoGroupDto[];
  selection: ReturnType<typeof usePhotoSelection>;
  selecting: boolean;
  onOpen?: (photo: PhotoDto) => void;
  hiddenPhoto?: string | null;
  disabled?: boolean;
  offsets?: ReadonlyMap<string, number>;
  photoSize?: number;
  pagination?: PaginationQuery;
  trash?: ReadonlySet<string>;
};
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

export function PhotoSections({
  groups,
  onFavorite,
  favoritePending,
  sectionsRef,
  pagination,
  trash,
  selection: { selectedIds, onSelect, onRange, onSelectGroup },
  selecting,
  onOpen,
  onPreview,
  hiddenPhoto,
  disabled = false,
  offsets,
  photoSize: sizeOverride,
}: PhotoGridProps & {
  sectionsRef: React.RefObject<HTMLDivElement | null>;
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
  const canResize =
    !selecting &&
    !disabled &&
    sizeOverride === undefined &&
    groups.some((group) => group.photos.length > 0);
  const sizeKeys = useThumbnailResize(sectionsRef, photoSize, canResize);
  const shortcuts = useAppStore((state) => state.keyboardShortcuts);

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
    if (extend && tile.dataset.photoId) onRange(groups, tile.dataset.photoId, photo.photoId);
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
      onSelect: () => onSelect(photo),
      onRange: shortcuts ? () => onRange(groups, photo.photoId) : undefined,
      onOpen: () => onOpen?.(photo),
      onNavigate: (key: string, extend: boolean) => moveFocus(photo, key, extend),
      onPreview: (trigger: HTMLButtonElement) => onPreview(photo.photoId, trigger),
    };
  };

  const grouped = useGroupAlignment(sectionsRef, groups, photoSpacing);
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
          <h2 aria-label={title} className="flex h-12 items-center gap-3 text-sm font-medium">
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
      aria-keyshortcuts={sizeKeys}
      className={grouped ? 'flex flex-wrap items-start' : 'contents'}
      style={{ columnGap: Math.max(16, photoSpacing) }}
    >
      {sections}
    </div>
  );
}
