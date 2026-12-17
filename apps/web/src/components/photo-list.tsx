import { Check, Minus } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { Checkbox } from 'radix-ui';
import PhotoAlbum from 'react-photo-album';

import 'react-photo-album/styles.css';

import { thumbnailUrl } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { PhotoDto, PhotoGroupDto } from '@day-r/dto';

import { PhotoImage } from './photo-image';
import { Button } from './ui/button';

function PhotoTile({
  photo,
  selected,
  selecting,
  onSelect,
  onOpen,
  style,
  hidden,
  disabled,
  offset,
}: {
  photo: PhotoDto;
  selected: boolean;
  selecting: boolean;
  onSelect: () => void;
  onOpen: () => void;
  style?: React.CSSProperties;
  hidden: boolean;
  disabled: boolean;
  offset?: number;
}) {
  const t = useTranslations();
  const arrangement = useAppStore((state) => state.arrangement);
  const radius = useAppStore((state) => state.photoRadius);
  // Keep the button inside the corner arc, capped at the center of narrow tiles.
  const cornerInset = radius * (1 - Math.SQRT1_2);
  const selectionInset = `clamp(0px, max(0.5rem, ${cornerInset}px + 0.25rem), 50% - 0.5rem)`;

  return (
    <div
      data-photo-id={photo.photoId}
      data-photo-offset={offset}
      className={cn(
        'group relative shrink-0 scroll-mt-14 overflow-hidden bg-muted',
        !style && 'aspect-square',
        hidden && 'opacity-0',
      )}
      style={{ ...style, borderRadius: radius }}
    >
      <PhotoImage
        id={photo.photoId}
        hash={photo.blurHash}
        thumbnails={photo.thumbnails}
        fit={arrangement === 'square' ? 'cover' : 'contain'}
        className={cn(
          'rounded-[inherit] transition-transform duration-200 motion-reduce:transition-none',
          selected && 'scale-[0.86]',
        )}
      />
      <button
        aria-label={t('photoLabel', { id: photo.photoId })}
        aria-pressed={selecting ? selected : undefined}
        disabled={disabled}
        className="absolute inset-0 h-full w-full"
        onClick={selecting ? onSelect : onOpen}
        onKeyDown={(event) => {
          if (event.key === ' ') {
            event.preventDefault();
            onSelect();
          }
        }}
      />
      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-16 bg-linear-to-b from-black/25 to-transparent opacity-0 transition-opacity group-hover:opacity-100',
          selected && 'opacity-100',
        )}
      />
      <button
        aria-label={t('selectPhotoLabel', { id: photo.photoId })}
        aria-pressed={selected}
        disabled={disabled}
        style={{ top: selectionInset, left: selectionInset }}
        className={cn(
          'absolute z-10 flex size-4 items-center justify-center rounded-full border border-white/80 bg-black/20 text-white transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100',
          (selecting || selected) && 'sm:opacity-100',
          selected && 'border-primary bg-primary text-primary-foreground',
        )}
        onClick={onSelect}
      >
        <Check className={cn('size-4', !selected && 'opacity-0')} />
      </button>
    </div>
  );
}

export function PhotoList({
  groups,
  selected,
  selecting,
  onSelect,
  onOpen,
  onSelectGroup,
  hiddenPhoto = null,
  disabled = false,
  offsets,
}: {
  groups: PhotoGroupDto[];
  selected: string[];
  selecting: boolean;
  onSelect: (photo: PhotoDto) => void;
  onOpen?: (photo: PhotoDto) => void;
  onSelectGroup?: (photos: PhotoDto[], allSelected: boolean) => void;
  hiddenPhoto?: string | null;
  disabled?: boolean;
  offsets?: ReadonlyMap<string, number>;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const { arrangement, photoSize, photoSpacing } = useAppStore();
  const selectedIds = new Set(selected);
  const tileProps = (photo: PhotoDto) => {
    return {
      photo,
      offset: offsets?.get(photo.photoId),
      selected: selectedIds.has(photo.photoId),
      selecting,
      hidden: hiddenPhoto === photo.photoId,
      disabled,
      onSelect: () => onSelect(photo),
      onOpen: () => onOpen?.(photo),
    };
  };

  const grouped = groups.length > 1;
  const sections = groups.map((group) => {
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
      : group.title;
    const selectedCount = group.photos.reduce(
      (count, photo) => count + Number(selectedIds.has(photo.photoId)),
      0,
    );
    const allSelected = selectedCount > 0 && selectedCount === group.photos.length;
    const label = (
      <>
        <span>{title}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{group.photos.length}</span>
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
        )}
        style={{ width: rowWidth }}
      >
        {group.title && (
          <h2 aria-label={title} className="flex h-12 items-center gap-3 px-4 text-sm font-medium">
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
                  className="group/header -ml-2 h-10 gap-3 rounded-full pr-3 pl-2 transition-colors duration-200 ease-out motion-reduce:transition-none"
                >
                  <span
                    data-slot="group-indicator"
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-full border border-primary shadow-xs',
                      'motion-safe:transition-[margin-right,opacity,scale] motion-safe:duration-200 motion-safe:ease-out',
                      selectedCount > 0 && 'bg-primary text-primary-foreground',
                      !selecting &&
                        !selectedCount &&
                        'sm:-mr-7 sm:scale-90 sm:opacity-0 sm:group-hover/header:mr-0 sm:group-hover/header:scale-100 sm:group-hover/header:opacity-100 sm:group-focus-visible/header:mr-0 sm:group-focus-visible/header:scale-100 sm:group-focus-visible/header:opacity-100',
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
      className={grouped ? 'flex flex-wrap items-start' : 'contents'}
      style={{ columnGap: Math.max(16, photoSpacing) }}
    >
      {sections}
    </div>
  );
}
