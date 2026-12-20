import { useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Aperture,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Info,
  RotateCw,
  Star,
  Sun,
  Timer,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, usePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { CaptureTime, DateTime } from '@/components/date-time';
import { usePhotoAttributesMutation } from '@/hooks/use-library';
import { usePreviewBounds, usePreviewCandidate } from '@/hooks/use-preview-candidate';
import { useExpandedLayout } from '@/hooks/use-responsive-layout';
import { useButtonShortcut, useShortcut } from '@/hooks/use-shortcut';
import { viewerImageOptions } from '@/hooks/use-viewer-image';
import { api, queryString } from '@/lib/api';
import { errorKey } from '@/lib/error-message';
import { formatExposureTime } from '@/lib/exposure';
import { formatFileSize } from '@/lib/file-size';
import { selectPreview } from '@/lib/photo-previews';
import { searchHref, SearchFilterContext } from '@/lib/photo-search';
import { DOWNLOAD_SHORTCUT } from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';
import type { PhotoDetailDto, PhotoDto, Rating } from '@day-r/dto';

import { AddToAlbumDialog, ConfirmDialog } from '../album-dialogs';
import { ErrorNotice, MediaError } from '../feedback';
import { FileLocation, FileWithLocation } from '../file-location';
import { IconButton } from '../icon-button';
import type { PaginationQuery } from '../infinite-scroll';
import { ActionIcon, SectionSkeleton } from '../loading';
import { cityLabel, MapLink } from '../map-link';
import { PhotoPeople } from '../person-actions';
import { PhotoAttributes } from '../photo-attributes';
import { usePhotoDownload } from '../photo-download';
import { ResponsiveSidePanel } from '../responsive-side-panel';
import { useSession } from '../session';
import { ShortcutHelp } from '../shortcut-help';
import { ActionToolbar } from '../ui/action-toolbar';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { PortalScope } from '../ui/portal-scope';
import { Separator } from '../ui/separator';
import {
  PhotoViewerImage,
  type ImageBounds,
  type ImageOrigin,
  type ViewerFrame,
} from './photo-viewer-image';
import { PhotoViewerLoading, PreviewStatus } from './photo-viewer-loading';

import styles from './photo-viewer.module.css';

const PhotoLocation = lazy(() =>
  import('../places').then(({ PhotoLocation }) => ({ default: PhotoLocation })),
);

const DeletionDialog = lazy(() =>
  import('../deletion-dialog').then(({ DeletionDialog }) => ({ default: DeletionDialog })),
);

const metadataLink =
  '-mx-1 block w-fit rounded-md px-1 py-0.5 wrap-anywhere hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 active:bg-accent';

function SearchValue({
  href,
  label,
  children,
}: {
  href?: string;
  label: string;
  children: React.ReactNode;
}) {
  const navigation = useContext(SearchFilterContext);
  if (!href) return children;
  return (
    <Link
      href={href}
      prefetch={false}
      onNavigate={navigation?.markSearchEntry}
      className={metadataLink}
      aria-label={label}
    >
      {children}
    </Link>
  );
}

function PhotoFiles({ files }: Pick<PhotoDetailDto, 'files'>) {
  const t = useTranslations();
  const [expanded, setExpanded] = useState(false);
  const listId = useId();

  if (files.length <= 1) {
    return (
      <dl className="flex flex-col gap-6 text-sm wrap-anywhere">
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">{t('fileName')}</dt>
          <dd className="truncate select-text" title={files[0]?.name}>
            {files[0]?.name ?? '—'}
          </dd>
        </div>
        <div>
          <dt className="mb-1 text-xs text-muted-foreground">{t('fileLocation')}</dt>
          <dd>{files[0] ? <FileLocation key={files[0].fullPath} file={files[0]} /> : '—'}</dd>
        </div>
      </dl>
    );
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-2 text-sm">
      <p className="text-xs text-muted-foreground">{t('photoFiles', { count: files.length })}</p>
      <ul id={listId} className="flex w-full flex-col gap-3 wrap-anywhere">
        {(expanded ? files : files.slice(0, 3)).map((file, index) => (
          <li key={file.fullPath ?? index} className="min-w-0">
            <FileWithLocation file={file} />
          </li>
        ))}
      </ul>
      {files.length > 3 && (
        <Button
          variant="link"
          size="sm"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded(!expanded)}
        >
          {t(expanded ? 'collapseFiles' : 'showAllFiles')}
        </Button>
      )}
    </div>
  );
}

