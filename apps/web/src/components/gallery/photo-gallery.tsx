'use client';

import { CircleCheck, Ellipsis, RotateCcw, Upload, X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useContext, useEffect, useEffectEvent, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useImmersiveBrowsing } from '@/hooks/use-immersive-browsing';
import {
  useLibraryMutation,
  usePhotoAttributesMutation,
  usePhotoGroups,
  usePhotoTimeline,
  useSelectedTags,
} from '@/hooks/use-library';
import { usePhotoFilters, type FilterDraft } from '@/hooks/use-photo-filters';
import { usePhotoNavigation } from '@/hooks/use-photo-navigation';
import { useCoarsePointer, useExpandedLayout } from '@/hooks/use-responsive-layout';
import { useSelectAllShortcut, useShortcut } from '@/hooks/use-shortcut';
import { updatePhotoAttributesBatch } from '@/lib/api/photos';
import {
  SearchFilterContext,
  navigateBackFromCollection,
  normalizeSearchMode,
  searchHref,
  updateGalleryHistory,
  updateViewerHistory,
  withSearchFilters,
  type SearchQuery,
} from '@/lib/photo-search';
import { firstVisiblePhoto } from '@/lib/photo-timeline';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import { AddPhotosDialog } from '../albums/add-photos-dialog';
import { EmptyState, ErrorNotice, ErrorState } from '../feedback';
import { IconButton } from '../icon-button';
import { InfiniteScroll } from '../infinite-scroll';
import { InlineLoading, PhotoGridSkeleton } from '../loading';
import { PageHeader } from '../page-header';
import { SelectedPeople } from '../people/person-picker';
import { PhotoViewer } from '../photo-viewer/photo-viewer';
import { galleryImageOrigin, type ImageOrigin } from '../photo-viewer/photo-viewer-image';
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
import { useNotify } from '../ui/sonner';
import { UploadButton, UploadProvider, useUploadController } from '../upload';
import { PhotoLayoutDialog, PhotoSortDialog, TimelineToggle } from './photo-controls';
import { PhotoFilterPanel, usePhotoFilterControls } from './photo-filter-panel';
import { type GalleryViewerProps, PhotoList } from './photo-list';
import PhotoSelectionToolbar from './photo-selection-toolbar';
import { PhotoTimeline, useGalleryOverflow } from './photo-timeline';

const EMPTY_TAG_IDS: string[] = [];
type GallerySearch = { draft: FilterDraft; query: SearchQuery };

