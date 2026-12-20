'use client';

import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { useLayoutEffect, useRef, useState } from 'react';

import type { DecodedPhoto } from '@/hooks/use-viewer-image';
import { selectedPreviewRadius } from '@/lib/photo-previews';
import { cn } from '@/lib/utils';

import { MediaError } from '../feedback';
import { useTrackpadZoom, type ZoomMode } from './use-trackpad-zoom';

import styles from './photo-viewer.module.css';

export type ImageBounds = { x: number; y: number; width: number; height: number };
export type ImageOrigin = {
  bounds: ImageBounds;
  fit: 'cover' | 'contain';
  radius: number;
  tile: HTMLElement;
  thumbnail?: DecodedPhoto;
};
export type ViewerFrame = {
  id: string;
  base: DecodedPhoto;
  large?: DecodedPhoto;
  direction: number;
  origin: ImageOrigin | null;
};

export function readImageOrigin(tile: HTMLElement, id: string, scroll: boolean): ImageOrigin {
  const headerBottom =
    tile.closest('main')?.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
  const before = tile.getBoundingClientRect();
  if (scroll && (before.top < headerBottom || before.bottom > window.innerHeight)) {
    tile.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  }
  const tileBounds = tile.getBoundingClientRect();
  const image = tile.querySelector('img');
  const bounds = image?.getBoundingClientRect() ?? tileBounds;
  const scale = tileBounds.width ? bounds.width / tileBounds.width : 1;
  // clip-path doesn't change the measured box. The longer edge gives the visible inset.
  const inset = Math.max(
    0,
    (tileBounds.width - bounds.width) / 2,
    (tileBounds.height - bounds.height) / 2,
  );
  const cropped = inset > 0 && tileBounds.width !== tileBounds.height;
  const radius = Number.parseFloat(getComputedStyle(tile).borderTopLeftRadius);
  return {
    bounds: {
      x: tileBounds.x + inset,
      y: tileBounds.y + inset,
      width: tileBounds.width - 2 * inset,
      height: tileBounds.height - 2 * inset,
    },
    fit: cropped || (image && getComputedStyle(image).objectFit === 'cover') ? 'cover' : 'contain',
    radius: tile.hasAttribute('data-selected')
      ? selectedPreviewRadius(radius, scale)
      : radius * scale,
    tile,
    thumbnail:
      image?.complete && image.naturalWidth > 0
        ? {
            id,
            src: image.currentSrc,
            width: image.naturalWidth,
            height: image.naturalHeight,
            image,
          }
        : undefined,
  };
}

function imagePose(bounds: ImageBounds, ratio: number, fit: 'cover' | 'contain', radius = 0) {
  const height = (fit === 'cover' ? Math.max : Math.min)(bounds.width / ratio, bounds.height);
  const width = height * ratio;
  const x = bounds.x + (bounds.width - width) / 2;
  const y = bounds.y + (bounds.height - height) / 2;
  // Negative insets keep contain-mode gutters inside the thumbnail's crop mask.
  const vertical = ((height - bounds.height) / height) * 50;
  const horizontal = ((width - bounds.width) / width) * 50;
  const scale = height / 1000;
  return {
    x,
    y,
    scale,
    opacity: 1,
    clipPath: `inset(${vertical}% ${horizontal}% ${vertical}% ${horizontal}% round ${radius / scale}px)`,
  };
}

