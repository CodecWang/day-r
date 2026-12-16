'use client';

import { useCallback, useEffect, useState } from 'react';

import { selectPreview, type PreviewBounds } from '@/lib/photo-previews';
import type { ThumbnailDto } from '@day-r/dto';

export function usePreviewBounds(element: HTMLElement | null): PreviewBounds {
  const [bounds, setBounds] = useState({ width: 0, height: 0, dpr: 1 });
  useEffect(() => {
    if (!element) return;
    let frame = 0;
    let resolution: MediaQueryList;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      const dpr = window.devicePixelRatio;
      setBounds((previous) =>
        previous.width === width && previous.height === height && previous.dpr === dpr
          ? previous
          : { width, height, dpr },
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const watchResolution = () => {
      resolution?.removeEventListener('change', watchResolution);
      resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      resolution.addEventListener('change', watchResolution);
      schedule();
    };
    measure();
    watchResolution();
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      resolution.removeEventListener('change', watchResolution);
      window.removeEventListener('resize', schedule);
    };
  }, [element]);
  return bounds;
}

export function usePreviewCandidate(
  id: string,
  thumbnails: readonly ThumbnailDto[],
  bounds: PreviewBounds,
  fit: 'cover' | 'contain' | 'largest',
) {
  const desired =
    bounds.width > 0 && bounds.height > 0 ? selectPreview(thumbnails, bounds, fit) : undefined;
  const [selection, setSelection] = useState<{ id: string; thumbnail?: ThumbnailDto }>({ id });
  let thumbnail = selection.id === id ? selection.thumbnail : undefined;
  if (
    thumbnail &&
    !thumbnails.some(
      (entry) => entry.type === thumbnail?.type && entry.version === thumbnail?.version,
    )
  )
    thumbnail = undefined;
  // Only decoded resolutions form a floor; transient layout must not lock in a large request.
  if (
    desired &&
    (!thumbnail || desired.width * desired.height > thumbnail.width * thumbnail.height)
  )
    thumbnail = desired;
  const commit = useCallback(() => setSelection({ id, thumbnail }), [id, thumbnail]);
  return { candidate: thumbnail, commit };
}