export function PhotoViewer({
  id,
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
  selection,
}: {
  id: string;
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
  selection?: {
    trash?: boolean;
    selectedIds: ReadonlySet<string>;
    onSelect: (photo: PhotoDto) => void;
    trigger: HTMLButtonElement;
  };
}) {
  const t = useTranslations();
  const format = useFormatter();
  const { user } = useSession();
  const canEdit = !selection && user.role !== 'VIEWER';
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
  const [idle, setIdle] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scheduleHeaderHide = useCallback(() => {
    clearTimeout(idleTimerRef.current);
    idleTimerRef.current = setTimeout(() => setIdle(true), 3000);
  }, []);
  const wakeHeader = useCallback(() => {
    setIdle(false);
    scheduleHeaderHide();
  }, [scheduleHeaderHide]);
  const back = useButtonShortcut('viewer', 'b');
  const { ref: detailsTriggerRef, ...detailsShortcut } = useButtonShortcut(
    'viewer',
    'i',
    wakeHeader,
  );
  const deleteShortcut = useButtonShortcut('viewer', 'd', wakeHeader);
  const downloadShortcut = useButtonShortcut('viewer', DOWNLOAD_SHORTCUT, wakeHeader);
  const download = usePhotoDownload();
  const albumShortcut = useButtonShortcut('viewer', 'a', wakeHeader);
  const [tagTrigger, setTagTrigger] = useState<HTMLButtonElement | null>(null);
  const pendingTagsRef = useRef<string | null>(null);
  const reduced = useReducedMotion();
  const client = useQueryClient();
  const requestedRef = useRef(id);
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
    // The library refresh runs before the confirmation and viewer finish closing.
    trashedRef.current = { id: displayedId, index: ids.indexOf(displayedId) };
    pendingNextRef.current = false;
    await client.cancelQueries({ queryKey: ['photo', displayedId] });
    return result;
  }
  const ratingMutation = usePhotoAttributesMutation();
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
  const checked = selection?.selectedIds.has(displayedId);
  const toggleSelection = () => {
    if (!selection || actionsDisabled || !listedPhoto || !frame) return;
    wakeHeader();
    selection.onSelect(listedPhoto);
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
    for (const event of events) viewer.addEventListener(event, wakeHeader);
    return () => {
      clearTimeout(idleTimerRef.current);
      for (const event of events) viewer.removeEventListener(event, wakeHeader);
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

  useLayoutEffect(() => {
    if (present) return;
    const request = requestAnimationFrame(() => {
      const source = getSource(displayedId, true);
      setClosingOrigin(source?.thumbnail ? source : null);
    });
    return () => cancelAnimationFrame(request);
  }, [present, displayedId, getSource]);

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
    for (const neighbor of [previous, next]) {
      if (!neighbor) continue;
      const neighborPhoto = photos.find((photo) => photo.photoId === neighbor);
      if (neighborPhoto && viewport.width > 0 && viewport.height > 0) {
        void client.prefetchQuery(
          viewerImageOptions(
            neighbor,
            selectPreview(neighborPhoto.thumbnails, viewport, 'contain'),
            trash,
          ),
        );
      }
      if (trash) continue;
      void client.prefetchQuery({
        queryKey: ['photo', neighbor],
        queryFn: ({ signal }) => api.photo(neighbor, signal),
        staleTime: 30_000,
      });
    }
  }, [id, previous, next, frame?.id, present, client, photos, viewport, trash]);

  const photo = query.data;
  const day = photo?.exif?.shotTime ? photo.timelineLocal.slice(0, 10) : undefined;
  const make = photo?.exif?.cameraMake;
  const model = photo?.exif?.cameraModel;
  const camera = [make, model].filter(Boolean).join(' ');
  const city = photo?.place && cityLabel(photo.place);
  const location = [city, photo?.place?.district].filter(Boolean).join(' · ');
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
          aria-keyshortcuts={viewerKeys || undefined}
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
            if (selection) {
              const target = selection.trigger.isConnected
                ? selection.trigger
                : origin?.tile.querySelector('button');
              target?.focus({ preventScroll: true });
              return;
            }
            getSource(displayedId)?.tile.querySelector('button')?.focus({ preventScroll: true });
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
                event.target.closest(
                  '[data-slot="popover-content"], [aria-haspopup][aria-expanded="true"]',
                )
              ) {
                return;
              }
              event.preventDefault();
              if (!event.repeat) dismiss();
              return;
            }
            if (event.defaultPrevented) return;
            if (
              event.target instanceof HTMLElement &&
              (event.target.matches('input,textarea,select') || event.target.isContentEditable)
            )
              return;
            if (
              selection &&
              event.key === ' ' &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              (event.target === event.currentTarget ||
                (event.target instanceof Element &&
                  event.target.closest('[data-slot="viewer-navigation"]')))
            ) {
              event.preventDefault();
              if (!event.repeat) toggleSelection();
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
          <DialogDescription className="sr-only">{id}</DialogDescription>
          <ShortcutHelp
            viewer={{
              previous: !!previous,
              next: !!next || canLoadNext,
              details: showDetails,
              selecting: !!selection,
            }}
          />
          <m.div
            data-viewer-backdrop=""
            className="absolute inset-0 bg-background"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
          />
          <div className="absolute inset-0 flex">
            <div
              data-slot="viewer-canvas"
              data-zoomed={zoomed}
              className={`${styles.canvas} relative min-w-0 flex-1`}
            >
              <div
                ref={setStage}
                data-slot="viewer-stage"
                className="@container-size absolute inset-0"
              >
                <AnimatePresence
                  initial={!!origin}
                  custom={frame?.direction ?? 0}
                  onExitComplete={() => setTransitioning(false)}
                >
                  {frame && bounds && (
                    <PhotoViewerImage
                      key={frame.id}
                      frame={frame}
                      bounds={bounds}
                      zoomMode={
                        zoom?.id === id && (zoom.mode === 'pinch' || decoded?.id === id)
                          ? zoom.mode
                          : 'fit'
                      }
                      onPinch={(active) => setZoom(active ? { id, mode: 'pinch' } : null)}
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
                  data-idle={idle}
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
                  <ActionToolbar disabled={actionsDisabled}>
                    {selection && (
                      <Button
                        variant={checked ? 'secondary' : 'ghost'}
                        className="rounded-full"
                        aria-pressed={checked}
                        aria-keyshortcuts="Space"
                        disabled={!listedPhoto || !frame}
                        onClick={toggleSelection}
                      >
                        {checked && <Check data-icon="inline-start" />}
                        {t(checked ? 'photoSelected' : 'select')}
                      </Button>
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
                  <div className="flex justify-center">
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
                <div className="flex flex-col gap-6">
                  <PhotoFiles key={`files-${photo.photoId}`} files={photo.files} />
                  {canEdit &&
                    user.role === 'OWNER' &&
                    user.systemAdmin &&
                    photo.files.length > 1 && (
                      <Suspense fallback={null}>
                        <DeletionDialog
                          key={`copies-${photo.photoId}`}
                          photoIds={[photo.photoId]}
                          disabled={actionsDisabled}
                        />
                      </Suspense>
                    )}
                  <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                    <div>
                      <dt className="mb-1 text-xs text-muted-foreground">{t('fileSize')}</dt>
                      <dd className="tabular-nums">
                        {photo.fileSize === null ? '—' : formatFileSize(photo.fileSize, format)}
                      </dd>
                    </div>
                    <div>
                      <dt className="mb-1 text-xs text-muted-foreground">
                        {t('originalDimensions')}
                      </dt>
                      <dd className="tabular-nums">
                        {photo.width && photo.height ? `${photo.width} × ${photo.height}` : '—'}
                      </dd>
                    </div>
                  </dl>
                  <dl className="flex flex-col gap-6 text-sm wrap-break-word">
                    <div>
                      <dt className="mb-1 text-xs text-muted-foreground">{t('timelineAt')}</dt>
                      <dd className="[&_time]:tabular-nums">
                        {photo.exif?.shotTime && day ? (
                          <SearchValue
                            label={t('photosOnDay', { day })}
                            href={
                              selection
                                ? undefined
                                : searchHref(queryString({ timelineFrom: day, timelineTo: day }))
                            }
                          >
                            <CaptureTime
                              value={photo.exif.shotTime}
                              local={photo.timelineLocal}
                              offsetMinutes={photo.exif.shotOffsetMinutes}
                            />
                          </SearchValue>
                        ) : (
                          t('missingShotTime')
                        )}
                      </dd>
                    </div>
                    {photo.exif ? (
                      <>
                        <div>
                          <dt className="mb-1 text-xs text-muted-foreground">{t('camera')}</dt>
                          <dd>
                            <SearchValue
                              label={t('photosWithCamera', { camera })}
                              href={
                                !selection && model?.trim()
                                  ? searchHref(
                                      queryString({
                                        cameraMake: make?.trim() ? make : undefined,
                                        cameraModel: model,
                                      }),
                                    )
                                  : undefined
                              }
                            >
                              {camera || '—'}
                            </SearchValue>
                          </dd>
                        </div>
                        <div>
                          <dt className="sr-only">
                            {t('photoFilters.fields.fNumber')} /{' '}
                            {t('photoFilters.fields.exposureTime')} / ISO
                          </dt>
                          <dd
                            data-slot="photo-exposure"
                            className="flex w-fit max-w-full flex-wrap items-center gap-2 text-xs"
                          >
                            {[
                              {
                                label: t('photoFilters.fields.fNumber'),
                                Icon: Aperture,
                                value:
                                  photo.exif.fNumber === null
                                    ? '—'
                                    : `f/${format.number(photo.exif.fNumber, { maximumFractionDigits: 2, useGrouping: false })}`,
                              },
                              {
                                label: t('photoFilters.fields.exposureTime'),
                                Icon: Timer,
                                value:
                                  photo.exif.exposureTime === null
                                    ? '—'
                                    : formatExposureTime(photo.exif.exposureTime),
                              },
                              { label: 'ISO', Icon: Sun, value: photo.exif.iso ?? '—' },
                            ].map(({ label, Icon, value }, index) => (
                              <div key={label} className="flex shrink-0 items-center gap-2">
                                {index > 0 && (
                                  <Separator
                                    orientation="vertical"
                                    className="data-[orientation=vertical]:h-4"
                                  />
                                )}
                                <dl className="flex shrink-0 items-center gap-1.5" title={label}>
                                  <dt className="shrink-0">
                                    <Icon
                                      aria-hidden="true"
                                      className="size-4 text-muted-foreground"
                                    />
                                    <span className="sr-only">{label}</span>
                                  </dt>
                                  <dd className="whitespace-nowrap tabular-nums">{value}</dd>
                                </dl>
                              </div>
                            ))}
                          </dd>
                        </div>
                        {photo.exif.gpsLatitude !== null && photo.exif.gpsLongitude !== null && (
                          <div>
                            <dt className="mb-1 text-xs text-muted-foreground">{t('location')}</dt>
                            <dd className="flex flex-col gap-2">
                              {city && !selection ? (
                                <MapLink
                                  className={metadataLink}
                                  city={city}
                                  aria-label={t('photosInCity', { city: location })}
                                >
                                  {location}
                                </MapLink>
                              ) : (
                                location
                              )}
                              <Suspense fallback={<SectionSkeleton />}>
                                <PhotoLocation
                                  key={photo.photoId}
                                  photoId={photo.photoId}
                                  lat={photo.exif.gpsLatitude}
                                  lng={photo.exif.gpsLongitude}
                                />
                              </Suspense>
                            </dd>
                          </div>
                        )}
                      </>
                    ) : (
                      <div>
                        <dd className="text-muted-foreground">{t('noExif')}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="mb-1 text-xs text-muted-foreground">{t('modified')}</dt>
                      <dd className="text-foreground tabular-nums">
                        <DateTime value={photo.modifiedTime} />
                      </dd>
                    </div>
                    {!!photo.thumbnails.length && (
                      <div>
                        <dt className="mb-1 text-xs text-muted-foreground">{t('dimensions')}</dt>
                        {photo.thumbnails.map((thumb) => (
                          <dd key={thumb.type} className="flex justify-between gap-2 py-1">
                            <span className="text-muted-foreground">{thumb.type}</span>
                            <span className="text-foreground tabular-nums">
                              {thumb.width} × {thumb.height} · {thumb.format}
                            </span>
                          </dd>
                        ))}
                      </div>
                    )}
                  </dl>
                  {!selection && (
                    <>
                      <Separator />
                      <PhotoAttributes
                        key={photo.photoId}
                        photo={photo}
                        linkSelectedTags
                        tagTriggerProps={{ ref: setTagTrigger, ...tagShortcut }}
                      />
                      {!!photo.people?.length && <PhotoPeople faces={photo.people} />}
                    </>
                  )}
                </div>
              )}
            </ResponsiveSidePanel>
          </div>
        </DialogContent>
      </Dialog>
    </PortalScope>
  );
  // The picker's animated panel clips fixed descendants; keep the preview above it.
  return selection ? createPortal(content, document.body) : content;
}