export function PhotoViewerImage({
  frame,
  animationSrc,
  bounds,
  zoomMode,
  onPinch,
  interactive,
  closingOrigin,
  onFitted,
  onExitComplete,
}: {
  frame: ViewerFrame;
  animationSrc?: string;
  bounds: ImageBounds;
  zoomMode: ZoomMode;
  onPinch: (active: boolean) => void;
  interactive: boolean;
  closingOrigin: ImageOrigin | null | undefined;
  onFitted: () => void;
  onExitComplete: () => void;
}) {
  const t = useTranslations();
  const reduced = useReducedMotion();
  const [largeReady, setLargeReady] = useState(false);
  const [largeVisible, setLargeVisible] = useState(false);
  const [animation, setAnimation] = useState<{ src: string; failed: boolean }>();
  if (animation && animation.src !== animationSrc) setAnimation(undefined);
  const animated = !!animationSrc && animation?.src === animationSrc && !animation.failed;
  const [fitted, setFitted] = useState(!frame.origin || !!reduced);
  const image = frame.large ?? frame.base;
  const ratio = image.width / image.height;
  const full = imagePose(bounds, ratio, 'contain');
  const start = frame.origin
    ? imagePose(frame.origin.bounds, ratio, frame.origin.fit, frame.origin.radius)
    : full;
  const destination = closingOrigin
    ? imagePose(closingOrigin.bounds, ratio, closingOrigin.fit, closingOrigin.radius)
    : full;
  const closing = closingOrigin !== undefined;
  if (closing && fitted) setFitted(false);
  const panRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const actualSize = zoomMode === 'actual' && fitted && !closing;
  const pinching = zoomMode === 'pinch' && fitted && !closing;
  useTrackpadZoom(panRef, bounds, image, zoomMode, interactive && fitted && !closing, onPinch);
  useLayoutEffect(() => {
    const pan = panRef.current;
    if (!pan || !actualSize) return;
    pan.scrollLeft = (pan.scrollWidth - pan.clientWidth) / 2;
    pan.scrollTop = (pan.scrollHeight - pan.clientHeight) / 2;
  }, [actualSize, image.width, image.height]);
  return (
    <m.div
      ref={panRef}
      className={`absolute inset-0 ${actualSize ? styles.pan : pinching ? styles.pinch : 'pointer-events-none'}`}
      onPointerDown={(event) => {
        if ((!actualSize && !pinching) || event.button !== 0 || event.pointerType === 'touch')
          return;
        const pan = event.currentTarget;
        pan.setPointerCapture(event.pointerId);
        if (pinching) return;
        dragRef.current = { x: pan.scrollLeft + event.clientX, y: pan.scrollTop + event.clientY };
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        event.currentTarget.scrollLeft = drag.x - event.clientX;
        event.currentTarget.scrollTop = drag.y - event.clientY;
      }}
      onLostPointerCapture={() => {
        dragRef.current = null;
      }}
      initial={{
        x: reduced || frame.origin ? 0 : frame.direction * 48,
        opacity: frame.origin ? 1 : 0,
      }}
      animate={{ x: 0, opacity: 1 }}
      variants={{
        exit: (direction: number) => ({
          x: reduced ? 0 : -direction * 48,
          opacity: 0,
          transition: { duration: reduced ? 0 : 0.2 },
        }),
      }}
      exit="exit"
      transition={{ duration: reduced ? 0 : 0.2 }}
    >
      <m.div
        data-viewer-image={frame.id}
        data-resolution={
          frame.large && (frame.large.src === frame.base.src || largeReady) ? 'lg' : 'md'
        }
        className={`${actualSize ? 'relative' : 'absolute'} overflow-hidden ${styles.image}`}
        data-fitted={fitted}
        style={{
          width: actualSize
            ? image.width
            : fitted
              ? `min(100cqw, ${ratio * 100}cqh)`
              : ratio * 1000,
          height: fitted ? 'auto' : 1000,
          aspectRatio: ratio,
          transformOrigin: '0 0',
        }}
        initial={reduced ? full : start}
        animate={{
          ...(closing && !reduced ? destination : full),
          opacity: closing && (!closingOrigin || reduced) ? 0 : 1,
        }}
        transition={{
          duration: reduced || fitted ? 0 : 0.36,
          ease: [0.22, 1, 0.36, 1],
        }}
        onAnimationComplete={() => {
          if (closing) onExitComplete();
          else {
            setFitted(true);
            onFitted();
          }
        }}
      >
        {!largeVisible && (
          <Image
            src={frame.base.src}
            hidden={animated}
            alt={t('photoLabel', { id: frame.id })}
            fill
            unoptimized
            sizes="100vw"
            loading="eager"
            className="object-contain"
          />
        )}
        {frame.large && frame.large.src !== frame.base.src && (
          <m.div
            hidden={animated}
            className="absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: largeReady ? 1 : 0 }}
            transition={{ duration: reduced ? 0 : 0.14 }}
            onAnimationComplete={() => {
              // Retire the thumbnail so fractional edges cannot blend with it.
              if (largeReady) setLargeVisible(true);
            }}
          >
            <Image
              src={frame.large.src}
              alt={largeVisible ? t('photoLabel', { id: frame.id }) : ''}
              aria-hidden={!largeVisible || undefined}
              fill
              unoptimized
              sizes="100vw"
              loading="eager"
              className="object-contain"
              onLoad={() => setLargeReady(true)}
            />
          </m.div>
        )}
        {animationSrc &&
          (animation?.failed ? (
            <div className="pointer-events-auto absolute inset-x-0 bottom-4">
              <MediaError retry={() => setAnimation(undefined)} />
            </div>
          ) : (
            <Image
              key={animationSrc}
              src={animationSrc}
              alt={animated ? t('photoLabel', { id: frame.id }) : ''}
              fill
              unoptimized
              loading="eager"
              className={cn('object-contain', !animated && 'opacity-0')}
              onLoad={() => setAnimation({ src: animationSrc, failed: false })}
              onError={() => setAnimation({ src: animationSrc, failed: true })}
            />
          ))}
      </m.div>
    </m.div>
  );
}
