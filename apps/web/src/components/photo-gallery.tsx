'use client';

import {
  FolderPlus,
  ImageIcon,
  ImageMinus,
  ListFilter,
  RotateCcw,
  SquareDashedMousePointer,
  SquareDashedXCorner,
  Trash2,
  Upload,
  Star,
  Tags,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useImmersiveBrowsing } from '@/hooks/use-immersive-browsing';
import { useLibraryMutation, usePhotoTimeline, useSelectedTags } from '@/hooks/use-library';
import { usePhotoFilters, type FilterDraft } from '@/hooks/use-photo-filters';
import { usePhotoNavigation } from '@/hooks/use-photo-navigation';
import { useButtonShortcut, useShortcut } from '@/hooks/use-shortcut';
import { api, mergePhotoPages } from '@/lib/api';
import {
  SearchFilterContext,
  galleryHistoryDepth,
  navigateBackFromCollection,
  searchHref,
  updateGalleryHistory,
  withSearchFilters,
} from '@/lib/photo-search';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { PhotoSearchQuery } from '@day-r/dto';

import { AddPhotosDialog } from './add-photos-dialog';
import { AddToAlbumDialog, ConfirmDialog } from './album-dialogs';
import { EmptyState, ErrorNotice, ErrorState } from './feedback';
import { IconButton } from './icon-button';
import { InfiniteScroll } from './infinite-scroll';
import { ActionIcon, InlineLoading, PhotoGridSkeleton } from './loading';
import { PageHeader } from './page-header';
import { SelectedPeople } from './person-picker';
import { BulkPhotoAttributesDialog } from './photo-attributes';
import { PhotoLayoutDialog, PhotoSortDialog, TimelineToggle } from './photo-controls';
import { PhotoSelectionMenu } from './photo-download';
import { PhotoFilterPanel } from './photo-filter-panel';
import { PhotoList } from './photo-list';
import { PhotoTimeline, useGalleryOverflow } from './photo-timeline';
import { PhotoViewer } from './photo-viewer/photo-viewer';
import { readImageOrigin, type ImageOrigin } from './photo-viewer/photo-viewer-image';
import { useSidePanelDesktop } from './responsive-side-panel';
import { SearchExitButton } from './search-exit-button';
import { useSession } from './session';
import { UploadButton, UploadProvider, useUploadController } from './tasks';
import { ActionToolbar } from './ui/action-toolbar';
import { Button } from './ui/button';
import { DropdownMenuGroup, DropdownMenuItem } from './ui/dropdown-menu';
import { useNotify } from './ui/sonner';

const EMPTY_TAG_IDS: string[] = [];
type GallerySearch = { draft: FilterDraft; query: PhotoSearchQuery };

