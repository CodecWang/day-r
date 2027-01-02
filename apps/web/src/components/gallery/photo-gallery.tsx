'use client';

import { CircleCheck, Ellipsis, RotateCcw, Upload } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useImmersiveBrowsing } from '@/hooks/use-immersive-browsing';
import { usePhotoGroups, usePhotoTimeline } from '@/hooks/use-library';
import { usePhotoNavigation } from '@/hooks/use-photo-navigation';
import { useCoarsePointer } from '@/hooks/use-responsive-layout';
import { useSelectAllShortcut, useShortcut } from '@/hooks/use-shortcut';
import { navigateBackFromCollection } from '@/lib/photo-search';
import { canSelectPhotos } from '@/lib/photo-selection';
import { firstVisiblePhoto } from '@/lib/photo-timeline';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import { AddPhotosDialog } from '../albums/add-photos-dialog';
import { EmptyState, ErrorNotice, ErrorState } from '../feedback';
import { IconButton } from '../icon-button';
import { InfiniteScroll } from '../infinite-scroll';
import { InlineLoading, PhotoGridSkeleton } from '../loading';
import { PageHeader } from '../page-header';
import { PhotoViewer } from '../photo-viewer/photo-viewer';
import { SearchExitButton } from '../search/search-exit-button';
import { useSession } from '../session';
import { ActionToolbar } from '../ui/action-toolbar';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { UploadButton, UploadProvider, useUploadController } from '../upload';
import { GalleryFilterSummary } from './gallery-filter-summary';
import { PhotoLayoutDialog, PhotoSortDialog, TimelineToggle } from './photo-controls';
import { PhotoFilterPanel, usePhotoFilterControls } from './photo-filter-panel';
import { type GalleryViewerProps, PhotoList } from './photo-list';
import PhotoSelectionToolbar from './photo-selection-toolbar';
import { PhotoTimeline, useGalleryOverflow } from './photo-timeline';
import { useGalleryDrop } from './use-gallery-drop';
import { useGalleryFavorites } from './use-gallery-favorites';
import {
  useGalleryFilters,
  type GallerySearch,
  type GalleryCollection,
} from './use-gallery-filters';
import { useGalleryViewer } from './use-gallery-viewer';
import { useGallerySelection } from './use-photo-selection';

type GalleryProps = {
  albumId?: string;
  coverId?: string | null;
  collection?: GalleryCollection;
  title?: string;
  subtitle?: React.ReactNode;
  actions?: (selectionItem: React.ReactNode) => React.ReactNode;
  search?: GallerySearch;
};

export function PhotoGallery(props: GalleryProps) {
  const pathname = usePathname();
  return (
    <UploadProvider albumId={props.albumId}>
      <PhotoGalleryContent key={pathname} {...props} />
    </UploadProvider>
  );
}

