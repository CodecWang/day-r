import { AnimatePresence, useMotionValue, usePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { useCompactLayout } from '@/hooks/use-responsive-layout';
import { useShortcut } from '@/hooks/use-shortcut';
import { thumbnailUrl } from '@/lib/api/photos';
import { isPlainKey } from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { PhotoDto } from '@day-r/dto';

import { ErrorNotice } from '../feedback';
import type { PaginationQuery } from '../infinite-scroll';
import { SectionSkeleton } from '../loading';
import { ResponsiveSidePanel } from '../responsive-side-panel';
import { useSession } from '../session';
import { ShortcutHelp } from '../shell/shortcut-help';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { PortalScope } from '../ui/portal-scope';
import {
  PhotoViewerImage,
  type ImageBounds,
  type ImageOrigin,
  type ViewerFrame,
} from './photo-viewer-image';
import { PhotoViewerLoading, PreviewStatus } from './photo-viewer-loading';
import { useViewerActions } from './use-viewer-actions';
import { useViewerControls } from './use-viewer-controls';
import { useViewerData } from './use-viewer-data';
import { useViewerNavigation } from './use-viewer-navigation';
import { useViewerReturn } from './use-viewer-return';
import { ViewerErrors } from './viewer-errors';
import { ViewerCounter, ViewerNavigation } from './viewer-navigation';
import { ViewerToolbar } from './viewer-toolbar';

import styles from './photo-viewer.module.css';

const PhotoDetails = dynamic(() => import('./photo-details'), {
  loading: () => <SectionSkeleton />,
});

export function PhotoViewer({
  id,
  albumId,
  coverId,
  ids,
  photos,
  onNavigate,
  onClose,
  origin,
  getSource,
  onDisplayChange,
  offsets,
  total,
  pagination,
  previewTrigger,
  selection,
  picking,
}: {
  id: string;
  albumId?: string;
  coverId?: string | null;
  ids: string[];
  photos: PhotoDto[];
  onNavigate: (id: string) => void;
  onClose: () => void;
  origin: ImageOrigin | null;
  getSource: (id: string, scroll?: boolean) => ImageOrigin | null;
  onDisplayChange: (id: string | null) => void;
  offsets?: ReadonlyMap<string, number>;
  total: number | undefined;
  pagination?: PaginationQuery;
  previewTrigger?: HTMLButtonElement;
  picking?: {
    selecting: boolean;
    selectedIds: ReadonlySet<string>;
    onSelect: (photo: PhotoDto) => void;
    onTrashed: (id: string) => void;
  };
  selection?: {
    selectedTotal?: number;
    trash?: boolean;
    selectedIds: ReadonlySet<string>;
    onSelect: (photo: PhotoDto) => void;
  };
}) {
  const t = useTranslations();

  const { user } = useSession();
  const canEdit = !selection && user.role !== 'VIEWER';
  const trash = !!selection?.trash;
  const material = useAppStore((state) => state.material);
  const setViewerActive = useAppStore((state) => state.setViewerActive);
  useLayoutEffect(() => {
    setViewerActive(true);
    return () => setViewerActive(false);
  }, [setViewerActive]);
  const compact = useCompactLayout();
  const [viewer, setViewer] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    // Keep the same live notices inside the modal's focus trap, including in fullscreen.
    const host = document.querySelector('[data-toast-host]');
    const parent = host?.parentNode;
    if (!viewer || !host || !parent) return;
    const next = host.nextSibling;
    viewer.append(host);
    return () => {
      parent.insertBefore(host, next?.parentNode === parent ? next : null);
    };
  }, [viewer]);
  const [zoom, setZoom] = useState<{ id: string; mode: 'actual' | 'pinch' } | null>(null);
  if (zoom && zoom.id !== id) setZoom(null);
  const zoomed = zoom?.id === id;
  const backdrop = useMotionValue(1);
  const picker = selection ?? picking;
  const showSelection = !!selection || !!picking?.selecting;
  const selectionCount = showSelection && picker && (
    <output
      className={cn(
        'glass px-3 py-1.5 text-xs whitespace-nowrap tabular-nums',
        compact ? styles.chrome : 'ms-2 me-auto',
      )}
    >
      {t('selectedCount', { count: selection?.selectedTotal ?? picker.selectedIds.size })}
    </output>
  );
  const reduced = useReducedMotion();
  const [frame, setFrame] = useState<ViewerFrame | null>(() =>
    origin?.thumbnail ? { id, base: origin.thumbnail, direction: 0, origin } : null,
  );
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [bounds, setBounds] = useState<ImageBounds | null>(null);
  // Only a mounted image needs manual exit coordination. Motion owns the backdrop exit.
  const [present, safeToRemove] = usePresence(!!frame && !!bounds);
  const [transitioning, setTransitioning] = useState(false);
  const [opening, setOpening] = useState(!!frame?.origin && !reduced);
  const finishClose = () => {
    onDisplayChange(null);
    safeToRemove?.();
  };
  const displayedId = frame?.id ?? id;
  const controls = useViewerControls(viewer, present, showSelection, trash, displayedId);
  const {
    controlsHidden,
    wakeHeader,
    showDetails,
    changeDetails,
    detailsDesktop,
    detailsTriggerRef,
    detailsId,
    fullscreenRoot,
    fullscreenShortcut,
    setTagTrigger,
    tagTrigger,
  } = controls;
  const actions = useViewerActions(id, displayedId);
  const { attributesPending, cancelRatingTimer } = actions;
  const navigateTo = useCallback(
    (target: string) => {
      cancelRatingTimer();
      onNavigate(target);
    },
    [cancelRatingTimer, onNavigate],
  );
  const navigation = useViewerNavigation({
    id,
    ids,
    frameId: frame?.id,
    present,
    transitioning,
    viewer,
    pagination,
    getSource,
    onNavigate: navigateTo,
    onClose,
    onTrashed: picking?.onTrashed,
  });
  const {
    requestedIndex,
    previous,
    next,
    canLoadNext,
    isFetchingNextPage,
    retryNextPage,
    nextPageError,
    onLoadNextPage,
    close,
    navigate,
    goTo,
    trashed,
  } = navigation;
  const data = useViewerData({
    id,
    frameId: frame?.id,
    photos,
    trash,
    present,
    stage,
    zoomed,
    navigation,
  });
  const { query, metadataQuery, listedPhoto, imageQuery, animation, candidate, neighborImage } =
    data;
  const [playback, setPlayback] = useState<{ id: string; playing: boolean }>();
  if (playback && playback.id !== id) setPlayback(undefined);
  const playing = !!animation && (playback?.playing ?? !reduced);
  const photoOffset = offsets ? offsets.get(displayedId) : ids.indexOf(displayedId);
  const loading =
    present &&
    ((canLoadNext && isFetchingNextPage) ||
      (!trash && query.isPending && !showDetails) ||
      (imageQuery.isPending && !metadataQuery.isError));
  const actionsDisabled = !present || displayedId !== id || (!frame && loading);
  const checked = picker?.selectedIds.has(displayedId);
  const toggleSelection = () => {
    if (!picker || actionsDisabled || !listedPhoto || !frame) return;
    wakeHeader();
    actions.hideRating();
    picker.onSelect(listedPhoto);
  };
  const dismiss = () => {
    if (showDetails) {
      changeDetails(false);
      detailsTriggerRef.current?.focus({ preventScroll: true });
    } else close();
  };
  const decoded = imageQuery.data;
  // Keep the last decoded frame visible until the requested image is ready.
  if (present && decoded?.id === id) {
    if (frame?.id === id && frame.large !== decoded) {
      setFrame({ ...frame, large: decoded });
    } else if (frame?.id !== id && !transitioning) {
      setTransitioning(!!frame);
      const from = frame ? ids.indexOf(frame.id) : -1;
      const direction =
        trashed && frame?.id === trashed.id
          ? requestedIndex < trashed.index
            ? -1
            : 1
          : Math.sign(requestedIndex - from);
      setFrame({
        id,
        base: decoded,
        large: decoded,
        direction: frame ? direction : 0,
        origin: null,
      });
    }
  }

  useLayoutEffect(() => {
    if (!stage) return;
    const measure = () => {
      const rect = stage.getBoundingClientRect();
      setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stage]);

  const closingOrigin = useViewerReturn({ frame, present, getSource, onDisplayChange });
  const swipe = (direction: number, offset: number) => {
    const target = neighborImage(direction);
    if (!target || !bounds || reduced || !offset) {
      navigate(direction);
      return false;
    }
    goTo(target.id);
    setTransitioning(true);
    setFrame({
      id: target.id,
      base: target,
      large: target,
      origin: null,
      direction,
      slide: { offset, width: bounds.width },
    });
    return true;
  };

  const photo = query.data;
  const zoomShortcut = useShortcut(
    'viewer',
    'z',
    () => {
      setZoom(zoomed ? null : { id, mode: 'actual' });
      return true;
    },
    () => !actionsDisabled && !!frame && !!candidate,
  );
  const tagShortcut = useShortcut(
    'viewer',
    't',
    controls.openTags,
    () =>
      canEdit && !actionsDisabled && !query.isError && !attributesPending && !tagTrigger?.disabled,
  );
  const ratingShortcut = useShortcut(
    'viewer',
    '0 1 2 3 4 5',
    (key) => {
      if (!photo) return false;
      const rating = key === '0' ? null : Number(key);
      actions.rate(rating, photo.rating);
      return true;
    },
    () => !selection && !actionsDisabled && !!photo && !attributesPending,
  );
  const viewerKeys = [fullscreenShortcut, zoomShortcut, ...(selection ? [] : [ratingShortcut])]
    .map((shortcut) => shortcut['aria-keyshortcuts'])
    .filter(Boolean)
    .join(' ');
  const basicPreviewOnly =
    frame?.id === id &&
    !loading &&
    !imageQuery.isError &&
    candidate?.type === 'sm' &&
    photo?.thumbnails.length === 1 &&
    photo.thumbnails[0].type === 'sm' &&
    Math.max(photo.width ?? 0, photo.height ?? 0) > Math.max(candidate.width, candidate.height);
  const content = (
    <PortalScope data-viewer-root="" className="dark text-foreground" data-material={material}>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) dismiss();
        }}
      >
        <DialogContent
          ref={setViewer}
          data-shortcut-viewer=""
          aria-keyshortcuts={
            [viewerKeys, picker && 'Space', ids.length > 1 && 'Home End']
              .filter(Boolean)
              .join(' ') || undefined
          }
          placement="fullscreen"
          showCloseButton={false}
          animated={false}
          overlayClassName="bg-transparent backdrop-blur-none"
          className="block overflow-hidden bg-transparent transition-none"
          onInteractOutside={(event) => {
            // The shared toast host is inside the viewer DOM but outside Radix's React tree.
            if (event.target instanceof Element && event.target.closest('[data-toast-host]')) {
              event.preventDefault();
            }
          }}
          onEscapeKeyDown={(event) => {
            // The viewer's key handler owns dismissal, including the details-first rule.
            event.preventDefault();
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (previewTrigger) {
              const current = getSource(displayedId)?.tile.querySelector<HTMLButtonElement>(
                previewTrigger.hasAttribute('data-photo-action')
                  ? '[data-photo-action]'
                  : '[data-photo-preview]',
              );
              const target =
                current ??
                (previewTrigger.isConnected
                  ? previewTrigger
                  : origin?.tile.querySelector<HTMLButtonElement>('[data-photo-action]'));
              target?.focus({ preventScroll: true });
              return;
            }
            getSource(displayedId)
              ?.tile.querySelector<HTMLButtonElement>('[data-photo-action]')
              ?.focus({ preventScroll: true });
          }}
          onKeyDown={(event) => {
            if (!present) return;
            if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target))
              return;
            // Let an open popover handle Escape before the viewer.
            if (event.key === 'Escape') {
              if (fullscreenRoot && document.fullscreenElement === fullscreenRoot) return;
              if (
                event.target instanceof Element &&
                event.target.closest('[aria-haspopup][aria-expanded="true"]')
              ) {
                return;
              }
              event.preventDefault();
              if (!event.repeat) dismiss();
              return;
            }
            if (event.defaultPrevented || !isPlainKey(event.nativeEvent)) return;
            if (
              event.target instanceof HTMLElement &&
              (event.target.matches('input,textarea,select') || event.target.isContentEditable)
            )
              return;
            const onCanvas =
              event.target === event.currentTarget ||
              (event.target instanceof Element &&
                event.target.closest('[data-slot="viewer-navigation"]'));
            if (picker && event.key === ' ' && onCanvas) {
              event.preventDefault();
              if (!event.repeat) toggleSelection();
              return;
            }
            if (
              (event.key === 'Home' || event.key === 'End') &&
              ids.length > 1 &&
              requestedIndex >= 0 &&
              onCanvas
            ) {
              event.preventDefault();
              const target = ids[event.key === 'Home' ? 0 : ids.length - 1];
              navigation.goToBoundary(target);
              return;
            }
            if (event.key === 'ArrowLeft' && previous) {
              event.preventDefault();
              navigate(-1);
            }
            if (event.key === 'ArrowRight' && (next || canLoadNext)) {
              event.preventDefault();
              navigate(1);
            }
          }}
        >
          <DialogTitle className="sr-only">{t('details')}</DialogTitle>
          <DialogDescription className="sr-only" aria-live="polite" aria-atomic="true">
            {t('photoLabel', { id: displayedId })}
          </DialogDescription>
          <ShortcutHelp
            viewer={{
              previous: !!previous,
              next: !!next || canLoadNext,
              details: showDetails,
              selecting: !!picker && !!listedPhoto,
              bounds: ids.length > 1 && requestedIndex >= 0,
            }}
          />
          <m.div
            data-viewer-backdrop=""
            className="absolute inset-0 bg-background"
            style={{ opacity: backdrop }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
          />
          <div className="absolute inset-0 flex">
            <div
              data-slot="viewer-canvas"
              data-zoomed={zoomed}
              data-controls-hidden={controlsHidden}
              className={`${styles.canvas} relative min-w-0 flex-1`}
            >
              <div
                ref={setStage}
                data-slot="viewer-stage"
                className="@container-size absolute inset-0 overflow-clip"
              >
                <AnimatePresence
                  initial={!!origin}
                  custom={frame}
                  onExitComplete={() => setTransitioning(false)}
                >
                  {frame && bounds && (
                    <PhotoViewerImage
                      key={frame.id}
                      frame={frame}
                      animationSrc={
                        present && frame.id === id && animation && playing
                          ? thumbnailUrl(id, animation, trash)
                          : undefined
                      }
                      bounds={bounds}
                      zoomMode={
                        zoom?.id === id && (zoom.mode === 'pinch' || decoded?.id === id)
                          ? zoom.mode
                          : 'fit'
                      }
                      onPinch={(active) => setZoom(active ? { id, mode: 'pinch' } : null)}
                      onSwipe={swipe}
                      neighborImage={neighborImage}
                      onTap={controls.toggleControls}
                      onClose={close}
                      backdrop={backdrop}
                      canPrevious={!!previous}
                      canNext={!!next || (canLoadNext && !isFetchingNextPage)}
                      interactive={present && frame.id === id && !transitioning}
                      closingOrigin={closingOrigin}
                      onFitted={() => setOpening(false)}
                      onExitComplete={finishClose}
                    />
                  )}
                </AnimatePresence>
              </div>
              <ViewerToolbar
                controls={controls}
                actions={actions}
                navigation={navigation}
                displayedId={displayedId}
                albumId={albumId}
                coverId={coverId}
                present={present}
                canEdit={canEdit}
                restricted={!!selection}
                trash={trash}
                actionsDisabled={actionsDisabled}
                downloadBlocked={opening || transitioning}
                photo={photo}
                selection={{
                  visible: showSelection,
                  compact,
                  count: selectionCount,
                  picking: !!picking,
                  checked,
                  enabled: !!listedPhoto && !!frame,
                  toggle: () => {
                    toggleSelection();
                    if (picking && checked && picking.selectedIds.size === 1)
                      viewer?.focus({ preventScroll: true });
                  },
                }}
                playback={
                  animation
                    ? { playing, toggle: () => setPlayback({ id, playing: !playing }) }
                    : undefined
                }
              />
              <m.div
                className="pointer-events-none absolute inset-0"
                animate={{ opacity: present ? 1 : 0 }}
                transition={{ duration: reduced ? 0 : 0.15 }}
              >
                <div className="absolute inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-2 [anchor-name:--toast-anchor,--toast-center]">
                  {retryNextPage && (
                    <div className="pointer-events-auto w-full max-w-xl px-4">
                      <ErrorNotice error={nextPageError} retry={onLoadNextPage} />
                    </div>
                  )}
                  {loading && <PhotoViewerLoading />}
                  {basicPreviewOnly && <PreviewStatus />}
                  <div className="flex items-center justify-center gap-2">
                    {compact && selectionCount}
                    <ViewerCounter
                      actions={actions}
                      photoOffset={photoOffset}
                      total={total}
                      displayedId={displayedId}
                    />
                  </div>
                </div>
                <ViewerNavigation
                  navigation={navigation}
                  present={present}
                  controlsHidden={controlsHidden}
                />
                <ViewerErrors
                  controls={controls}
                  actions={actions}
                  data={data}
                  id={id}
                  displayedId={displayedId}
                  actionsDisabled={actionsDisabled}
                />
              </m.div>
            </div>
            <ResponsiveSidePanel
              open={showDetails && present}
              desktop={detailsDesktop}
              animateOnMount={!viewer}
              onClose={() => changeDetails(false)}
              trigger={detailsTriggerRef}
              id={detailsId}
              title={t('details')}
              inactive={!present}
              slot="photo-details-panel"
            >
              {query.isPending && <SectionSkeleton />}
              {query.error && (
                <ErrorNotice error={query.error} retry={() => void query.refetch()} />
              )}
              {photo && (
                <PhotoDetails
                  photo={photo}
                  restricted={!!selection}
                  canNavigate={!showSelection}
                  canDeleteCopies={
                    canEdit && user.role === 'OWNER' && (user.systemAdmin || !!user.managed)
                  }
                  actionsDisabled={actionsDisabled}
                  tagTriggerProps={{ ref: setTagTrigger, ...tagShortcut }}
                />
              )}
            </ResponsiveSidePanel>
          </div>
        </DialogContent>
      </Dialog>
    </PortalScope>
  );
  // The picker's animated panel clips fixed descendants; keep the preview above it.
  return previewTrigger ? createPortal(content, document.body) : content;
}
