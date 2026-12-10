'use client';

import { useCallback, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Check,
  Ellipsis,
  ImageIcon,
  ImageMinus,
  SquareDashed,
  SquareDashedMousePointer,
  Trash2,
  X,
} from 'lucide-react';
import { Checkbox } from 'radix-ui';
import PhotoAlbum from 'react-photo-album';
import type { PhotoDto } from '@day-r/dto';
import { useFormatter, useTranslations } from 'next-intl';
import { api, mergePhotoPages, thumbnailUrl } from '@/lib/api';
import { usePhotos, useLibraryMutation } from '@/hooks/use-library';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { PhotoImage } from './photo-image';
import { PhotoViewer } from './photo-viewer';
import { readImageOrigin, type ImageOrigin } from './photo-viewer-image';
import { ActionToolbar } from './ui/action-toolbar';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { EmptyState, ErrorNotice, Loading } from './feedback';
import { AddToAlbumDialog, ConfirmDialog } from './album-dialogs';
import { UploadButton } from './tasks';
import { IconButton } from './icon-button';
import { PageHeader } from './page-header';
import { PhotoFilterDialog, PhotoLayoutDialog, TimelineToggle } from './photo-controls';

function PhotoTile({
  photo,
  selected,
  selecting,
  onSelect,
  onOpen,
  style,
  hidden,
}: {
  photo: PhotoDto;
  selected: boolean;
  selecting: boolean;
  onSelect: () => void;
  onOpen: () => void;
  style?: React.CSSProperties;
  hidden: boolean;
}) {
  const t = useTranslations();
  const arrangement = useAppStore((state) => state.arrangement);
  const radius = useAppStore((state) => state.photoRadius);

  return (
    <div
      data-photo-id={photo.photoId}
      className={cn(
        'group relative shrink-0 overflow-hidden bg-muted',
        !style && 'aspect-square',
        hidden && 'opacity-0',
      )}
      style={{ ...style, borderRadius: radius }}
    >
      <PhotoImage
        id={photo.photoId}
        hash={photo.blurHash}
        fit={arrangement === 'square' ? 'cover' : 'contain'}
        className={cn(
          'transition-transform duration-200 motion-reduce:transition-none',
          selected && 'scale-[0.86]',
        )}
      />
      <button
        aria-label={t('photoLabel', { id: photo.photoId })}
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
          'pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/25 to-transparent opacity-0 transition-opacity group-hover:opacity-100',
          selected && 'opacity-100',
        )}
      />
      <button
        aria-label={t('selectPhotoLabel', { id: photo.photoId })}
        aria-pressed={selected}
        className={cn(
          'absolute right-2 top-2 z-10 flex size-4 items-center justify-center rounded-full border border-white/80 bg-black/20 text-white transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100',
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

export function PhotoGallery({
  albumId,
  title,
  actions,
}: {
  albumId?: string;
  title?: string;
  actions?: React.ReactNode;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const query = usePhotos(albumId);
  const groups = mergePhotoPages(query.data?.pages ?? []);
  const photos = groups.flatMap((group) => group.photos);
  const state = useAppStore();
  const scope = albumId ?? 'library';
  const selected = state.selectionScope === scope ? state.selected : [];
  const gallery = useRef<HTMLDivElement>(null);
  const selectionMenuTrigger = useRef<HTMLButtonElement>(null);
  const [selectionDialog, setSelectionDialog] = useState<'remove' | 'delete' | null>(null);
  const [openingSource, setOpeningSource] = useState<ImageOrigin | null>(null);
  const [hiddenPhoto, setHiddenPhoto] = useState<string | null>(null);
  const getSource = useCallback((id: string, scroll = false) => {
    const tile = gallery.current?.querySelector<HTMLElement>(`[data-photo-id="${CSS.escape(id)}"]`);
    return tile ? readImageOrigin(tile, id, scroll) : null;
  }, []);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const viewerId = params.get('photo');
  const setViewer = (id: string | null, replace = false) => {
    const next = new URLSearchParams(params);
    if (id) next.set('photo', id);
    else next.delete('photo');
    const href = `${pathname}${next.size ? `?${next}` : ''}`;
    if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  };
  const cover = useLibraryMutation(
    (value: { albumId: string; photoId: string }) => api.cover(value.albumId, value.photoId),
    () => state.clearSelection(),
  );
  const clear = () => {
    state.clearSelection();
  };
  const selectAll = () => state.selectPhotos(photos.map((photo) => photo.photoId), scope);
  const selecting = selected.length > 0;
  const tileProps = (photo: PhotoDto) => ({
    photo,
    selected: selected.includes(photo.photoId),
    selecting,
    hidden: hiddenPhoto === photo.photoId,
    onSelect: () => state.togglePhoto(photo.photoId, scope),
    onOpen: () => {
      setOpeningSource(getSource(photo.photoId));
      setViewer(photo.photoId);
    },
  });

  return (
    <>
      <PageHeader
        title={title ?? t('photos')}
        backHref={albumId ? '/albums' : undefined}
        center={!selecting && <TimelineToggle />}
      >
        {selecting ? (
          <ActionToolbar className="gap-1">
            <IconButton
              label={t('selectAll')}
              className={albumId ? 'hidden sm:inline-flex' : undefined}
              disabled={photos.length > 1000}
              onClick={selectAll}
            >
              <SquareDashedMousePointer />
            </IconButton>
            <IconButton label={t('clear')} onClick={clear}>
              <span className="relative size-4" aria-hidden="true">
                <SquareDashed className="size-4" />
                <X className="absolute -bottom-0.5 -right-0.5 size-3 bg-background" />
              </span>
            </IconButton>
            <span className="whitespace-nowrap px-1 text-xs tabular-nums text-muted-foreground sm:px-2 sm:text-sm">
              {t('selectedCount', { count: selected.length })}
            </span>
            <hr
              aria-hidden="true"
              className="mx-1 h-5 w-px shrink-0 border-0 bg-muted-foreground"
            />
            {selected.length > 0 && (
              <>
                <AddToAlbumDialog photoIds={selected} onDone={clear} iconOnly />
                <div className={albumId ? 'hidden items-center gap-1 sm:flex' : 'contents'}>
                  {albumId && selected.length === 1 && (
                    <IconButton
                      label={t('cover')}
                      disabled={cover.isPending}
                      onClick={() => cover.mutate({ albumId, photoId: selected[0] })}
                    >
                      <ImageIcon />
                    </IconButton>
                  )}
                  {albumId && (
                    <ConfirmDialog
                      label={t('removeFromAlbum')}
                      description={t('removeHint')}
                      icon={<ImageMinus />}
                      iconOnly
                      disabled={selected.length > 1000}
                      action={() => api.albumPhotos(albumId, selected, 'DELETE')}
                      onDone={clear}
                    />
                  )}
                  <ConfirmDialog
                    label={t('delete')}
                    description={t('deletePhotosHint')}
                    icon={<Trash2 />}
                    iconOnly
                    disabled={selected.length > 1000}
                    action={() => api.deletePhotos(selected)}
                    onDone={clear}
                  />
                </div>
                {albumId && (
                  <>
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <IconButton
                          ref={selectionMenuTrigger}
                          label={t('more')}
                          className="sm:hidden"
                        >
                          <Ellipsis />
                        </IconButton>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="end"
                        onCloseAutoFocus={(event) => {
                          if (selectionDialog) event.preventDefault();
                        }}
                      >
                        <DropdownMenuGroup>
                          <DropdownMenuItem disabled={photos.length > 1000} onSelect={selectAll}>
                            <SquareDashedMousePointer />
                            {t('selectAll')}
                          </DropdownMenuItem>
                          {selected.length === 1 && (
                            <DropdownMenuItem
                              disabled={cover.isPending}
                              onSelect={() => cover.mutate({ albumId, photoId: selected[0] })}
                            >
                              <ImageIcon />
                              {t('cover')}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            disabled={selected.length > 1000}
                            onSelect={() => setSelectionDialog('remove')}
                          >
                            <ImageMinus />
                            {t('removeFromAlbum')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            variant="destructive"
                            disabled={selected.length > 1000}
                            onSelect={() => setSelectionDialog('delete')}
                          >
                            <Trash2 />
                            {t('delete')}
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {selectionDialog && (
                      <ConfirmDialog
                        label={t(selectionDialog === 'remove' ? 'removeFromAlbum' : 'delete')}
                        description={t(
                          selectionDialog === 'remove' ? 'removeHint' : 'deletePhotosHint',
                        )}
                        defaultOpen
                        hideTrigger
                        action={() =>
                          selectionDialog === 'remove'
                            ? api.albumPhotos(albumId, selected, 'DELETE')
                            : api.deletePhotos(selected)
                        }
                        onClose={() => {
                          setSelectionDialog(null);
                          selectionMenuTrigger.current?.focus();
                        }}
                        onDone={clear}
                      />
                    )}
                  </>
                )}
              </>
            )}
          </ActionToolbar>
        ) : (
          <ActionToolbar>
            <UploadButton albumId={albumId} compact />
            <PhotoLayoutDialog />
            <PhotoFilterDialog />
            {actions}
          </ActionToolbar>
        )}
      </PageHeader>
      <div ref={gallery} className="px-1 sm:px-0">
        <div className="px-4">
          <ErrorNotice error={cover.error} />
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
          {query.isPending && <Loading />}
          {!query.isPending && !query.isError && !photos.length && (
            <EmptyState title={t('emptyPhotos')} description={t('emptyPhotosHint')}>
              <UploadButton albumId={albumId} />
              <Button variant="outline" className="rounded-full" asChild>
                <Link href="/settings">{t('settings')}</Link>
              </Button>
            </EmptyState>
          )}
        </div>
        {groups.map((group) => {
          const [year, month = '01', day = '01'] = group.title.split('-');
          const title = /^\d{4}(?:-\d{2}){0,2}$/.test(group.title)
            ? format.dateTime(new Date(`${year}-${month}-${day}T00:00:00Z`), {
                year: 'numeric',
                ...(group.title.length >= 7 && { month: 'short' }),
                ...(group.title.length === 10 && { day: 'numeric' }),
                timeZone: 'UTC',
              })
            : group.title;
          const allSelected =
            group.photos.length > 0 &&
            group.photos.every((photo) => selected.includes(photo.photoId));
          return (
            <section key={group.title}>
              {group.title && (
                <div className="group/header relative flex h-12 items-center gap-3 px-4">
                  <Checkbox.Root
                    aria-label={t('selectGroup', { title })}
                    checked={allSelected}
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-full border border-primary shadow-xs data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
                      !allSelected &&
                        'sm:absolute sm:opacity-0 sm:group-hover/header:static sm:group-hover/header:opacity-100 sm:focus-visible:static sm:focus-visible:opacity-100',
                    )}
                    onCheckedChange={() => {
                      const ids = new Set(selected);
                      for (const photo of group.photos) {
                        if (allSelected) ids.delete(photo.photoId);
                        else ids.add(photo.photoId);
                      }
                      state.selectPhotos([...ids], scope);
                    }}
                  >
                    <Checkbox.Indicator>
                      <Check className="size-4" />
                    </Checkbox.Indicator>
                  </Checkbox.Root>
                  <h2 className="text-sm font-medium">{title}</h2>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {group.photos.length}
                  </span>
                </div>
              )}
              {state.arrangement !== 'grid' && state.arrangement !== 'square' ? (
                <PhotoAlbum
                  layout={state.arrangement}
                  photos={group.photos.map((photo) => ({
                    ...photo,
                    src: thumbnailUrl(photo.photoId),
                    width: photo.ratio * 1000,
                    height: 1000,
                    key: photo.photoId,
                  }))}
                  spacing={state.photoSpacing}
                  {...(state.arrangement === 'rows'
                    ? {
                        targetRowHeight: state.photoSize,
                        rowConstraints: { singleRowMaxHeight: state.photoSize },
                        componentsProps: {
                          track: {
                            style: { gap: state.photoSpacing, justifyContent: 'flex-start' },
                          },
                        },
                      }
                    : {
                        columns: (width: number) =>
                          Math.max(
                            2,
                            Math.round(
                              (width + state.photoSpacing) / (state.photoSize + state.photoSpacing),
                            ),
                          ),
                      })}
                  render={{
                    photo: (_, { photo, width, height }) => (
                      <PhotoTile
                        key={photo.photoId}
                        {...tileProps(photo)}
                        style={{ width, height }}
                      />
                    ),
                  }}
                />
              ) : (
                <div
                  className="grid"
                  style={{
                    gap: state.photoSpacing,
                    gridTemplateColumns: `repeat(auto-fill, minmax(min(${state.photoSize}px, calc((100% - ${state.photoSpacing}px) / 2)), 1fr))`,
                  }}
                >
                  {group.photos.map((photo) => (
                    <PhotoTile key={photo.photoId} {...tileProps(photo)} />
                  ))}
                </div>
              )}
            </section>
          );
        })}
        {query.hasNextPage && (
          <div className="flex justify-center p-6">
            <Button
              variant="outline"
              className="rounded-full"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {t(query.isFetchingNextPage ? 'loading' : 'loadMore')}
            </Button>
          </div>
        )}
      </div>
      <AnimatePresence onExitComplete={() => setOpeningSource(null)}>
        {viewerId && (
          <PhotoViewer
            key="photo-viewer"
            id={viewerId}
            ids={photos.map((photo) => photo.photoId)}
            origin={openingSource?.thumbnail?.id === viewerId ? openingSource : null}
            getSource={getSource}
            onDisplayChange={setHiddenPhoto}
            onNavigate={(id) => setViewer(id, true)}
            onClose={() => setViewer(null, true)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
