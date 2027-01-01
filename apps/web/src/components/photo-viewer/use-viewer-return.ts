import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useState } from 'react';

import { prepareReturningPhoto } from '../photo-image';
import { type ImageOrigin, type ViewerFrame } from './photo-viewer-image';

export function useViewerReturn({
  frame,
  present,
  getSource,
  onDisplayChange,
}: {
  frame: ViewerFrame | null;
  present: boolean;
  getSource: (id: string, scroll?: boolean) => ImageOrigin | null;
  onDisplayChange: (id: string | null) => void;
}) {
  const client = useQueryClient();
  const displayedId = frame?.id;
  const [closingOrigin, setClosingOrigin] = useState<ImageOrigin | null | undefined>();
  if (present && closingOrigin !== undefined) setClosingOrigin(undefined);
  const returningImage = frame?.large ?? frame?.base;
  useLayoutEffect(() => {
    if (present || !returningImage || !displayedId) return;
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
  return closingOrigin;
}
