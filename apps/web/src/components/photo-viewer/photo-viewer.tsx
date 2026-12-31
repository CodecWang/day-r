import { useIsMutating, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  Download,
  Ellipsis,
  Heart,
  ImageIcon,
  Info,
  Play,
  RotateCw,
  Square,
  Star,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, useMotionValue, usePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useFormatter, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { usePhotoAttributesMutation } from '@/hooks/use-library';
import { usePreviewBounds, usePreviewCandidate } from '@/hooks/use-preview-candidate';
import { useCompactLayout, useExpandedLayout } from '@/hooks/use-responsive-layout';
import { useButtonShortcut, useShortcut } from '@/hooks/use-shortcut';
import { viewerImageOptions } from '@/hooks/use-viewer-image';
import { api, thumbnailUrl } from '@/lib/api';
import { errorKey } from '@/lib/error-message';
import { selectPreview } from '@/lib/photo-previews';
import { DELETE_SHORTCUTS, DOWNLOAD_SHORTCUT, isPlainKey } from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { PhotoDto, Rating } from '@day-r/dto';

import { AddToAlbumDialog, useAlbumCover } from '../albums/album-dialogs';
import { ConfirmDialog } from '../confirm-dialog';
import { ErrorNotice, MediaError } from '../feedback';
import { IconButton } from '../icon-button';
import type { PaginationQuery } from '../infinite-scroll';
import { ActionIcon, SectionSkeleton } from '../loading';
import { usePhotoDownload } from '../photo-download';
import { prepareReturningPhoto } from '../photo-image';
import { ResponsiveSidePanel } from '../responsive-side-panel';
import { useSession } from '../session';
import { ShortcutHelp } from '../shell/shortcut-help';
import { ActionToolbar } from '../ui/action-toolbar';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { PortalScope } from '../ui/portal-scope';
import {
  PhotoViewerImage,
  type ImageBounds,
  type ImageOrigin,
  type ViewerFrame,
} from './photo-viewer-image';
import { PhotoViewerLoading, PreviewStatus } from './photo-viewer-loading';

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
  const format = useFormatter();
  const { user } = useSession();
  const canEdit = !selection && user.role !== 'VIEWER';
  const cover = useAlbumCover();
  const trash = !!selection?.trash;
  const hasNextPage = pagination?.hasNextPage ?? false;
  const isFetchingNextPage = pagination?.isFetchingNextPage ?? false;
  const nextPageError = pagination?.isFetchNextPageError ? pagination.error : null;
  const onLoadNextPage = () => void pagination?.fetchNextPage({ cancelRefetch: false });
  const material = useAppStore((state) => state.material);
  const setViewerActive = useAppStore((state) => state.setViewerActive);
  useLayoutEffect(() => {
    setViewerActive(true);
    return () => setViewerActive(false);
  }, [setViewerActive]);
  const compact = useCompactLayout();
  const detailsDesktop = useExpandedLayout();
  const [showDetails, setShowDetails] = useState(
    () => !trash && detailsDesktop && useAppStore.getState().showPhotoDetails,
  );
  const changeDetails = (open: boolean) => {
    setShowDetails(open);
    if (detailsDesktop) useAppStore.getState().setPreferences({ showPhotoDetails: open });
  };
  const detailsId = useId();
  const [viewer, setViewer] = useState<HTMLDivElement | null>(null);
  const [fullscreenError, setFullscreenError] = useState<Error | null>(null);
  const [zoom, setZoom] = useState<{ id: string; mode: 'actual' | 'pinch' } | null>(null);
  if (zoom && zoom.id !== id) setZoom(null);
  const zoomed = zoom?.id === id;
  const backdrop = useMotionValue(1);
  const [controlsHidden, setControlsHidden] = useState(false);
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
  const [idle, setIdle] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scheduleHeaderHide = useCallback(() => {
    clearTimeout(idleTimerRef.current);
    if (!showSelection) idleTimerRef.current = setTimeout(() => setIdle(true), 3000);
  }, [showSelection]);
  const wakeHeader = useCallback(() => {
    setControlsHidden(false);
    setIdle(false);
    scheduleHeaderHide();
  }, [scheduleHeaderHide]);
  const back = useButtonShortcut('viewer', 'b');
  const { ref: detailsTriggerRef, ...detailsShortcut } = useButtonShortcut(
    'viewer',
    'i',
    wakeHeader,
  );
  const deleteShortcut = useButtonShortcut('viewer', DELETE_SHORTCUTS, wakeHeader);
  const downloadShortcut = useButtonShortcut('viewer', DOWNLOAD_SHORTCUT, wakeHeader);
  const download = usePhotoDownload();
  const albumShortcut = useButtonShortcut('viewer', 'a', wakeHeader);
  const favoriteShortcut = useButtonShortcut('viewer', 'h', wakeHeader);
  const [tagTrigger, setTagTrigger] = useState<HTMLButtonElement | null>(null);
  const pendingTagsRef = useRef<string | null>(null);
  const reduced = useReducedMotion();
  const client = useQueryClient();
  const requestedRef = useRef(id);
  const navigatedRef = useRef(false);
  const [frame, setFrame] = useState<ViewerFrame | null>(() =>
    origin?.thumbnail ? { id, base: origin.thumbnail, direction: 0, origin } : null,
  );
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [bounds, setBounds] = useState<ImageBounds | null>(null);
  // Only a mounted image needs manual exit coordination. Motion owns the backdrop exit.
  const [present, safeToRemove] = usePresence(!!frame && !!bounds);
  const [closingOrigin, setClosingOrigin] = useState<ImageOrigin | null | undefined>();
  const closeRequestedRef = useRef(false);
  const pendingNextRef = useRef(false);
  const [transitioning, setTransitioning] = useState(false);
  const [opening, setOpening] = useState(!!frame?.origin && !reduced);
  const finishClose = () => {
    onDisplayChange(null);
    safeToRemove?.();
  };
  const displayedId = frame?.id ?? id;
  const trashedRef = useRef<{ id: string; index: number } | null>(null);
  const [trashed, setTrashed] = useState<{ id: string; index: number } | null>(null);
  async function moveToTrash() {
    const result = await api.deletePhotos([displayedId]);
    picking?.onTrashed(displayedId);
    // The library refresh runs before the confirmation and viewer finish closing.
    trashedRef.current = { id: displayedId, index: ids.indexOf(displayedId) };
    pendingNextRef.current = false;
    await client.cancelQueries({ queryKey: ['photo', displayedId] });
    return result;
  }
  const ratingMutation = usePhotoAttributesMutation();
  const favoriteMutation = usePhotoAttributesMutation();
  const attributesPending = useIsMutating({ mutationKey: ['photo-attributes'] }) > 0;
  const [ratingFeedback, setRatingFeedback] = useState<{
    photoId: string;
    rating: Rating;
    visible: boolean;
  } | null>(null);
  const ratingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (ratingFeedback && ratingFeedback.photoId !== id) setRatingFeedback(null);
  useEffect(() => () => clearTimeout(ratingTimerRef.current), []);
  const activeRatingFeedback =
    ratingFeedback && ratingFeedback.photoId === id && displayedId === id && !ratingMutation.isError
      ? ratingFeedback
      : null;
  const viewport = usePreviewBounds(stage);
  const listedPhoto = photos.find((photo) => photo.photoId === id);
  const metadataQuery = useQuery({
    queryKey: [trash ? 'trash-photo' : 'photo', id],
    queryFn: ({ signal }) => api.photo(id, signal),
    enabled: () => !trash && present && !listedPhoto && trashedRef.current?.id !== id,
  });
  const metadata = listedPhoto ?? metadataQuery.data;
  const [playback, setPlayback] = useState<{ id: string; playing: boolean }>();
  if (playback && playback.id !== id) setPlayback(undefined);
  const animation = metadata?.animation;
  const playing = !!animation && (playback?.playing ?? !reduced);
  const { candidate, commit } = usePreviewCandidate(
    id,
    metadata?.thumbnails ?? [],
    viewport,
    zoomed ? 'largest' : 'contain',
  );
  const imageQuery = useQuery({
    ...viewerImageOptions(id, candidate, trash),
    enabled: () =>
      present &&
      trashedRef.current?.id !== id &&
      !!metadata &&
      viewport.width > 0 &&
      viewport.height > 0,
  });
  useEffect(() => {
    if (imageQuery.data) commit();
  }, [imageQuery.data, commit]);
  const query = useQuery({
    queryKey: [trash ? 'trash-photo' : 'photo', displayedId],
    queryFn: ({ signal }) => api.photo(displayedId, signal),
    enabled: () => !trash && present && trashedRef.current?.id !== displayedId,
  });
  const photoOffset = offsets ? offsets.get(displayedId) : ids.indexOf(displayedId);
  const requestedIndex = ids.indexOf(id);
  const previous = requestedIndex > 0 ? ids[requestedIndex - 1] : undefined;
  const next = requestedIndex >= 0 ? ids[requestedIndex + 1] : undefined;
  const canLoadNext = requestedIndex >= 0 && !next && hasNextPage;
  const retryNextPage = canLoadNext && !!nextPageError;
  const loading =
    present &&
    ((canLoadNext && isFetchingNextPage) ||
      (!trash && query.isPending && !showDetails) ||
      (imageQuery.isPending && !metadataQuery.isError));
  const actionsDisabled = !present || displayedId !== id || (!frame && loading);
  const downloadError = download.errorPhotoId === id && !actionsDisabled ? download.error : null;
  const checked = picker?.selectedIds.has(displayedId);
  const toggleSelection = () => {
    if (!picker || actionsDisabled || !listedPhoto || !frame) return;
    wakeHeader();
    setRatingFeedback(null);
    picker.onSelect(listedPhoto);
  };
  const close = useCallback(() => {
    if (!present || closeRequestedRef.current) return;
    closeRequestedRef.current = true;
    onClose();
  }, [present, onClose]);
  const dismiss = () => {
    if (showDetails) {
      changeDetails(false);
      detailsTriggerRef.current?.focus({ preventScroll: true });
    } else close();
  };
  const goTo = useCallback(
    (target: string) => {
      navigatedRef.current = true;
      pendingNextRef.current = false;
      clearTimeout(ratingTimerRef.current);
      requestedRef.current = target;
      onNavigate(target);
    },
    [onNavigate],
  );
  useEffect(() => {
    if (!present || closeRequestedRef.current || trashed?.id !== id || requestedRef.current !== id)
      return;
    // Refetching fills the deleted slot with the next photo, including across pages.
    const index = ids.indexOf(id);
    const target =
      index >= 0
        ? (ids[index + 1] ?? ids[index - 1])
        : (ids[trashed.index] ?? ids[trashed.index - 1]);
    if (target) {
      viewer?.focus({ preventScroll: true });
      goTo(target);
    } else close();
  }, [trashed, present, id, ids, viewer, goTo, close]);
  const navigate = (direction: number) => {
    if (!present) return;
    const position = ids.indexOf(requestedRef.current);
    const target = position >= 0 ? ids[position + direction] : undefined;
    if (target) {
      goTo(target);
    } else if (direction > 0 && position >= 0 && hasNextPage) {
      pendingNextRef.current = true;
      if (!isFetchingNextPage) onLoadNextPage();
    }
  };

  useEffect(() => {
    requestedRef.current = id;
    pendingNextRef.current = false;
  }, [id]);

  useEffect(() => {
    if (!pendingNextRef.current) return;
    if (!present || closeRequestedRef.current) {
      pendingNextRef.current = false;
      return;
    }
    const position = ids.indexOf(requestedRef.current);
    const target = position >= 0 ? ids[position + 1] : undefined;
    if (target) {
      goTo(target);
    } else if (!hasNextPage && !isFetchingNextPage) {
      pendingNextRef.current = false;
    }
  }, [ids, hasNextPage, isFetchingNextPage, goTo, present]);

  useEffect(() => {
    if (present) closeRequestedRef.current = false;
  }, [present]);

  useEffect(() => {
    if (!present || !viewer) return;
    scheduleHeaderHide();
    const events = ['pointermove', 'pointerdown'] as const;
    const wakePointer = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') wakeHeader();
    };
    for (const event of events) viewer.addEventListener(event, wakePointer);
    return () => {
      clearTimeout(idleTimerRef.current);
      for (const event of events) viewer.removeEventListener(event, wakePointer);
    };
  }, [present, viewer, scheduleHeaderHide, wakeHeader]);

  if (present && closingOrigin !== undefined) setClosingOrigin(undefined);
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

  const fetchNextPage = pagination?.fetchNextPage;
  const nearEnd = requestedIndex >= 0 && ids.length - requestedIndex <= 4;
  useEffect(() => {
    if (!present || transitioning || frame?.id !== id || !navigatedRef.current) return;
    const timer = window.setTimeout(() => {
      getSource(id, true);
      if (nearEnd && hasNextPage && !pagination?.isFetching && !pagination?.error) {
        void fetchNextPage?.({ cancelRefetch: false });
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [
    present,
    transitioning,
    frame?.id,
    id,
    ids.length,
    getSource,
    nearEnd,
    hasNextPage,
    pagination?.isFetching,
    pagination?.error,
    fetchNextPage,
  ]);

  const returningImage = frame?.large ?? frame?.base;
  useLayoutEffect(() => {
    if (present || !returningImage) return;
    let observer: ResizeObserver | undefined;
    const measure = () => {
      const source = getSource(displayedId, true);
      if (!source?.tile.isConnected) {
        onDisplayChange(null);
        setClosingOrigin(null);
        return;
      }
      const { x, y, width, height } = source.bounds;
      const centerX = x + width / 2;
      const centerY = y + height / 2;
      if (
        width <= 0 ||
        height <= 0 ||
        centerX < 0 ||
        centerX >= window.innerWidth ||
        centerY < 0 ||
        centerY >= window.innerHeight
      ) {
        onDisplayChange(null);
        setClosingOrigin(null);
        return;
      }
      if (!source.thumbnail) prepareReturningPhoto(source.tile, returningImage.src);
      setClosingOrigin(source);
      // A page already in flight can replace the destination tile during the morph.
      const gallery = source.tile.closest('[data-slot="photo-gallery"], [data-photo-scroll] > div');
      if (gallery && !observer) {
        observer = new ResizeObserver(measure);
        observer.observe(gallery);
      }
    };
    // History restoration can move the tile after measurement without resizing the gallery.
    window.addEventListener('scroll', measure, { passive: true });
    const request = requestAnimationFrame(measure);
    return () => {
      window.removeEventListener('scroll', measure);
      cancelAnimationFrame(request);
      observer?.disconnect();
    };
  }, [present, displayedId, getSource, returningImage, onDisplayChange]);

  useLayoutEffect(() => {
    onDisplayChange(frame?.id ?? null);
  }, [frame?.id, onDisplayChange]);

  useEffect(
    () => () => {
      onDisplayChange(null);
      void client.cancelQueries({ queryKey: ['viewer-image'] });
      client.removeQueries({ queryKey: ['viewer-image'] });
    },
    [client, onDisplayChange],
  );

  useEffect(() => {
    if (!present) return;
    const keep = new Set([id, previous, next, frame?.id]);
    const obsolete = {
      predicate: (entry: { queryKey: readonly unknown[] }) =>
        entry.queryKey[0] === 'viewer-image' && !keep.has(String(entry.queryKey[1])),
    };
    void client.cancelQueries(obsolete);
    client.removeQueries(obsolete);
  }, [id, previous, next, frame?.id, present, client]);

  const neighbors = present ? [previous, next].filter((item) => item !== undefined) : [];
  const details = useQueries({
    queries: trash
      ? []
      : neighbors.map((neighbor) => ({
          queryKey: ['photo', neighbor],
          queryFn: ({ signal }) => api.photo(neighbor, signal),
          staleTime: 30_000,
        })),
  });
  const previews = useQueries({
    queries: neighbors.map((neighbor, index) => {
      const photo = photos.find((item) => item.photoId === neighbor) ?? details[index]?.data;
      const thumbnail =
        photo && viewport.width && viewport.height
          ? selectPreview(photo.thumbnails, viewport, 'contain')
          : undefined;
      return { ...viewerImageOptions(neighbor, thumbnail, trash), enabled: !!thumbnail };
    }),
  });
  const neighborImage = (direction: number) =>
    previews.find(({ data }) => data?.id === (direction < 0 ? previous : next))?.data;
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
  // Fullscreen the portal root so nested dialogs stay visible and unmount releases fullscreen.
  const fullscreenRoot = viewer?.closest<HTMLElement>('[data-viewer-root]');
  const toggleFullscreen = () => {
    if (!fullscreenRoot) return false;
    setFullscreenError(null);
    const change =
      document.fullscreenElement === fullscreenRoot
        ? document.exitFullscreen()
        : fullscreenRoot.requestFullscreen();
    change.catch((error: Error) => setFullscreenError(error));
    return true;
  };
  const fullscreenShortcut = useShortcut(
    'viewer',
    'f',
    toggleFullscreen,
    () =>
      present &&
      !!fullscreenRoot &&
      document.fullscreenEnabled &&
      (!document.fullscreenElement || document.fullscreenElement === fullscreenRoot),
  );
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
    () => {
      wakeHeader();
      if (showDetails && tagTrigger) tagTrigger.click();
      else {
        pendingTagsRef.current = displayedId;
        setShowDetails(true);
      }
      return true;
    },
    () =>
      canEdit && !actionsDisabled && !query.isError && !attributesPending && !tagTrigger?.disabled,
  );
  useEffect(() => {
    if (!showDetails || pendingTagsRef.current !== displayedId) pendingTagsRef.current = null;
    if (!pendingTagsRef.current || !tagTrigger) return;
    pendingTagsRef.current = null;
    tagTrigger.click();
  }, [showDetails, displayedId, tagTrigger]);
  const ratingShortcut = useShortcut(
    'viewer',
    '0 1 2 3 4 5',
    (key) => {
      if (!photo) return false;
      const rating = key === '0' ? null : Number(key);
      setRatingFeedback({ photoId: displayedId, rating, visible: true });
      clearTimeout(ratingTimerRef.current);
      ratingTimerRef.current = setTimeout(() => {
        setRatingFeedback((current) =>
          current && !reduced ? { ...current, visible: false } : null,
        );
      }, 1500);
      if (photo.rating === rating) return true;
      ratingMutation.mutate(
        { photoId: displayedId, body: { rating } },
        { onError: () => setRatingFeedback(null) },
      );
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
              if (target !== requestedRef.current) goTo(target);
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
                      onTap={() => setControlsHidden((hidden) => !hidden)}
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
              <m.div
                className="pointer-events-none absolute inset-x-0 top-0 z-30"
                initial={{ opacity: 0 }}
                animate={{ opacity: present ? 1 : 0 }}
                transition={{ duration: reduced ? 0 : 0.15 }}
              >
                <header
                  data-slot="viewer-header"
                  data-idle={!showSelection && idle}
                  className={`${styles.chrome} ${styles.header} flex items-center justify-between bg-linear-to-b from-background/50 to-transparent`}
                >
                  <IconButton
                    label={t('back')}
                    {...back}
                    className="glass"
                    onClick={close}
                    disabled={!present}
                  >
                    <ArrowLeft />
                  </IconButton>
                  {!compact && selectionCount}
                  <ActionToolbar
                    disabled={actionsDisabled}
                    className={cn(picking && 'min-w-0 max-sm:gap-0 max-sm:[&_button]:shrink')}
                  >
                    {showSelection && (
                      <m.div
                        initial={reduced ? false : { width: 0, opacity: 0, overflow: 'hidden' }}
                        animate={{
                          width: 'auto',
                          opacity: 1,
                          transitionEnd: { overflow: 'visible' },
                        }}
                        transition={{ duration: 0.15, ease: 'easeOut' }}
                      >
                        <IconButton
                          label={t(checked ? 'photoSelected' : 'select')}
                          variant={checked ? 'secondary' : 'ghost'}
                          size={compact ? 'icon' : 'default'}
                          aria-pressed={checked}
                          aria-keyshortcuts="Space"
                          disabled={!listedPhoto || !frame}
                          onClick={() => {
                            toggleSelection();
                            if (picking && checked && picking.selectedIds.size === 1)
                              viewer?.focus({ preventScroll: true });
                          }}
                        >
                          {checked ? <CircleCheck /> : <Circle />}
                          {!compact && (
                            <span className="grid">
                              <span
                                className={cn('col-start-1 row-start-1', checked && 'invisible')}
                              >
                                {t('select')}
                              </span>
                              <span
                                className={cn('col-start-1 row-start-1', !checked && 'invisible')}
                              >
                                {t('photoSelected')}
                              </span>
                            </span>
                          )}
                        </IconButton>
                      </m.div>
                    )}
                    {!selection && !trash && (
                      <IconButton
                        label={t(photo?.favorite ? 'favorites.remove' : 'favorites.add')}
                        {...favoriteShortcut}
                        className="[--bar-selected:transparent] hover:[--bar-selected:var(--bar-hover)]"
                        aria-pressed={!!photo?.favorite}
                        aria-busy={favoriteMutation.isPending}
                        disabled={!photo || attributesPending}
                        onClick={() =>
                          favoriteMutation.mutate({
                            photoId: displayedId,
                            body: { favorite: !photo?.favorite },
                          })
                        }
                      >
                        <Heart fill={photo?.favorite ? 'currentColor' : 'none'} />
                      </IconButton>
                    )}
                    {animation && (
                      <IconButton
                        label={t(playing ? 'stopAnimation' : 'playAnimation')}
                        onClick={() => setPlayback({ id, playing: !playing })}
                      >
                        {playing ? <Square /> : <Play />}
                      </IconButton>
                    )}
                    {canEdit && (
                      <AddToAlbumDialog
                        triggerProps={albumShortcut}
                        photoIds={[displayedId]}
                        onDone={() => undefined}
                        iconOnly
                        alignToolbar={detailsDesktop}
                      />
                    )}
                    {!selection && (
                      <IconButton
                        {...downloadShortcut}
                        label={t('downloads.original')}
                        disabled={opening || transitioning || download.isPending}
                        aria-busy={download.isPending}
                        onClick={() => download.start([displayedId])}
                      >
                        <ActionIcon busy={download.isPending} icon={Download} />
                      </IconButton>
                    )}
                    {canEdit && (
                      <ConfirmDialog
                        triggerProps={deleteShortcut}
                        label={t('trash.move')}
                        description={t('deletePhotosHint')}
                        action={moveToTrash}
                        onDone={() => setTrashed(trashedRef.current)}
                        icon={<Trash2 />}
                        iconOnly
                        alignToolbar={detailsDesktop}
                      />
                    )}
                    {!trash && (
                      <IconButton
                        ref={detailsTriggerRef}
                        {...detailsShortcut}
                        label={t(showDetails ? 'hideDetails' : 'details')}
                        variant={showDetails ? 'secondary' : 'ghost'}
                        aria-pressed={showDetails}
                        aria-expanded={showDetails}
                        aria-controls={showDetails ? detailsId : undefined}
                        onClick={() => changeDetails(!showDetails)}
                      >
                        <Info />
                      </IconButton>
                    )}
                    {canEdit && albumId && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconButton label={t('more')} aria-busy={cover.isPending}>
                            <ActionIcon busy={cover.isPending} icon={Ellipsis} />
                          </IconButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuGroup>
                            <DropdownMenuItem
                              disabled={
                                actionsDisabled || cover.isPending || coverId === displayedId
                              }
                              onSelect={() => cover.setCover(albumId, displayedId)}
                            >
                              <ImageIcon />
                              {t(coverId === displayedId ? 'currentCover' : 'cover')}
                            </DropdownMenuItem>
                          </DropdownMenuGroup>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </ActionToolbar>
                </header>
              </m.div>
              <m.div
                className="pointer-events-none absolute inset-0"
                animate={{ opacity: present ? 1 : 0 }}
                transition={{ duration: reduced ? 0 : 0.15 }}
              >
                <div className="absolute inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] flex flex-col items-center gap-2">
                  {retryNextPage && (
                    <div className="pointer-events-auto w-full max-w-xl px-4">
                      <ErrorNotice error={nextPageError} retry={onLoadNextPage} />
                    </div>
                  )}
                  {loading && <PhotoViewerLoading />}
                  {basicPreviewOnly && <PreviewStatus />}
                  <div className="flex items-center justify-center gap-2">
                    {compact && selectionCount}
                    {activeRatingFeedback ? (
                      <m.output
                        data-slot="viewer-rating"
                        data-rating={activeRatingFeedback.rating ?? 0}
                        data-visible={activeRatingFeedback.visible}
                        aria-busy={ratingMutation.isPending}
                        aria-hidden={!activeRatingFeedback.visible}
                        className="glass flex items-center gap-1 px-3 py-1.5"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: activeRatingFeedback.visible ? 1 : 0 }}
                        transition={{
                          duration: reduced ? 0 : activeRatingFeedback.visible ? 0.12 : 0.35,
                          ease: activeRatingFeedback.visible ? 'easeOut' : 'easeInOut',
                        }}
                        onAnimationComplete={() => {
                          if (!activeRatingFeedback.visible) {
                            setRatingFeedback((current) =>
                              current?.visible === false ? null : current,
                            );
                          }
                        }}
                      >
                        <span className="sr-only">
                          {activeRatingFeedback.rating === null
                            ? t('photoAttributes.unrated')
                            : t('photoAttributes.stars', { count: activeRatingFeedback.rating })}
                        </span>
                        {[1, 2, 3, 4, 5].map((value) => (
                          <Star
                            key={value}
                            aria-hidden="true"
                            className="size-4"
                            fill={
                              activeRatingFeedback.rating !== null &&
                              value <= activeRatingFeedback.rating
                                ? 'currentColor'
                                : 'none'
                            }
                          />
                        ))}
                      </m.output>
                    ) : (
                      <span
                        data-slot="viewer-counter"
                        className={`${styles.chrome} glass px-3 py-1.5 text-xs text-foreground tabular-nums`}
                      >
                        {photoOffset !== undefined && total !== undefined
                          ? `${format.number(photoOffset + 1)} / ${format.number(total)}`
                          : displayedId}
                      </span>
                    )}
                  </div>
                </div>
                {previous && (
                  <div
                    data-slot="viewer-navigation"
                    inert={controlsHidden}
                    className={`${styles.navigation} absolute inset-y-0 left-0 z-10 flex items-center pl-[max(.75rem,env(safe-area-inset-left))] sm:pl-[max(1rem,env(safe-area-inset-left))]`}
                  >
                    <IconButton
                      label={t('previous')}
                      disabled={!present}
                      tabIndex={-1}
                      className="pointer-events-auto transition-opacity duration-150 motion-reduce:transition-none"
                      onClick={() => navigate(-1)}
                    >
                      <span className="glass flex size-9 items-center justify-center">
                        <ChevronLeft />
                      </span>
                    </IconButton>
                  </div>
                )}
                {(next || canLoadNext) && (
                  <div
                    data-slot="viewer-navigation"
                    inert={controlsHidden}
                    className={`${styles.navigation} absolute inset-y-0 right-0 z-10 flex items-center justify-end pr-[max(.75rem,env(safe-area-inset-right))] sm:pr-[max(1rem,env(safe-area-inset-right))]`}
                  >
                    <IconButton
                      label={retryNextPage ? t('retry') : t('next')}
                      disabled={!present || (canLoadNext && isFetchingNextPage)}
                      tabIndex={-1}
                      className="pointer-events-auto transition-opacity duration-150 motion-reduce:transition-none"
                      onClick={() => navigate(1)}
                    >
                      <span className="glass flex size-9 items-center justify-center">
                        {retryNextPage ? <RotateCw /> : <ChevronRight />}
                      </span>
                    </IconButton>
                  </div>
                )}
                {(fullscreenError ||
                  downloadError ||
                  imageQuery.error ||
                  query.error ||
                  metadataQuery.error ||
                  favoriteMutation.error ||
                  ratingMutation.error) && (
                  <div className="pointer-events-auto absolute right-4 bottom-4 left-4 z-30 space-y-2">
                    {downloadError && (
                      <ErrorNotice
                        error={downloadError}
                        message={download.errorMessage}
                        retry={() => download.start([displayedId])}
                      />
                    )}
                    {fullscreenError && (
                      <ErrorNotice
                        error={fullscreenError}
                        message={t('fullscreenError')}
                        retry={toggleFullscreen}
                      />
                    )}
                    {favoriteMutation.error && (
                      <ErrorNotice
                        error={favoriteMutation.error}
                        message={t('favorites.error', {
                          photoId: favoriteMutation.variables.photoId,
                          message: t(errorKey(favoriteMutation.error)),
                        })}
                        retry={() => favoriteMutation.mutate(favoriteMutation.variables)}
                      />
                    )}
                    {ratingMutation.error && (
                      <ErrorNotice
                        error={ratingMutation.error}
                        message={t('photoAttributes.ratingSaveError', {
                          photoId: ratingMutation.variables.photoId,
                          message: t(errorKey(ratingMutation.error)),
                        })}
                        retry={() => ratingMutation.mutate(ratingMutation.variables)}
                      />
                    )}
                    {imageQuery.error && <MediaError retry={() => void imageQuery.refetch()} />}
                    {query.error && !showDetails && (
                      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
                    )}
                    {metadataQuery.error && displayedId !== id && (
                      <ErrorNotice
                        error={metadataQuery.error}
                        retry={() => void metadataQuery.refetch()}
                      />
                    )}
                  </div>
                )}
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