type GalleryProps = {
  albumId?: string;
  coverId?: string | null;
  collection?: { scopeTagId: string } | { scopePersonId: string } | { favorite: 'true' };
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
      selectionScope: store.selectionScope,
      selected: store.selected,
      explicitSelection: store.explicitSelection,
      clearSelection: store.clearSelection,
      enterSelection: store.enterSelection,
      togglePhoto: store.togglePhoto,
      selectPhotos: store.selectPhotos,
    })),
  );
  const pathname = usePathname();
  const params = useSearchParams();
  const searchParams = params.toString();
  const sharedFilter = useContext(SearchFilterContext);
  const filter = usePhotoFilters(
    search && {
      draft: search.draft,
      key: JSON.stringify(search.draft),
    },
  );
  const selectedTagIds = (search && filter.filters.tagIds) ?? EMPTY_TAG_IDS;
  const selectedTags = useSelectedTags(selectedTagIds);
  const selectedTagNamesById = useMemo(
    () => new Map((selectedTags.data?.tags ?? []).map((tag) => [tag.tagId, tag.name])),
    [selectedTags.data?.tags],
  );
  const selectedTagNames = useMemo(
    () =>
      selectedTagIds
        .map((tagId) => selectedTagNamesById.get(tagId))
        .filter((name): name is string => name !== undefined),
    [selectedTagIds, selectedTagNamesById],
  );
  const selectedTagsReady =
    selectedTagIds.length === 0 ||
    (selectedTags.isSuccess && selectedTagNames.length === selectedTagIds.length);
  useEffect(() => {
    if (!search || !selectedTagsReady || filter.errors.length) return;
    const next = withSearchFilters(
      new URLSearchParams(searchParams),
      filter.draft,
      selectedTagNames,
    );
    const href = searchHref(next);
    if (href !== `${pathname}${searchParams ? `?${searchParams}` : ''}`) {
      updateGalleryHistory('photoSearchDepth', href, true);
    }
  }, [
    pathname,
    search,
    searchParams,
    selectedTagNames,
    selectedTagsReady,
    filter.draft,
    filter.errors.length,
  ]);
  const [localFilterOpen, setLocalFilterOpen] = useState(false);
  const filterOpen = sharedFilter?.open ?? localFilterOpen;
  const setFilterOpen = (open: boolean) => {
    if (!sharedFilter) setLocalFilterOpen(open);
    else if (open) sharedFilter.show(false);
    else sharedFilter.close();
  };
  const filterDesktop = useExpandedLayout();
  const conditions = { ...filter.filters, ...search?.query, ...collection };
  const semantic = !!conditions.mode;
  if (
    semantic &&
    !conditions.q &&
    !conditions.place &&
    !conditions.timelineFrom &&
    !conditions.timelineTo &&
    !conditions.personIds?.length &&
    !conditions.favorite &&
    !conditions.rating?.length
  ) {
    conditions.mode = undefined;
  }
  const chips = [
    ...(conditions.place
      ? [
          {
            label: t('photoSearch.place', { name: conditions.place }),
            remove: () => {
              const next = new URLSearchParams(params);
              next.delete('place');
              state.clearSelection();
              updateGalleryHistory('photoSearchDepth', searchHref(normalizeSearchMode(next)), true);
            },
          },
        ]
      : []),
    ...(semantic && (filter.draft.timelineFrom || filter.draft.timelineTo)
      ? [
          {
            label: `${filter.draft.timelineFrom ?? '…'} – ${filter.draft.timelineTo ?? '…'}`,
            remove: () =>
              filter.change({ ...filter.draft, timelineFrom: undefined, timelineTo: undefined }),
          },
        ]
      : []),
    ...(filter.draft.favorite
      ? [
          {
            label: t(
              filter.draft.favorite === 'true'
                ? 'photoAttributes.favorited'
                : 'photoAttributes.notFavorited',
            ),
            remove: () => filter.change({ ...filter.draft, favorite: undefined }),
          },
        ]
      : []),
    ...(semantic && filter.draft.rating?.length
      ? [
          {
            label: `${filter.draft.ratingComparison === 'gte' ? '≥' : filter.draft.ratingComparison === 'lte' ? '≤' : '='} ${t('photoAttributes.stars', { count: Number(filter.draft.rating[0]) })}`,
            remove: () =>
              filter.change({ ...filter.draft, rating: [], ratingComparison: undefined }),
          },
        ]
      : []),
  ];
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
  const broaderTotal = query.data?.pages[0]?.broaderTotal ?? 0;
  const visualUnavailable = query.data?.pages.some((page) => page.visualUnavailable);
  const groups = usePhotoGroups(query.data?.pages);
  const photos = useMemo(() => groups.flatMap((group) => group.photos), [groups]);
  const scope = search
    ? `search:${JSON.stringify(conditions)}`
    : (albumId ?? (collection ? pathname : 'library'));
  const selected = state.selectionScope === scope ? state.selected : [];
  useEffect(() => {
    return () => {
      const current = useAppStore.getState();
      if (current.selectionScope === scope) current.clearSelection();
    };
  }, [scope]);
  const overflows = useGalleryOverflow(gallery, !semantic && state.showPhotoTimeline);
  const showTimeline =
    !semantic &&
    state.showPhotoTimeline &&
    entries.length > 0 &&
    total !== undefined &&
    total > 1 &&
    (overflows || query.hasNextPage || query.hasPreviousPage || pendingJump !== undefined);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const notify = useNotify();
  const favorite = usePhotoAttributesMutation();
  const batchFavorite = useLibraryMutation(updatePhotoAttributesBatch);
  const favoriteError = (error: Error) =>
    notify.error('favorite-error', t('favorites.failed'), error);
  const updateFavorites = (photoIds: string[], value: boolean) => {
    batchFavorite.mutate(
      { photoIds, favorite: value },
      {
        onError: favoriteError,
        onSuccess: () => {
          state.clearSelection();
          notify.success(
            'favorite-batch',
            t(value ? 'favorites.saved' : 'favorites.removed', { count: photoIds.length }),
            5000,
            {
              label: t('favorites.undo'),
              onClick: () =>
                batchFavorite.mutate({ photoIds, favorite: !value }, { onError: favoriteError }),
            },
          );
        },
      },
    );
  };
  const [openingSource, setOpeningSource] = useState<ImageOrigin | null>(null);
  const [hiddenPhoto, setHiddenPhoto] = useState<string | null>(null);
  const getSource = useCallback(
    (id: string, scroll = false) => galleryImageOrigin(gallery.current, id, scroll),
    [gallery],
  );
  const viewerId = params.get('photo');
  const handleFileDrag = useEffectEvent((event: DragEvent) => {
    const { dataTransfer } = event;
    if (!dataTransfer?.types.includes('Files')) return;
    if (event.type === 'dragleave') {
      if (event.relatedTarget === null) setDraggingFiles(false);
      return;
    }

    event.preventDefault();
    const canDrop =
      canEdit &&
      !search &&
      !collection &&
      !viewerId &&
      !upload.isPending &&
      !document.querySelector('[data-slot="dialog-content"], [data-slot="sheet-content"]');
    if (event.type === 'drop') {
      setDraggingFiles(false);
      if (!canDrop) return;
      const hasDirectory = Array.from(dataTransfer.items).some(
        (item) => item.kind === 'file' && item.getAsFile() === null,
      );
      const rejected = upload.dropFiles(
        Array.from(dataTransfer.files),
        hasDirectory,
        gallery.current,
      );
      if (rejected) notify.warning('drop', rejected.message);
      else notify.dismiss('drop');
    } else {
      setDraggingFiles(canDrop);
      if (event.type === 'dragover') dataTransfer.dropEffect = canDrop ? 'copy' : 'none';
    }
  });
  useEffect(() => {
    const events = ['dragenter', 'dragover', 'dragleave', 'drop'] as const;
    const onDrag = (event: DragEvent) => handleFileDrag(event);
    for (const type of events) window.addEventListener(type, onDrag);
    return () => {
      for (const type of events) window.removeEventListener(type, onDrag);
    };
  }, []);
  const setViewer = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('photo', id);
    else next.delete('photo');
    const href = search ? searchHref(next) : `${pathname}${next.size ? `?${next}` : ''}`;
    updateViewerHistory(search ? 'photoSearchDepth' : 'collectionDepth', href, id);
  };
  const selecting =
    selected.length > 0 || (state.selectionScope === scope && state.explicitSelection);
  const galleryViewer: GalleryViewerProps = {
    albumId,
    coverId,
    picking: {
      selecting,
      selectedIds: new Set(selected),
      onSelect: ({ photoId }) => {
        if (selected.length >= 1000 && !selected.includes(photoId)) {
          notify.warning('selection-limit', t('selectionLimit', { count: 1000 }));
          return;
        }
        state.togglePhoto(photoId, scope);
      },
      onTrashed: (id) => {
        if (selected.includes(id))
          state.selectPhotos(
            selected.filter((item) => item !== id),
            scope,
          );
      },
    },
  };
  const selectAllDisabled = !photos.length || photos.length > 1000 || query.isPending;
  const selectAll = () =>
    state.selectPhotos(
      photos.map((photo) => photo.photoId),
      scope,
    );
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
            'empty-page min-w-0 flex-1 self-stretch',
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
                pending={query.isPending || batchFavorite.isPending || favorite.isPending}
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
          {search && chips.length > 0 && (
            <div className="flex flex-wrap gap-2 px-4 pb-2">
              {chips.map(({ label, remove }) => (
                <Button
                  key={label}
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={t('photoSearch.removeCondition', { label })}
                  className="max-w-full rounded-full"
                  onClick={remove}
                >
                  <span className="truncate">{label}</span>
                  <X data-icon="inline-end" />
                </Button>
              ))}
            </div>
          )}
          {search && !!filter.draft.personIds?.length && !filterOpen && (
            <div className="px-4 pb-2">
              <SelectedPeople
                ids={filter.draft.personIds}
                onChange={(personIds) => filter.change({ ...filter.draft, personIds })}
              />
            </div>
          )}
          {!query.isError && (search || filter.count > 0) && (!filterOpen || search) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-2">
              <output
                aria-live="polite"
                className="text-sm wrap-anywhere text-muted-foreground tabular-nums"
              >
                {filter.errors.length ? (
                  t('photoFilters.invalidHint')
                ) : query.isPending ? (
                  <InlineLoading compact />
                ) : (
                  t('photoFilters.matches', { count: total ?? 0 })
                )}
                {visualUnavailable && ` · ${t('photoSearch.keywordFallback')}`}
                {!visualUnavailable &&
                  semantic &&
                  conditions.q &&
                  ` · ${t(conditions.broader ? 'photoSearch.possible' : conditions.mode === 'hybrid' ? 'photoSearch.hybridHint' : 'photoSearch.relevance')}`}
                {search &&
                  filter.count > 0 &&
                  ` · ${t('photoFilters.active', { count: filter.count })}`}
              </output>
              {semantic &&
                !visualUnavailable &&
                conditions.q &&
                !selecting &&
                !query.isPending &&
                !filter.errors.length &&
                (conditions.broader || broaderTotal > (total ?? 0)) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => {
                      const next = new URLSearchParams(params);
                      if (conditions.broader) next.delete('broader');
                      else next.set('broader', 'true');
                      updateGalleryHistory('photoSearchDepth', searchHref(next));
                    }}
                  >
                    {conditions.broader
                      ? t('photoSearch.strongOnly')
                      : t('photoSearch.expand', { count: broaderTotal - (total ?? 0) })}
                  </Button>
                )}
            </div>
          )}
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
              favoritePending={favorite.isPending || batchFavorite.isPending}
              onFavorite={
                state.showFavoriteIndicators
                  ? (photo) =>
                      favorite.mutate(
                        { photoId: photo.photoId, body: { favorite: !photo.favorite } },
                        { onError: favoriteError },
                      )
                  : undefined
              }
              pagination={query}
              total={total}
              offsets={offsets}
              selected={selected}
              selecting={selecting}
              hiddenPhoto={hiddenPhoto}
              onSelect={(photo) => state.togglePhoto(photo.photoId, scope)}
              onRange={(ids) => state.selectPhotos([...ids], scope)}
              onOpen={(photo) => {
                setOpeningSource(getSource(photo.photoId));
                setViewer(photo.photoId);
              }}
              onSelectGroup={(photos, allSelected) => {
                const ids = new Set(selected);
                for (const photo of photos) {
                  if (allSelected) ids.delete(photo.photoId);
                  else ids.add(photo.photoId);
                }
                state.selectPhotos([...ids], scope);
              }}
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
      <AnimatePresence onExitComplete={() => setOpeningSource(null)}>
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
            origin={openingSource?.thumbnail?.id === viewerId ? openingSource : null}
            getSource={getSource}
            onDisplayChange={setHiddenPhoto}
            onNavigate={setViewer}
            onClose={() => setViewer(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
