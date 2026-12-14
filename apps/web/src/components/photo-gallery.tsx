'use client';

import {
  Ellipsis,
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
import { useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';

import {
  useLibraryMutation,
  usePhotoTimeline,
  useSelectedTags,
  useTagsByNames,
} from '@/hooks/use-library';
import { usePhotoFilters } from '@/hooks/use-photo-filters';
import { usePhotoNavigation } from '@/hooks/use-photo-navigation';
import { api, mergePhotoPages } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { parseTagNameList, tagNameSearchValue } from '@/lib/tag-name-url';
import { cn } from '@/lib/utils';
import { tagNameSchema } from '@day-r/dto';

import { AddPhotosDialog } from './add-photos-dialog';
import { AddToAlbumDialog, ConfirmDialog } from './album-dialogs';
import { EmptyState, ErrorNotice, Loading } from './feedback';
import { IconButton } from './icon-button';
import { InfiniteScroll } from './infinite-scroll';
import { PageHeader } from './page-header';
import { BulkPhotoAttributesDialog } from './photo-attributes';
import { PhotoLayoutDialog, PhotoSortDialog, TimelineToggle } from './photo-controls';
import { PhotoFilterPanel } from './photo-filter-panel';
import { PhotoList } from './photo-list';
import { PhotoTimeline, useGalleryOverflow } from './photo-timeline';
import { PhotoViewer } from './photo-viewer/photo-viewer';
import { readImageOrigin, type ImageOrigin } from './photo-viewer/photo-viewer-image';
import { useSidePanelDesktop } from './responsive-side-panel';
import { UploadButton, UploadProvider, useUploadController } from './tasks';
import { ActionToolbar } from './ui/action-toolbar';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

const EMPTY_TAG_IDS: string[] = [];

function photoGalleryHref(
  pathname: string,
  params: URLSearchParams,
  tagNames: string[] | undefined,
) {
  let tags = '';
  if (tagNames !== undefined) {
    params.delete('tags');
    tags = tagNames.length ? `tags=${tagNameSearchValue(tagNames)}` : '';
  }
  const query = [tags, params.toString()].filter(Boolean).join('&');
  return `${pathname}${query ? `?${query}` : ''}`;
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
  const params = useSearchParams();
  const [routeTags] = useState(() => {
    const rawTagNames = params.getAll('tags');
    const tagNames = parseTagNameList(rawTagNames);
    return {
      hasTagNames: rawTagNames.length > 0,
      tagNames,
      invalid:
        rawTagNames.length > 0 &&
        (!tagNames ||
          tagNames.length === 0 ||
          tagNames.length > 100 ||
          tagNames.some((name) => !tagNameSchema.safeParse(name).success)),
    };
  });
  const tagNamesQuery = useTagsByNames(
    routeTags.tagNames ?? [],
    routeTags.hasTagNames && !routeTags.invalid,
  );
  if (routeTags.invalid) {
    return <EmptyState title={t('photoFilters.invalidTagLink')} />;
  }
  if (routeTags.hasTagNames && tagNamesQuery.isPending) return <Loading />;
  if (routeTags.hasTagNames && tagNamesQuery.isError) {
    return (
      <div className="p-4">
        <ErrorNotice error={tagNamesQuery.error} retry={() => void tagNamesQuery.refetch()} />
      </div>
    );
  }
  const tagsByName = new Map(
    (tagNamesQuery.data?.tags ?? []).map((tag) => [
      tag.name.toLowerCase().normalize('NFC'),
      tag.tagId,
    ]),
  );
  const resolvedTagIds = routeTags.hasTagNames
    ? (routeTags.tagNames ?? []).map((name) =>
        tagsByName.get(name.normalize('NFC').trim().toLowerCase()),
      )
    : [];
  if (resolvedTagIds.some((tagId) => !tagId)) {
    return <EmptyState title={t('photoFilters.tagNameNotFound')} />;
  }
  const initialTagIds = resolvedTagIds.filter((tagId): tagId is string => tagId !== undefined);
  return (
    <UploadProvider albumId={albumId}>
      <PhotoGalleryContent
        key={albumId ?? 'library'}
        albumId={albumId}
        initialTagIds={initialTagIds}
        title={title}
        actions={actions}
      />
    </UploadProvider>
  );
}

function PhotoGalleryContent({
  albumId,
  initialTagIds,
  title,
  actions,
}: {
  albumId?: string;
  initialTagIds: string[];
  title?: string;
  actions?: React.ReactNode;
}) {
  const t = useTranslations();
  const upload = useUploadController();
  const state = useAppStore();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const searchParams = params.toString();
  const filter = usePhotoFilters(initialTagIds);
  const selectedTagIds = filter.filters.tagIds ?? EMPTY_TAG_IDS;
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
    if (!selectedTagsReady) return;
    const next = new URLSearchParams(searchParams);
    const current = parseTagNameList(next.getAll('tags'));
    const tagNames = selectedTagNames;
    const unchanged = tagNames.length
      ? next.getAll('tags').length === 1 &&
        current?.length === tagNames.length &&
        current.every((name, index) => name === tagNames[index])
      : next.getAll('tags').length === 0;
    if (unchanged) return;
    router.replace(photoGalleryHref(pathname, next, tagNames), { scroll: false });
  }, [pathname, router, searchParams, selectedTagNames, selectedTagsReady]);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterDesktop = useSidePanelDesktop();
  const filterId = useId();
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const timeline = usePhotoTimeline(albumId, filter.filters);
  const listScope = JSON.stringify([
    albumId,
    state.orderBy,
    state.order,
    state.timeline,
    filter.filters,
  ]);
  const entries = timeline.data ?? [];
  const { gallery, previous, query, offsets, pendingJump, jumpTo, retryPrevious, total } =
    usePhotoNavigation(albumId, listScope, filter.filters);
  const groups = mergePhotoPages(query.data?.pages.map((page) => page.groups) ?? []);
  const photos = groups.flatMap((group) => group.photos);
  const scope = albumId ?? 'library';
  const selected = state.selectionScope === scope ? state.selected : [];
  const overflows = useGalleryOverflow(gallery);
  const showTimeline =
    entries.length > 0 &&
    total !== undefined &&
    total > 1 &&
    (overflows || query.hasNextPage || query.hasPreviousPage || pendingJump !== undefined);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [dropError, setDropError] = useState<Error | null>(null);
  const selectionMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const [selectionDialog, setSelectionDialog] = useState<
    'remove' | 'delete' | 'rating' | 'tags' | null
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
      !viewerId &&
      !upload.isPending &&
      !document.querySelector('[data-slot="dialog-content"], [data-slot="sheet-content"]');
    if (event.type === 'drop') {
      setDraggingFiles(false);
      if (!canDrop) return;
      const hasDirectory = Array.from(dataTransfer.items).some(
        (item) => item.kind === 'file' && item.getAsFile() === null,
      );
      setDropError(upload.dropFiles(Array.from(dataTransfer.files), hasDirectory, gallery.current));
    } else {
      setDraggingFiles(canDrop);
      if (event.type === 'dragenter' && canDrop) setDropError(null);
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
    const href = photoGalleryHref(pathname, next, selectedTagsReady ? selectedTagNames : undefined);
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
  const selectAll = () =>
    state.selectPhotos(
      photos.map((photo) => photo.photoId),
      scope,
    );
  const selecting = selected.length > 0;
  const filterButton = (
    <IconButton
      ref={filterTriggerRef}
      label={filter.count ? t('photoFilters.active', { count: filter.count }) : t('filter')}
      variant={filterOpen ? 'secondary' : 'ghost'}
      className={cn(filter.count > 0 && 'w-auto gap-2 px-3')}
      aria-pressed={filterOpen}
      aria-expanded={filterOpen}
      aria-controls={filterOpen ? filterId : undefined}
      onClick={() => setFilterOpen((value) => !value)}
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
        <div className="min-w-0 flex-1 self-stretch">
          <PageHeader
            title={title ?? t('photos')}
            backHref={albumId ? '/albums' : undefined}
            center={
              !selecting && (
                <div className={filterOpen && filterDesktop ? 'hidden xl:block' : undefined}>
                  <TimelineToggle />
                </div>
              )
            }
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
                  <SquareDashedXCorner />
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
                    <AddToAlbumDialog photoIds={selected} onDone={clear} iconOnly alignToolbar />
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
                        label={t('delete')}
                        alignToolbar
                        description={t('deletePhotosHint')}
                        icon={<Trash2 />}
                        iconOnly
                        disabled={selected.length > 1000}
                        action={() => api.deletePhotos(selected)}
                        onDone={clear}
                      />
                    </div>
                    <>
                      <DropdownMenu modal={false}>
                        <DropdownMenuTrigger asChild>
                          <IconButton ref={selectionMenuTriggerRef} label={t('more')}>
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
                            <DropdownMenuItem
                              disabled={selected.length > 1000}
                              onSelect={() => setSelectionDialog('rating')}
                            >
                              <Star />
                              {t('photoAttributes.setRating')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={selected.length > 1000}
                              onSelect={() => setSelectionDialog('tags')}
                            >
                              <Tags />
                              {t('photoAttributes.editTags')}
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                          {albumId && (
                            <DropdownMenuGroup className="sm:hidden">
                              <DropdownMenuItem
                                disabled={photos.length > 1000}
                                onSelect={selectAll}
                              >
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
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      {(selectionDialog === 'rating' || selectionDialog === 'tags') && (
                        <BulkPhotoAttributesDialog
                          kind={selectionDialog}
                          photoIds={selected}
                          onClose={() => {
                            setSelectionDialog(null);
                            selectionMenuTriggerRef.current?.focus();
                          }}
                          onDone={clear}
                        />
                      )}
                      {(selectionDialog === 'remove' || selectionDialog === 'delete') &&
                        albumId && (
                          <ConfirmDialog
                            label={t(selectionDialog === 'remove' ? 'removeFromAlbum' : 'delete')}
                            alignToolbar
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
                              selectionMenuTriggerRef.current?.focus();
                            }}
                            onDone={clear}
                          />
                        )}
                    </>
                  </>
                )}
              </ActionToolbar>
            ) : (
              <ActionToolbar>
                {albumId ? (
                  <AddPhotosDialog albumId={albumId} albumTitle={title ?? t('albums')} compact />
                ) : (
                  <UploadButton compact />
                )}
                <PhotoLayoutDialog />
                <PhotoSortDialog />
                {filterButton}
                {actions}
              </ActionToolbar>
            )}
          </PageHeader>
          {filter.count > 0 && !filterOpen && (
            <output
              aria-live="polite"
              className="block px-4 pb-2 text-sm tabular-nums text-muted-foreground"
            >
              {filter.errors.length
                ? t('photoFilters.invalidHint')
                : query.isError
                  ? t('error')
                  : query.isPending
                    ? t('loading')
                    : t('photoFilters.matches', { count: total ?? 0 })}
            </output>
          )}
          <div
            ref={gallery}
            data-slot="photo-gallery"
            tabIndex={-1}
            className="min-w-0 flex-1 px-1 sm:px-0 [overflow-anchor:none]"
          >
            <div className="px-4">
              <ErrorNotice error={dropError} />
              <ErrorNotice error={cover.error} />
              <ErrorNotice
                error={selectedTags.isError ? selectedTags.error : null}
                retry={() => void selectedTags.refetch()}
              />
              {query.data && (
                <ErrorNotice error={timeline.error} retry={() => void timeline.refetch()} />
              )}
              <ErrorNotice
                error={
                  query.isFetchNextPageError || query.isFetchPreviousPageError ? null : query.error
                }
                retry={() => void query.refetch()}
              />
              {query.isPending && <Loading />}
              {!query.isPending && !query.isError && !photos.length && (
                <EmptyState
                  title={t(filter.count ? 'photoFilters.empty' : 'emptyPhotos')}
                  description={t(filter.count ? 'photoFilters.emptyHint' : 'emptyPhotosHint')}
                >
                  {filter.count > 0 ? (
                    <Button variant="ghost" className="rounded-full" onClick={filter.reset}>
                      <RotateCcw data-icon="inline-start" />
                      {t('photoFilters.resetAll')}
                    </Button>
                  ) : (
                    <>
                      {albumId && (
                        <AddPhotosDialog
                          albumId={albumId}
                          albumTitle={title ?? t('albums')}
                          morphFrom="shell"
                        />
                      )}
                      {!albumId && <UploadButton />}
                      <Button variant="outline" className="rounded-full" asChild>
                        <Link href="/settings">{t('settings')}</Link>
                      </Button>
                    </>
                  )}
                </EmptyState>
              )}
            </div>
            <div ref={previous} data-slot="previous-photos" className="relative min-h-px">
              {query.isFetchingPreviousPage && (
                <div className="absolute inset-x-0 top-0 z-10 bg-background/90">
                  <Loading />
                </div>
              )}
              <ErrorNotice
                error={query.isFetchPreviousPageError ? query.error : null}
                retry={retryPrevious}
              />
            </div>
            <PhotoList
              groups={groups}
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
          trigger={filterTriggerRef}
          onClose={() => setFilterOpen(false)}
          state={filter}
          total={total}
          busy={query.isFetching}
          failed={query.isError}
        />
      </div>
      {showTimeline && (
        <PhotoTimeline
          key={listScope}
          entries={entries}
          total={total}
          gallery={gallery}
          pendingOffset={pendingJump}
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
            hasNextPage={query.hasNextPage}
            isFetchingNextPage={query.isFetchingNextPage}
            nextPageError={query.isFetchNextPageError ? query.error : null}
            onLoadNextPage={() => void query.fetchNextPage({ cancelRefetch: false })}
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