type GalleryProps = {
  albumId?: string;
  collection?: { scopeTagId: string } | { scopePersonId: string };
  title?: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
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
  const state = useAppStore();
  const router = useRouter();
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
  const filterDesktop = useSidePanelDesktop();
  const filterId = useId();
  const { ref: filterTriggerRef, ...filterShortcut } = useButtonShortcut('gallery', 'f');
  const conditions = { ...collection, ...filter.filters, ...search?.query };
  const backHref = albumId
    ? '/albums'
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
  const groups = mergePhotoPages(query.data?.pages.map((page) => page.groups) ?? []);
  const photos = groups.flatMap((group) => group.photos);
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
  const overflows = useGalleryOverflow(gallery, state.showPhotoTimeline);
  const showTimeline =
    state.showPhotoTimeline &&
    entries.length > 0 &&
    total !== undefined &&
    total > 1 &&
    (overflows || query.hasNextPage || query.hasPreviousPage || pendingJump !== undefined);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const notify = useNotify();
  const selectionMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const [selectionDialog, setSelectionDialog] = useState<
    'album' | 'remove' | 'delete' | 'rating' | 'tags' | null
  >(null);
  const [openingSource, setOpeningSource] = useState<ImageOrigin | null>(null);
  const [hiddenPhoto, setHiddenPhoto] = useState<string | null>(null);
  const getSource = useCallback(
    (id: string, scroll = false) => {
      const tile = gallery.current?.querySelector<HTMLElement>(
        `[data-photo-id="${CSS.escape(id)}"]`,
      );
      return tile ? readImageOrigin(tile, id, scroll) : null;
    },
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
  const setViewer = (id: string | null, replace = false) => {
    const next = new URLSearchParams(params);
    if (id) next.set('photo', id);
    else next.delete('photo');
    const href = search ? searchHref(next) : `${pathname}${next.size ? `?${next}` : ''}`;
    if (search) updateGalleryHistory('photoSearchDepth', href, replace);
    else if (backHref && galleryHistoryDepth('collectionDepth'))
      updateGalleryHistory('collectionDepth', href, replace);
    else if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  };
  const cover = useLibraryMutation(
    (value: { albumId: string; photoId: string }) => api.cover(value.albumId, value.photoId),
    () => state.clearSelection(),
  );
  const setCover = (id: string) => {
    const key = `cover:${id}`;
    cover.mutate(
      { albumId: id, photoId: selected[0] },
      {
        onError: (error) => notify.error(key, t('errors.cover'), error),
        onSuccess: () => notify.success(key, t('errors.coverSet')),
      },
    );
  };
  const clear = () => {
    state.clearSelection();
  };
  const selectAll = () =>
    state.selectPhotos(
      photos.map((photo) => photo.photoId),
      scope,
    );
  const selecting = selected.length > 0;
  useImmersiveBrowsing(
    state.immersiveBrowsing &&
      pathname === '/photos' &&
      photos.length > 0 &&
      !selecting &&
      !filterOpen &&
      !state.viewerActive &&
      !viewerId,
  );
  const clearShortcut = useButtonShortcut('selection', 'Escape');
  const closeSelectionDialog = () => {
    setSelectionDialog(null);
    selectionMenuTriggerRef.current?.focus({ preventScroll: true });
  };
  const canEditSelection = () =>
    canEdit && selecting && selected.length <= 1000 && !query.isPending && !selectionDialog;
  const albumTriggerRef = useRef<HTMLButtonElement>(null);
  const albumShortcut = useShortcut(
    'selection',
    'a',
    () => {
      if (albumId) setSelectionDialog('album');
      else albumTriggerRef.current?.click();
      return true;
    },
    canEditSelection,
  );
  const tagsShortcut = useShortcut(
    'selection',
    't',
    () => {
      setSelectionDialog('tags');
      return true;
    },
    canEditSelection,
  );
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const deleteShortcut = useShortcut(
    'selection',
    'd',
    () => {
      const trigger = deleteTriggerRef.current;
      if (trigger?.getClientRects().length) trigger.click();
      else setSelectionDialog('delete');
      return true;
    },
    canEditSelection,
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
  const resetShortcut = useShortcut(
    'gallery',
    'r',
    () => {
      filter.reset();
      return true;
    },
    () => !selecting && filter.count > 0,
  );
  const filterButton = (
    <IconButton
      ref={filterTriggerRef}
      {...filterShortcut}
      label={filter.count ? t('photoFilters.active', { count: filter.count }) : t('filter')}
      variant={filterOpen ? 'secondary' : 'ghost'}
      className={cn(filter.count > 0 && 'w-auto gap-2 px-3')}
      aria-pressed={filterOpen}
      aria-expanded={filterOpen}
      aria-controls={filterOpen ? filterId : undefined}
      onClick={() => setFilterOpen(!filterOpen)}
    >
      <ListFilter />
      {filter.count > 0 && (
        <span className="text-xs tabular-nums" aria-hidden="true">
          {filter.count}
        </span>
      )}
    </IconButton>
  );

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
            photoScrim
            title={title ?? t('photos')}
            subtitle={subtitle}
            backHref={backHref}
            onBackNavigate={backHref ? navigateBackFromCollection : undefined}
            backButton={search ? <SearchExitButton iconOnly /> : undefined}
            center={
              !selecting &&
              photos.length > 0 && (
                <div className={filterOpen && filterDesktop ? 'hidden xl:block' : undefined}>
                  <TimelineToggle />
                </div>
              )
            }
          >
            {selecting ? (
              <ActionToolbar disabled={query.isPending} className="gap-0.5 sm:gap-1">
                <IconButton
                  label={t('selectAll')}
                  className={backHref || search ? 'hidden sm:inline-flex' : undefined}
                  disabled={photos.length > 1000}
                  onClick={selectAll}
                >
                  <SquareDashedMousePointer />
                </IconButton>
                <IconButton label={t('clear')} onClick={clear} {...clearShortcut}>
                  <SquareDashedXCorner />
                </IconButton>
                <span className="px-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:px-2 sm:text-sm">
                  {t('selectedCount', { count: selected.length })}
                </span>
                <hr
                  aria-hidden="true"
                  className="mx-1 h-5 w-px shrink-0 border-0 bg-muted-foreground"
                />
                {selected.length > 0 && (
                  <>
                    {canEdit && !albumId && (
                      <AddToAlbumDialog
                        triggerProps={{ ref: albumTriggerRef, ...albumShortcut }}
                        photoIds={selected}
                        onDone={clear}
                        iconOnly
                        alignToolbar
                      />
                    )}
                    {canEdit && (
                      <div className="hidden items-center gap-1 sm:flex">
                        {albumId && selected.length === 1 && (
                          <IconButton
                            label={t('cover')}
                            disabled={cover.isPending}
                            aria-busy={cover.isPending}
                            onClick={() => setCover(albumId)}
                          >
                            <ActionIcon busy={cover.isPending} icon={ImageIcon} />
                          </IconButton>
                        )}
                        {albumId && (
                          <ConfirmDialog
                            label={t('removeFromAlbum')}
                            alignToolbar
                            description={t('removeHint')}
                            icon={<ImageMinus />}
                            iconOnly
                            disabled={selected.length > 1000}
                            action={() => api.albumPhotos(albumId, selected, 'DELETE')}
                            onDone={clear}
                          />
                        )}
                        <ConfirmDialog
                          triggerProps={{ ref: deleteTriggerRef, ...deleteShortcut }}
                          label={t('trash.move')}
                          alignToolbar
                          description={t('deletePhotosHint')}
                          icon={<Trash2 />}
                          iconOnly
                          disabled={selected.length > 1000}
                          action={() => api.deletePhotos(selected)}
                          onDone={clear}
                        />
                      </div>
                    )}
                    <PhotoSelectionMenu
                      triggerRef={selectionMenuTriggerRef}
                      photoIds={selected}
                      albumId={albumId}
                      dialogOpen={!!selectionDialog}
                    >
                      <DropdownMenuGroup>
                        {canEdit && albumId && (
                          <DropdownMenuItem
                            disabled={selected.length > 1000}
                            {...albumShortcut}
                            onSelect={() => setSelectionDialog('album')}
                          >
                            <FolderPlus />
                            {t('addToAlbum')}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          disabled={selected.length > 1000}
                          onSelect={() => setSelectionDialog('rating')}
                        >
                          <Star />
                          {t('photoAttributes.setRating')}
                        </DropdownMenuItem>
                        {canEdit && (
                          <DropdownMenuItem
                            disabled={selected.length > 1000}
                            {...tagsShortcut}
                            onSelect={() => setSelectionDialog('tags')}
                          >
                            <Tags />
                            {t('photoAttributes.editTags')}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuGroup>
                      <DropdownMenuGroup className="sm:hidden">
                        {(backHref || search) && (
                          <DropdownMenuItem disabled={photos.length > 1000} onSelect={selectAll}>
                            <SquareDashedMousePointer />
                            {t('selectAll')}
                          </DropdownMenuItem>
                        )}
                        {canEdit && albumId && selected.length === 1 && (
                          <DropdownMenuItem
                            disabled={cover.isPending}
                            onSelect={() => setCover(albumId)}
                          >
                            <ImageIcon />
                            {t('cover')}
                          </DropdownMenuItem>
                        )}
                        {canEdit && albumId && (
                          <DropdownMenuItem
                            disabled={selected.length > 1000}
                            onSelect={() => setSelectionDialog('remove')}
                          >
                            <ImageMinus />
                            {t('removeFromAlbum')}
                          </DropdownMenuItem>
                        )}
                        {canEdit && (
                          <DropdownMenuItem
                            variant="destructive"
                            {...deleteShortcut}
                            disabled={selected.length > 1000}
                            onSelect={() => setSelectionDialog('delete')}
                          >
                            <Trash2 />
                            {t('trash.move')}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuGroup>
                    </PhotoSelectionMenu>
                    {selectionDialog === 'album' && (
                      <AddToAlbumDialog
                        photoIds={selected}
                        alignToolbar
                        defaultOpen
                        hideTrigger
                        onClose={closeSelectionDialog}
                        onDone={clear}
                      />
                    )}
                    {(selectionDialog === 'rating' || selectionDialog === 'tags') && (
                      <BulkPhotoAttributesDialog
                        kind={selectionDialog}
                        photoIds={selected}
                        onClose={closeSelectionDialog}
                        onDone={clear}
                      />
                    )}
                    {((selectionDialog === 'remove' && albumId) ||
                      selectionDialog === 'delete') && (
                      <ConfirmDialog
                        label={t(selectionDialog === 'remove' ? 'removeFromAlbum' : 'trash.move')}
                        alignToolbar
                        description={t(
                          selectionDialog === 'remove' ? 'removeHint' : 'deletePhotosHint',
                        )}
                        defaultOpen
                        hideTrigger
                        action={() =>
                          selectionDialog === 'delete'
                            ? api.deletePhotos(selected)
                            : api.albumPhotos(albumId!, selected, 'DELETE')
                        }
                        onClose={closeSelectionDialog}
                        onDone={clear}
                      />
                    )}
                  </>
                )}
              </ActionToolbar>
            ) : (
              <ActionToolbar disabled={query.isPending}>
                {!canEdit || search || collection ? null : albumId ? (
                  <AddPhotosDialog albumId={albumId} albumTitle={title ?? t('albums')} compact />
                ) : (
                  <UploadButton compact {...uploadShortcut} />
                )}
                <PhotoLayoutDialog disabled={!photos.length} />
                <PhotoSortDialog disabled={!photos.length} />
                {filterButton}
                {actions}
              </ActionToolbar>
            )}
          </PageHeader>
          {search && !!filter.draft.personIds?.length && !filterOpen && (
            <div className="px-4 pb-2">
              <SelectedPeople
                ids={filter.draft.personIds}
                onChange={(personIds) => filter.change({ ...filter.draft, personIds })}
              />
            </div>
          )}
          {!query.isError && (search || filter.count > 0) && (!filterOpen || search) && (
            <output
              aria-live="polite"
              className="block px-4 pb-2 text-sm text-muted-foreground tabular-nums"
            >
              {filter.errors.length ? (
                t('photoFilters.invalidHint')
              ) : query.isPending ? (
                <InlineLoading compact />
              ) : (
                t('photoFilters.matches', { count: total ?? 0 })
              )}
              {search &&
                filter.count > 0 &&
                ` · ${t('photoFilters.active', { count: filter.count })}`}
            </output>
          )}
          <div
            ref={gallery}
            data-slot="photo-gallery"
            tabIndex={-1}
            className={cn(
              'empty-fill min-w-0 flex-1 px-1 [overflow-anchor:none] sm:px-0',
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
                        : 'emptyPhotos',
                  )}
                  description={
                    collection && !filter.count
                      ? undefined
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
                    <Button
                      variant="ghost"
                      className="rounded-full"
                      onClick={filter.reset}
                      {...resetShortcut}
                    >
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
              groups={groups}
              pagination={query}
              total={total}
              offsets={offsets}
              selected={selected}
              selecting={selecting}
              hiddenPhoto={hiddenPhoto}
              onSelect={(photo) => state.togglePhoto(photo.photoId, scope)}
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
            <InfiniteScroll query={query} />
          </div>
        </div>
        <PhotoFilterPanel
          albumId={albumId}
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
            id={viewerId}
            ids={photos.map((photo) => photo.photoId)}
            photos={photos}
            offsets={offsets}
            total={total}
            pagination={query}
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
