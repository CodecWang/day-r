'use client';

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Ellipsis,
  ImageIcon,
  ImageMinus,
  SquareDashed,
  SquareDashedMousePointer,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { api, mergePhotoPages } from '@/lib/api';
import { useLibraryMutation, usePhotoTimeline } from '@/hooks/use-library';
import { usePhotoNavigation } from '@/hooks/use-photo-navigation';
import { useAppStore } from '@/lib/store';
import { PhotoList } from './photo-list';
import { AddPhotosDialog } from './add-photos-dialog';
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
import { InfiniteScroll } from './infinite-scroll';
import { AddToAlbumDialog, ConfirmDialog } from './album-dialogs';
import { UploadButton, UploadProvider, useUploadController } from './tasks';
import { IconButton } from './icon-button';
import { PageHeader } from './page-header';
import { PhotoFilterDialog, PhotoLayoutDialog, TimelineToggle } from './photo-controls';
import { PhotoTimeline, useGalleryOverflow } from './photo-timeline';

export function PhotoGallery({
  albumId,
  title,
  actions,
}: {
  albumId?: string;
  title?: string;
  actions?: React.ReactNode;
}) {
  return (
    <UploadProvider albumId={albumId}>
      <PhotoGalleryContent albumId={albumId} title={title} actions={actions} />
    </UploadProvider>
  );
}

function PhotoGalleryContent({
  albumId,
  title,
  actions,
}: {
  albumId?: string;
  title?: string;
  actions?: React.ReactNode;
}) {
  const t = useTranslations();
  const upload = useUploadController();
  const state = useAppStore();
  const timeline = usePhotoTimeline(albumId);
  const listScope = JSON.stringify([albumId, state.orderBy, state.order, state.timeline]);
  const entries = timeline.data ?? [];
  const { gallery, previous, query, offsets, pendingJump, jumpTo, retryPrevious, total } =
    usePhotoNavigation(albumId, listScope);
  const groups = mergePhotoPages(query.data?.pages.map((page) => page.groups) ?? []);
  const photos = groups.flatMap((group) => group.photos);
  const scope = albumId ?? 'library';
  const selected = state.selectionScope === scope ? state.selected : [];
  const overflows = useGalleryOverflow(gallery);
  const showTimeline = entries.length > 0 && total !== undefined && total > 1 &&
    (overflows || query.hasNextPage || query.hasPreviousPage || pendingJump !== undefined);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [dropError, setDropError] = useState<Error | null>(null);
  const selectionMenuTrigger = useRef<HTMLButtonElement>(null);
  const [selectionDialog, setSelectionDialog] = useState<'remove' | 'delete' | null>(null);
  const [openingSource, setOpeningSource] = useState<ImageOrigin | null>(null);
  const [hiddenPhoto, setHiddenPhoto] = useState<string | null>(null);
  const getSource = useCallback((id: string, scroll = false) => {
    const tile = gallery.current?.querySelector<HTMLElement>(`[data-photo-id="${CSS.escape(id)}"]`);
    return tile ? readImageOrigin(tile, id, scroll) : null;
  }, [gallery]);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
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
      !viewerId && !upload.isPending && !document.querySelector('[data-slot="dialog-content"]');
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
  const selectAll = () =>
    state.selectPhotos(
      photos.map((photo) => photo.photoId),
      scope,
    );
  const selecting = selected.length > 0;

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
            {albumId ? (
              <AddPhotosDialog albumId={albumId} albumTitle={title ?? t('albums')} compact />
            ) : (
              <UploadButton compact />
            )}
            <PhotoLayoutDialog />
            <PhotoFilterDialog />
            {actions}
          </ActionToolbar>
        )}
      </PageHeader>
      <div
        ref={gallery}
        data-slot="photo-gallery"
        tabIndex={-1}
        className="px-1 sm:px-0 [overflow-anchor:none]"
      >
        <div className="px-4">
          <ErrorNotice error={dropError} />
          <ErrorNotice error={cover.error} />
          {query.data && <ErrorNotice error={timeline.error} retry={() => void timeline.refetch()} />}
          <ErrorNotice
            error={query.isFetchNextPageError || query.isFetchPreviousPageError ? null : query.error}
            retry={() => void query.refetch()}
          />
          {query.isPending && <Loading />}
          {!query.isPending && !query.isError && !photos.length && (
            <EmptyState title={t('emptyPhotos')} description={t('emptyPhotosHint')}>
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
            </EmptyState>
          )}
        </div>
        <div ref={previous} data-slot="previous-photos" className="relative min-h-px">
          {query.isFetchingPreviousPage && (
            <div className="absolute inset-x-0 top-0 z-10 bg-background/90"><Loading /></div>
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
      {showTimeline && (
        <PhotoTimeline
          key={listScope}
          entries={entries}
          total={total}
          gallery={gallery}
          pendingOffset={pendingJump}
          orderLabel={t(state.orderBy)}
          onJump={jumpTo}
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