function PhotoGalleryContent({
  albumId,
  coverId,
  collection,
  title,
  subtitle,
  actions,
  search,
}: GalleryProps) {
  const t = useTranslations();
  const upload = useUploadController();
  const { user } = useSession();
  const canEdit = user.role !== 'VIEWER';
  const state = useAppStore(
    useShallow((store) => ({
      orderBy: store.orderBy,
      order: store.order,
      timeline: store.timeline,
      showPhotoTimeline: store.showPhotoTimeline,
      showFavoriteIndicators: store.showFavoriteIndicators,
      immersiveBrowsing: store.immersiveBrowsing,
      viewerActive: store.viewerActive,
      clearSelection: store.clearSelection,
      enterSelection: store.enterSelection,
    })),
  );
  const pathname = usePathname();
  const filters = useGalleryFilters(search, collection);
  const {
    filter,
    sharedFilter,
    filterOpen,
    setFilterOpen,
    filterDesktop,
    conditions,
    semantic,
    selectedTags,
  } = filters;
  const favorites = collection && 'favorite' in collection;
  const backHref = albumId
    ? '/albums'
    : favorites
      ? '/photos'
      : collection
        ? 'scopeTagId' in collection
          ? '/settings/tags'
          : '/explore'
        : undefined;
  const timeline = usePhotoTimeline(albumId, conditions);
  const listScope = JSON.stringify([
    albumId,
    state.orderBy,
    state.order,
    state.timeline,
    conditions,
  ]);
  const entries = timeline.data ?? [];
  const {
    gallery,
    previous,
    query,
    offsets,
    pendingJump,
    targetOffset,
    jumpTo,
    retryPrevious,
    total,
  } = usePhotoNavigation(albumId, listScope, conditions);
  const groups = usePhotoGroups(query.data?.pages);
  const photos = useMemo(() => groups.flatMap((group) => group.photos), [groups]);
  const scope = search
    ? `search:${JSON.stringify(conditions)}`
    : (albumId ?? (collection ? pathname : 'library'));
  const { selected, selecting, selection, onTrashed } = useGallerySelection(scope);
  const overflows = useGalleryOverflow(gallery, !semantic && state.showPhotoTimeline);
  const showTimeline =
    !semantic &&
    state.showPhotoTimeline &&
    entries.length > 0 &&
    total !== undefined &&
    total > 1 &&
    (overflows || query.hasNextPage || query.hasPreviousPage || pendingJump !== undefined);
  const { updateFavorites, toggleFavorite, favoritePending } = useGalleryFavorites();
  const { viewerId, hiddenPhoto, openPhoto, onExitComplete, viewerProps } = useGalleryViewer(
    gallery,
    !!search,
  );
  const draggingFiles = useGalleryDrop(gallery, canEdit && !search && !collection && !viewerId);
  const galleryViewer: GalleryViewerProps = {
    albumId,
    coverId,
    picking: {
      selecting,
      selectedIds: selection.selectedIds,
      onSelect: selection.onSelect,
      onTrashed,
    },
  };
  const selectAllDisabled = !canSelectPhotos(photos.length) || query.isPending;
  const selectAll = () => selection.selectAll(photos);
  useSelectAllShortcut(selectAll, selecting || selectAllDisabled);
  const selectionShortcut = useShortcut(
    selecting ? 'selection' : 'gallery',
    'x',
    () => {
      if (selecting) {
        state.clearSelection();
        return true;
      }
      state.enterSelection(scope);
      const container = gallery.current;
      if (container && !document.activeElement?.closest('[data-photo-id]')) {
        firstVisiblePhoto(container)
          ?.querySelector<HTMLButtonElement>('[data-photo-action]')
          ?.focus({ preventScroll: true });
      }
      return true;
    },
    () => selecting || photos.length > 0,
  );
  const coarsePointer = useCoarsePointer();
  const selectionItem = coarsePointer && (
    <DropdownMenuGroup>
      <DropdownMenuItem
        disabled={!photos.length}
        onSelect={() => state.enterSelection(scope)}
        {...selectionShortcut}
      >
        <CircleCheck />
        {t('select')}
      </DropdownMenuItem>
    </DropdownMenuGroup>
  );
  useImmersiveBrowsing(
    state.immersiveBrowsing &&
      pathname === '/photos' &&
      photos.length > 0 &&
      !selecting &&
      !filterOpen &&
      !state.viewerActive &&
      !viewerId,
  );
  const uploadShortcut = useShortcut(
    'gallery',
    'u',
    () => {
      upload.openFilePicker(gallery.current);
      return true;
    },
    () => canEdit && !selecting && !search && !collection && !query.isPending && !upload.isPending,
  );
  const { filterButton, filterId, filterTriggerRef } = usePhotoFilterControls({
    open: filterOpen,
    count: selecting ? 0 : filter.count,
    onToggle: () => setFilterOpen(!filterOpen),
  });

  return (
    <>
      <div className="flex items-start">
        <div
          className={cn(
            'empty-page min-w-0 flex-1 self-stretch [anchor-name:--toast-center]',
            query.isPending && 'flex h-[calc(100dvh-env(safe-area-inset-bottom))] flex-col',
          )}
        >
          <PageHeader
            title={title ?? t('photos')}
            subtitle={subtitle}
            backHref={backHref}
            onBackNavigate={backHref ? navigateBackFromCollection : undefined}
            backButton={search ? <SearchExitButton iconOnly /> : undefined}
            center={
              !semantic &&
              !selecting &&
              photos.length > 0 && (
                <div className={filterOpen && filterDesktop ? 'hidden xl:block' : undefined}>
                  <TimelineToggle />
                </div>
              )
            }
          >
            {selecting ? (
              <PhotoSelectionToolbar
                selected={selected}
                photos={photos}
                onFavorite={updateFavorites}
                selectAll={selectAll}
                selectAllDisabled={selectAllDisabled}
                albumId={albumId}
                canEdit={canEdit}
                pending={query.isPending || favoritePending}
              />
            ) : (
              <ActionToolbar disabled={query.isPending}>
                {!canEdit || search || collection ? null : albumId ? (
                  <AddPhotosDialog albumId={albumId} albumTitle={title ?? t('albums')} compact />
                ) : (
                  <UploadButton compact {...uploadShortcut} />
                )}
                <PhotoLayoutDialog disabled={!photos.length} />
                {!semantic && <PhotoSortDialog disabled={!photos.length} />}
                {filterButton}
                {actions
                  ? actions(selectionItem)
                  : coarsePointer && (
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <IconButton label={t('more')} disabled={!photos.length}>
                            <Ellipsis />
                          </IconButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">{selectionItem}</DropdownMenuContent>
                      </DropdownMenu>
                    )}
              </ActionToolbar>
            )}
          </PageHeader>
          <GalleryFilterSummary
            filters={filters}
            search={!!search}
            selecting={selecting}
            query={query}
            total={total}
          />
          <div
            ref={gallery}
            data-slot="photo-gallery"
            aria-keyshortcuts={
              selecting || photos.length ? selectionShortcut['aria-keyshortcuts'] : undefined
            }
            tabIndex={-1}
            className={cn(
              'empty-fill min-w-0 flex-1 px-1 [overflow-anchor:none] sm:px-0',
              // Match the header padding and the 1px previous-page sentinel above the first row.
              (selecting || state.showFavoriteIndicators) &&
                'pb-[calc(var(--shell-clearance)+0.5rem+1px-env(safe-area-inset-bottom))]',
              query.isPending && 'min-h-0 overflow-clip',
              showTimeline && '**:data-[slot=alert]:pr-20',
            )}
          >
            <div className="empty-fill px-4">
              <ErrorNotice
                error={selectedTags.isError ? selectedTags.error : null}
                retry={() => void selectedTags.refetch()}
              />
              {query.data && (
                <ErrorNotice error={timeline.error} retry={() => void timeline.refetch()} />
              )}
              {!query.data ? (
                <ErrorState
                  error={query.error}
                  busy={query.isFetching}
                  retry={() => void query.refetch()}
                />
              ) : (
                !query.isFetchNextPageError &&
                !query.isFetchPreviousPageError && (
                  <ErrorNotice
                    error={query.error}
                    busy={query.isFetching}
                    retry={() => void query.refetch()}
                  />
                )
              )}
              {!query.isPending && !query.isError && !photos.length && (
                <EmptyState
                  illustration={search || filter.count ? 'search' : 'photos'}
                  title={t(
                    search
                      ? 'photoSearch.empty'
                      : filter.count
                        ? 'photoFilters.empty'
                        : favorites
                          ? 'favorites.empty'
                          : 'emptyPhotos',
                  )}
                  description={
                    collection && !filter.count
                      ? favorites
                        ? t('favorites.hint')
                        : undefined
                      : t(
                          filter.count
                            ? 'photoFilters.emptyHint'
                            : search
                              ? 'photoSearch.emptyHint'
                              : albumId
                                ? 'emptyAlbumPhotosHint'
                                : 'emptyPhotosHint',
                        )
                  }
                >
                  {filter.count > 0 ? (
                    <Button variant="ghost" className="rounded-full" onClick={filter.reset}>
                      <RotateCcw data-icon="inline-start" />
                      {t(search?.query.q ? 'photoSearch.resetFilters' : 'photoFilters.resetAll')}
                    </Button>
                  ) : !canEdit || search || collection ? null : (
                    <>
                      {albumId && (
                        <AddPhotosDialog
                          albumId={albumId}
                          albumTitle={title ?? t('albums')}
                          morphFrom="shell"
                        />
                      )}
                      {!albumId && <UploadButton />}
                      {user.systemAdmin && (
                        <Button variant="outline" className="rounded-full" asChild>
                          <Link href="/settings/sources">{t('settings')}</Link>
                        </Button>
                      )}
                    </>
                  )}
                </EmptyState>
              )}
            </div>
            {query.isPending && <PhotoGridSkeleton />}
            <div ref={previous} data-slot="previous-photos" className="relative min-h-px">
              {query.isFetchingPreviousPage && (
                <div className="absolute inset-x-0 top-0 z-10 bg-background/90">
                  <InlineLoading />
                </div>
              )}
              <ErrorNotice
                error={query.isFetchPreviousPageError ? query.error : null}
                retry={retryPrevious}
              />
            </div>
            <PhotoList
              galleryViewer={galleryViewer}
              groups={groups}
              favoritePending={favoritePending}
              onFavorite={state.showFavoriteIndicators ? toggleFavorite : undefined}
              pagination={query}
              total={total}
              offsets={offsets}
              selection={selection}
              selecting={selecting}
              hiddenPhoto={hiddenPhoto}
              onOpen={(photo) => openPhoto(photo.photoId)}
            />
            <InfiniteScroll query={query} paused={state.viewerActive} />
          </div>
        </div>
        <PhotoFilterPanel
          albumId={albumId}
          favoritesOnly={favorites}
          open={filterOpen}
          desktop={filterDesktop}
          id={filterId}
          trigger={sharedFilter?.fromShell ? sharedFilter.shellTriggerRef : filterTriggerRef}
          onClose={() => setFilterOpen(false)}
          state={filter}
          total={total}
          failed={query.isError}
        />
      </div>
      {showTimeline && (
        <PhotoTimeline
          key={listScope}
          entries={entries}
          total={total}
          gallery={gallery}
          pendingOffset={pendingJump ?? targetOffset}
          orderLabel={t(state.orderBy)}
          onJump={jumpTo}
          sidebarOpen={filterOpen && filterDesktop}
        />
      )}
      {draggingFiles && (
        <output className="pointer-events-none fixed inset-0 z-50 grid bg-background/90 p-2 text-center text-lg font-medium text-primary">
          <span className="flex items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-primary p-4">
            <Upload aria-hidden="true" className="shrink-0" />
            <span>{t('dropToUpload')}</span>
          </span>
        </output>
      )}
      <AnimatePresence onExitComplete={onExitComplete}>
        {viewerId && (
          <PhotoViewer
            key="photo-viewer"
            {...galleryViewer}
            id={viewerId}
            ids={photos.map((photo) => photo.photoId)}
            photos={photos}
            offsets={offsets}
            total={total}
            pagination={query}
            {...viewerProps}
          />
        )}
      </AnimatePresence>
    </>
  );
}
