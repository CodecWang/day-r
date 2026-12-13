'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Info, Trash2, X } from 'lucide-react';
import { AnimatePresence, usePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { usePreviewBounds, usePreviewCandidate } from '@/hooks/use-preview-candidate';
import { viewerImageOptions } from '@/hooks/use-viewer-image';
import { api } from '@/lib/api';
import { selectPreview } from '@/lib/photo-previews';
import { useAppStore } from '@/lib/store';
import type { PhotoDto } from '@day-r/dto';

import { AddToAlbumDialog, ConfirmDialog } from './album-dialogs';
import { ErrorNotice, Loading } from './feedback';
import { IconButton } from './icon-button';
import { PhotoAttributes } from './photo-attributes';
import {
  PhotoViewerImage,
  type ImageBounds,
  type ImageOrigin,
  type ViewerFrame,
} from './photo-viewer-image';
import { ResponsiveSidePanel, useSidePanelDesktop } from './responsive-side-panel';
import { ActionToolbar } from './ui/action-toolbar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { PortalScope } from './ui/portal-scope';
import { Separator } from './ui/separator';

export function PhotoViewer({
  id,
  ids,
  photos,
  onNavigate,
  onClose,
  origin,
  getSource,
  onDisplayChange,
}: {
  id: string;
  ids: string[];
  photos: PhotoDto[];
  onNavigate: (id: string) => void;
  onClose: () => void;
  origin: ImageOrigin | null;
  getSource: (id: string, scroll?: boolean) => ImageOrigin | null;
  onDisplayChange: (id: string | null) => void;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const material = useAppStore((state) => state.material);
  const setViewerActive = useAppStore((state) => state.setViewerActive);
  useLayoutEffect(() => {
    setViewerActive(true);
    return () => setViewerActive(false);
  }, [setViewerActive]);
  const [showDetails, setShowDetails] = useState(false);
  const detailsDesktop = useSidePanelDesktop();
  const detailsId = useId();
  const detailsTriggerRef = useRef<HTMLButtonElement>(null);
  const [present, safeToRemove] = usePresence();
  const reduced = useReducedMotion();
  const client = useQueryClient();
  const requestedRef = useRef(id);
  const [frame, setFrame] = useState<ViewerFrame | null>(() =>
    origin?.thumbnail ? { id, base: origin.thumbnail, direction: 0, origin } : null,
  );
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const [bounds, setBounds] = useState<ImageBounds | null>(null);
  const [closingOrigin, setClosingOrigin] = useState<ImageOrigin | null | undefined>();
  const closeRequestedRef = useRef(false);
  const [transitioning, setTransitioning] = useState(false);
  const finishClose = () => {
    onDisplayChange(null);
    safeToRemove?.();
  };
  const displayedId = frame?.id ?? id;
  const viewport = usePreviewBounds(stage);
  const listedPhoto = photos.find((photo) => photo.photoId === id);
  const metadataQuery = useQuery({
    queryKey: ['photo', id],
    queryFn: ({ signal }) => api.photo(id, signal),
    enabled: present && !listedPhoto,
  });
  const metadata = listedPhoto ?? metadataQuery.data;
  const { candidate, commit } = usePreviewCandidate(
    id,
    metadata?.thumbnails ?? [],
    viewport,
    'contain',
  );
  const imageQuery = useQuery({
    ...viewerImageOptions(id, candidate),
    enabled: present && !!metadata && viewport.width > 0 && viewport.height > 0,
  });
  useEffect(() => {
    if (imageQuery.data) commit();
  }, [imageQuery.data, commit]);
  const query = useQuery({
    queryKey: ['photo', displayedId],
    queryFn: ({ signal }) => api.photo(displayedId, signal),
  });
  const index = ids.indexOf(displayedId);
  const requestedIndex = ids.indexOf(id);
  const previous = requestedIndex > 0 ? ids[requestedIndex - 1] : undefined;
  const next = requestedIndex >= 0 ? ids[requestedIndex + 1] : undefined;
  const close = () => {
    if (!present || closeRequestedRef.current) return;
    closeRequestedRef.current = true;
    onClose();
  };
  const dismiss = () => {
    if (showDetails) {
      setShowDetails(false);
      detailsTriggerRef.current?.focus({ preventScroll: true });
    } else close();
  };
  const navigate = (direction: number) => {
    if (!present) return;
    const position = ids.indexOf(requestedRef.current);
    const target = position >= 0 ? ids[position + direction] : undefined;
    if (target) {
      requestedRef.current = target;
      onNavigate(target);
    }
  };

  useEffect(() => {
    requestedRef.current = id;
  }, [id]);

  useEffect(() => {
    if (present) closeRequestedRef.current = false;
  }, [present]);

  if (present && closingOrigin !== undefined) setClosingOrigin(undefined);
  const decoded = imageQuery.data;
  // Keep the last decoded frame visible until the requested image is ready.
  if (present && decoded?.id === id) {
    if (frame?.id === id && frame.large !== decoded) {
      setFrame({ ...frame, large: decoded });
    } else if (frame?.id !== id && !transitioning) {
      setTransitioning(!!frame);
      setFrame({
        id,
        base: decoded,
        large: decoded,
        direction: frame ? Math.sign(ids.indexOf(id) - ids.indexOf(frame.id)) : 0,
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
          ),
        );
      }
      void client.prefetchQuery({
        queryKey: ['photo', neighbor],
        queryFn: ({ signal }) => api.photo(neighbor, signal),
        staleTime: 30_000,
      });
    }
  }, [id, previous, next, frame?.id, present, client, photos, viewport]);

  const photo = query.data;
  return (
    <PortalScope className="dark text-foreground" data-material={material}>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) dismiss();
        }}
      >
        <DialogContent
          placement="fullscreen"
          showCloseButton={false}
          animated={false}
          overlayClassName="bg-transparent backdrop-blur-none"
          className="block overflow-hidden bg-transparent"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            getSource(displayedId)?.tile.querySelector('button')?.focus({ preventScroll: true });
          }}
          onKeyDown={(event) => {
            if (!present) return;
            if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target))
              return;
            // Tooltips must not consume the viewer's Escape shortcut.
            if (event.key === 'Escape') {
              event.preventDefault();
              dismiss();
              return;
            }
            if (event.defaultPrevented) return;
            if (
              event.target instanceof HTMLElement &&
              (event.target.matches('input,textarea,select') || event.target.isContentEditable)
            )
              return;
            if (event.key === 'ArrowLeft' && previous) {
              event.preventDefault();
              navigate(-1);
            }
            if (event.key === 'ArrowRight' && next) {
              event.preventDefault();
              navigate(1);
            }
          }}
        >
          <DialogTitle className="sr-only">{t('details')}</DialogTitle>
          <DialogDescription className="sr-only">{id}</DialogDescription>
          <m.div
            data-viewer-backdrop=""
            className="absolute inset-0 bg-background"
            initial={{ opacity: 0 }}
            animate={{ opacity: present ? 1 : 0 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
            onAnimationComplete={() => {
              if (!present && !frame) finishClose();
            }}
          />
          <div className="absolute inset-0 flex">
            <div className="relative min-w-0 flex-1">
              <div ref={setStage} data-slot="viewer-stage" className="absolute inset-0">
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
                      closingOrigin={closingOrigin}
                      onExitComplete={finishClose}
                    />
                  )}
                </AnimatePresence>
              </div>
              <m.header
                className="absolute inset-x-0 top-0 z-30 flex items-center justify-between bg-gradient-to-b from-background/50 to-transparent p-3 sm:p-4"
                initial={{ opacity: 0 }}
                animate={{ opacity: present ? 1 : 0 }}
                transition={{ duration: reduced ? 0 : 0.15 }}
              >
                <Button
                  aria-label={t('close')}
                  variant="ghost"
                  size="icon"
                  className="glass rounded-full"
                  onClick={close}
                  disabled={!present}
                >
                  <X />
                </Button>
                <span className="glass pointer-events-none absolute left-1/2 -translate-x-1/2 px-3 py-1.5 text-xs text-foreground tabular-nums">
                  {index >= 0
                    ? `${format.number(index + 1)} / ${format.number(ids.length)}`
                    : displayedId}
                </span>
                <fieldset disabled={displayedId !== id || !present}>
                  <ActionToolbar>
                    <AddToAlbumDialog
                      photoIds={[displayedId]}
                      onDone={() => undefined}
                      iconOnly
                      alignToolbar={detailsDesktop}
                    />
                    <ConfirmDialog
                      label={t('delete')}
                      description={t('deletePhotosHint')}
                      action={() => api.deletePhotos([displayedId])}
                      onDone={close}
                      icon={<Trash2 />}
                      iconOnly
                      alignToolbar={detailsDesktop}
                    />
                    <IconButton
                      ref={detailsTriggerRef}
                      label={t(showDetails ? 'hideDetails' : 'details')}
                      variant={showDetails ? 'secondary' : 'ghost'}
                      aria-pressed={showDetails}
                      aria-expanded={showDetails}
                      aria-controls={showDetails ? detailsId : undefined}
                      onClick={() => setShowDetails((value) => !value)}
                    >
                      <Info />
                    </IconButton>
                  </ActionToolbar>
                </fieldset>
              </m.header>
              <m.div
                className="pointer-events-none absolute inset-0"
                animate={{ opacity: present ? 1 : 0 }}
                transition={{ duration: reduced ? 0 : 0.15 }}
              >
                <IconButton
                  label={t('previous')}
                  disabled={!previous || !present}
                  className="glass pointer-events-auto absolute top-1/2 left-3 z-10 -translate-y-1/2 sm:left-4"
                  onClick={() => navigate(-1)}
                >
                  <ChevronLeft />
                </IconButton>
                <IconButton
                  label={t('next')}
                  disabled={!next || !present}
                  className="glass pointer-events-auto absolute top-1/2 right-3 z-10 -translate-y-1/2 sm:right-4"
                  onClick={() => navigate(1)}
                >
                  <ChevronRight />
                </IconButton>
                {((query.isPending && !showDetails) || imageQuery.isPending) && (
                  <div className="absolute bottom-4 left-4">
                    <Loading />
                  </div>
                )}
                {(imageQuery.error || query.error || metadataQuery.error) && (
                  <div className="pointer-events-auto absolute right-4 bottom-4 left-4 z-30 space-y-2">
                    {imageQuery.error && (
                      <ErrorNotice
                        error={new Error(t('imageError'), { cause: imageQuery.error })}
                        retry={() => void imageQuery.refetch()}
                      />
                    )}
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
              onClose={() => setShowDetails(false)}
              trigger={detailsTriggerRef}
              id={detailsId}
              title={t('details')}
              inactive={!present}
              slot="photo-details-panel"
            >
              {query.isPending && <Loading />}
              {query.error && (
                <ErrorNotice error={query.error} retry={() => void query.refetch()} />
              )}
              {photo && (
                <div className="flex flex-col gap-6">
                  <dl className="flex flex-col gap-6 wrap-break-word text-sm">
                    <div>
                      <dt className="mb-1 text-xs text-muted-foreground">{t('birthTime')}</dt>
                      <dd>
                        {format.dateTime(new Date(photo.birthTime), {
                          year: 'numeric',
                          month: 'numeric',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt className="mb-1 text-xs text-muted-foreground">{t('modified')}</dt>
                      <dd>
                        {format.dateTime(new Date(photo.modifiedTime), {
                          year: 'numeric',
                          month: 'numeric',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </dd>
                    </div>
                    {photo.exif ? (
                      <>
                        <div>
                          <dt className="mb-1 text-xs text-muted-foreground">{t('camera')}</dt>
                          <dd>
                            {[photo.exif.cameraMake, photo.exif.cameraModel]
                              .filter(Boolean)
                              .join(' ') || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="mb-1 text-xs text-muted-foreground">ISO</dt>
                          <dd>{photo.exif.iso ?? '—'}</dd>
                        </div>
                        {photo.exif.gpsLatitude !== null && photo.exif.gpsLongitude !== null && (
                          <div>
                            <dt className="mb-1 text-xs text-muted-foreground">{t('location')}</dt>
                            <dd>
                              {photo.exif.gpsLatitude}, {photo.exif.gpsLongitude}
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
                      <dt className="mb-1 text-xs text-muted-foreground">{t('dimensions')}</dt>
                      {photo.thumbnails.map((thumb) => (
                        <dd key={thumb.type}>
                          {thumb.type}: {thumb.width} × {thumb.height} · {thumb.format}
                        </dd>
                      ))}
                    </div>
                  </dl>
                  <Separator />
                  <PhotoAttributes key={photo.photoId} photo={photo} />
                </div>
              )}
            </ResponsiveSidePanel>
          </div>
        </DialogContent>
      </Dialog>
    </PortalScope>
  );
}
