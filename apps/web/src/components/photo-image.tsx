'use client';

import { useEffect, useRef, useState } from 'react';
import { decode, isBlurhashValid } from 'blurhash';
import Image from 'next/image';
import { thumbnailUrl } from '@/lib/api';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

export function PhotoImage({
  id,
  hash,
  large = false,
  className,
  fit,
}: {
  id: string;
  hash?: string;
  large?: boolean;
  className?: string;
  fit?: 'cover' | 'contain';
}) {
  const t = useTranslations();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!hash) return;
    const validity = isBlurhashValid(hash);
    if (!validity.result) {
      console.warn('Invalid photo BlurHash', id, validity.errorReason);
      return;
    }
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const image = context.createImageData(32, 32);
    image.data.set(decode(hash, 32, 32));
    context.putImageData(image, 0, 0);
  }, [hash, id]);

  return (
    <div className={cn('relative h-full w-full overflow-hidden bg-muted', className)}>
      {hash && !loaded && (
        <canvas
          ref={canvas}
          width={32}
          height={32}
          className="absolute inset-0 h-full w-full"
          aria-hidden
        />
      )}
      {!failed && (
        <Image
          key={attempt}
          src={thumbnailUrl(id, large ? 'lg' : 'md')}
          fill
          unoptimized
          sizes={large ? '100vw' : '(max-width: 640px) 50vw, 25vw'}
          alt={t('photoLabel', { id })}
          loading={large ? 'eager' : 'lazy'}
          decoding="async"
          className={cn(
            'relative h-full w-full transition-opacity',
            (fit ?? (large ? 'contain' : 'cover')) === 'contain'
              ? 'object-contain'
              : 'object-cover',
            !loaded && 'opacity-0',
          )}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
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
              setFailed(false);
              setLoaded(false);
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
