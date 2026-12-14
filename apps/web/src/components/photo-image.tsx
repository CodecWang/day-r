'use client';

import { decode, isBlurhashValid } from 'blurhash';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { usePreviewBounds, usePreviewCandidate } from '@/hooks/use-preview-candidate';
import { thumbnailUrl } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { ThumbnailDto } from '@day-r/dto';

export function PhotoImage({
  id,
  hash,
  large = false,
  className,
  fit,
  thumbnails,
}: {
  id: string;
  hash?: string;
  large?: boolean;
  className?: string;
  fit?: 'cover' | 'contain';
  thumbnails: ThumbnailDto[];
}) {
  const t = useTranslations();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const bounds = usePreviewBounds(container);
  const imageFit = fit ?? (large ? 'contain' : 'cover');
  const { candidate, commit } = usePreviewCandidate(id, thumbnails, bounds, imageFit);
  const src = candidate ? thumbnailUrl(id, candidate) : undefined;
  const [visible, setVisible] = useState(large);
  const [decoded, setDecoded] = useState<{ id: string; src: string }>();
  const [paintedId, setPaintedId] = useState<string>();
  const [failure, setFailure] = useState<{ id: string; src: string | undefined }>();
  const loaded = decoded?.id === id;
  const painted = paintedId === id;
  const failed = visible && (!thumbnails.length || (failure?.id === id && failure.src === src));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!container || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [container, visible]);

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
          loading={large ? 'eager' : 'lazy'}
          decoding="async"
          className={cn(
            'relative h-full w-full',
            !hash && 'transition-opacity motion-reduce:transition-none',
            imageFit === 'contain' ? 'object-contain' : 'object-cover',
            !painted && 'opacity-0',
          )}
          onLoad={() => setPaintedId(id)}
          onError={() => {
            console.error('Decoded photo preview could not be displayed', id, decoded.src);
            setFailure({ id, src: decoded.src });
          }}
        />
      )}
      {failed && (
        <span
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 p-2 text-center text-xs text-muted-foreground"
          role="alert"
        >
          {t('imageError')}
          <button
            className="pointer-events-auto underline"
            onClick={(event) => {
              event.stopPropagation();
              setFailure(undefined);
              setAttempt((value) => value + 1);
            }}
          >
            {t('retry')}
          </button>
        </span>
      )}
    </div>
  );
}
