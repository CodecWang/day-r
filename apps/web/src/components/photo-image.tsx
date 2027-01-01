'use client';

import { decode, isBlurhashValid } from 'blurhash';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { usePreviewBounds, usePreviewCandidate } from '@/hooks/use-preview-candidate';
import { thumbnailUrl } from '@/lib/api/photos';
import { selectedPreviewRadius } from '@/lib/photo-previews';
import { cn } from '@/lib/utils';
import type { ThumbnailDto } from '@day-r/dto';

import { MediaError } from './feedback';

const revealImages = new WeakMap<Element, (preview?: string) => void>();
let imageObserver: IntersectionObserver | undefined;

export function prepareReturningPhoto(tile: HTMLElement, src: string) {
  const container = tile.querySelector('[data-selectable]');
  if (container) revealImages.get(container)?.(src);
}

function observeImage(container: HTMLElement, reveal: (preview?: string) => void) {
  imageObserver ??= new IntersectionObserver(
    (entries, observer) => {
      for (const { target, isIntersecting } of entries) {
        // Keep decoded images mounted, but only animate tiles near the viewport.
        const tile = target.hasAttribute('data-selectable');
        if (tile) target.toggleAttribute('data-near-viewport', isIntersecting);
        if (!isIntersecting) continue;
        revealImages.get(target)?.();
        if (!tile) {
          revealImages.delete(target);
          observer.unobserve(target);
        }
      }
    },
    { rootMargin: '200px' },
  );
  revealImages.set(container, reveal);
  imageObserver.observe(container);
  return () => {
    imageObserver?.unobserve(container);
    revealImages.delete(container);
  };
}

function selectionStyle(width: number, height: number, radius: number) {
  if (!width || !height) return;
  // Scale to the longer edge, then trim the excess on the shorter one without stretching.
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  const inset = Math.min(12, short * 0.1);
  const scale = 1 - (2 * inset) / long;
  const crop = (inset * (1 - short / long)) / scale;
  const corner = selectedPreviewRadius(radius, scale);
  return {
    '--selection-scale': scale,
    '--selection-clip':
      crop || corner > radius * scale
        ? `inset(${width > height ? `${crop}px 0` : `0 ${crop}px`} round ${corner / scale}px)`
        : undefined,
  };
}

export function PhotoImage({
  id,
  hash,
  large = false,
  trash = false,
  className,
  fit,
  selectionRadius,
  thumbnails,
}: {
  id: string;
  hash?: string;
  large?: boolean;
  trash?: boolean;
  className?: string;
  fit?: 'cover' | 'contain';
  selectionRadius?: number;
  thumbnails: ThumbnailDto[];
}) {
  const t = useTranslations();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  // Measure the stationary tile, not its animated preview.
  const bounds = usePreviewBounds(
    selectionRadius === undefined ? container : (container?.parentElement ?? null),
  );
  const selection =
    selectionRadius === undefined
      ? undefined
      : selectionStyle(bounds.width, bounds.height, selectionRadius);
  const imageFit = fit ?? (large ? 'contain' : 'cover');
  const { candidate, commit } = usePreviewCandidate(id, thumbnails, bounds, imageFit);
  const src = candidate ? thumbnailUrl(id, candidate, trash) : undefined;
  const [visible, setVisible] = useState(large);
  const [decoded, setDecoded] = useState<{ id: string; src: string }>();
  const [paintedId, setPaintedId] = useState<string>();
  const [failure, setFailure] = useState<{ id: string; src: string | undefined }>();
  const loaded = decoded?.id === id;
  const painted = paintedId === id;
  const failed = visible && (!thumbnails.length || (failure?.id === id && failure.src === src));
  const [attempt, setAttempt] = useState(0);

  // A new crop from layout or image recovery is not a selection change.
  useLayoutEffect(() => {
    if (selectionRadius !== undefined) {
      container?.parentElement?.removeAttribute('data-selection-motion');
    }
  }, [container, bounds.width, bounds.height, selectionRadius, failed]);

  useEffect(() => {
    if (!container || large) return;
    return observeImage(container, (preview) => {
      setVisible(true);
      // Bridge a cold tile with the already decoded viewer image while its own tier loads.
      if (preview) setDecoded((current) => (current?.id === id ? current : { id, src: preview }));
    });
  }, [container, large, id]);

  useEffect(() => {
    if (!visible || !src) return;
    let cancelled = false;
    const image = new window.Image();
    image.decoding = 'async';
    image.src = src;
    void image
      .decode()
      .then(() => {
        if (!cancelled) {
          commit();
          setDecoded({ id, src });
          setFailure(undefined);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          console.error('Photo preview could not be decoded', id, error);
          setFailure({ id, src });
        }
      });
    return () => {
      cancelled = true;
      image.removeAttribute('src');
    };
  }, [id, src, visible, attempt, commit]);

  useLayoutEffect(() => {
    if (!hash) return;
    const validity = isBlurhashValid(hash);
    if (!validity.result) {
      console.warn('Invalid photo BlurHash', id, validity.errorReason);
      return;
    }
    const context = canvasRef.current?.getContext('2d');
    if (!context) return;
    const image = context.createImageData(32, 32);
    image.data.set(decode(hash, 32, 32));
    context.putImageData(image, 0, 0);
  }, [hash, id]);

  return (
    <div
      ref={setContainer}
      style={failed ? undefined : (selection as React.CSSProperties)}
      data-crop={(!failed && !!selection?.['--selection-clip']) || undefined}
      data-selectable={selectionRadius !== undefined ? '' : undefined}
      data-fit={imageFit}
      className={cn('relative h-full w-full overflow-hidden bg-muted', className)}
    >
      {hash && !painted && (
        <canvas
          ref={canvasRef}
          width={32}
          height={32}
          className="absolute inset-0 h-full w-full"
          aria-hidden
        />
      )}
      {loaded && (
        <Image
          src={decoded.src}
          fill
          unoptimized
          alt={t('photoLabel', { id })}
          loading="eager"
          decoding="async"
          className={cn(
            'relative h-full w-full',
            !hash && 'transition-opacity motion-reduce:transition-none',
            imageFit === 'contain' ? 'object-contain' : 'object-cover',
            !painted && 'opacity-0',
          )}
          onLoad={() => {
            if (container) revealImages.delete(container);
            setPaintedId(id);
          }}
          onError={() => {
            console.error('Decoded photo preview could not be displayed', id, decoded.src);
            setFailure({ id, src: decoded.src });
          }}
        />
      )}
      {failed && (
        <MediaError
          thumbnail
          retry={() => {
            setFailure(undefined);
            setAttempt((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}
