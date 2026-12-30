'use client';

import { useIsPresent, useReducedMotion, type MotionValue } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import { useLayoutEffect, useRef, useState } from 'react';

import type { DecodedPhoto } from '@/hooks/use-viewer-image';
import { selectedPreviewRadius } from '@/lib/photo-previews';
import { cn } from '@/lib/utils';

import { MediaError } from '../feedback';
import { useViewerTouch } from './use-viewer-touch';
import { useViewerZoom, type ZoomMode } from './use-viewer-zoom';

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
  slide?: { offset: number; width: number };
  origin: ImageOrigin | null;
};

export function galleryImageOrigin(container: HTMLElement | null, id: string, scroll = false) {
  const tile = container?.querySelector<HTMLElement>(`[data-photo-id="${CSS.escape(id)}"]`);
  return tile ? readImageOrigin(tile, id, scroll) : null;
}

export function readImageOrigin(tile: HTMLElement, id: string, scroll: boolean): ImageOrigin {
  if (scroll) {
    const before = tile.getBoundingClientRect();
    const list = tile.closest<HTMLElement>('[data-photo-scroll]');
    if (list) {
      const clip = list.getBoundingClientRect();
      const style = getComputedStyle(list);
      const top = clip.top + (Number.parseFloat(style.scrollPaddingTop) || 0);
      const bottom = clip.bottom - (Number.parseFloat(style.scrollPaddingBottom) || 0);
      if (before.top < top || before.bottom > bottom) {
        list.scrollBy({
          top: (before.top + before.bottom - top - bottom) / 2,
          behavior: 'instant',
        });
      }
    } else {
      const headerBottom =
        tile.closest('main')?.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
      if (before.top < headerBottom || before.bottom > window.innerHeight) {
        tile.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    }
  }
  const tileBounds = tile.getBoundingClientRect();
  const image = tile.querySelector('img');
  const preview = tile.querySelector<HTMLElement>('[data-selectable]');
  const bounds = (preview ?? image)?.getBoundingClientRect() ?? tileBounds;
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
    fit:
      cropped || (preview?.dataset.fit ?? (image && getComputedStyle(image).objectFit)) === 'cover'
        ? 'cover'
        : 'contain',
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

function transitionHeight(ratio: number) {
  // Bound the unscaled layer's long edge even for panoramas on high-DPR screens.
  return 1000 / Math.max(1, ratio);
}

function imagePose(bounds: ImageBounds, ratio: number, fit: 'cover' | 'contain', radius = 0) {
  const height = (fit === 'cover' ? Math.max : Math.min)(bounds.width / ratio, bounds.height);
  const width = height * ratio;
  const x = bounds.x + (bounds.width - width) / 2;
  const y = bounds.y + (bounds.height - height) / 2;
  // Negative insets keep contain-mode gutters inside the thumbnail's crop mask.
  const vertical = ((height - bounds.height) / height) * 50;
  const horizontal = ((width - bounds.width) / width) * 50;
  const scale = height / transitionHeight(ratio);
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
  onSwipe,
  neighborImage,
  onTap,
  onClose,
  backdrop,
  canPrevious,
  canNext,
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
  onSwipe: (direction: number, offset: number) => boolean;
  neighborImage: (direction: number) => DecodedPhoto | undefined;
  onTap: () => void;
  onClose: () => void;
  backdrop: MotionValue<number>;
  canPrevious: boolean;
  canNext: boolean;
  interactive: boolean;
  closingOrigin: ImageOrigin | null | undefined;
  onFitted: () => void;
  onExitComplete: () => void;
}) {
  const t = useTranslations();
  const reduced = useReducedMotion();
  const present = useIsPresent();
  const [largeReady, setLargeReady] = useState(false);
  const [largeVisible, setLargeVisible] = useState(false);
  const [animation, setAnimation] = useState<{ src: string; failed: boolean }>();
  if (animation && animation.src !== animationSrc) setAnimation(undefined);
  const animated = !!animationSrc && animation?.src === animationSrc && !animation.failed;
  const [fitted, setFitted] = useState(!frame.origin || !!reduced);
  const image = frame.large ?? frame.base;
  const ratio = image.width / image.height;
  const baseHeight = transitionHeight(ratio);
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
  const touchesRef = useRef(new Map<number, { x: number; y: number }>());
  const enabled = interactive && fitted && !closing;
  const actualSize = zoomMode === 'actual' && fitted && !closing;
  const pinching = zoomMode === 'pinch' && fitted && !closing;
  const { zoom, shortcut } = useViewerZoom(
    panRef,
    touchesRef,
    bounds,
    image,
    zoomMode,
    enabled,
    onPinch,
  );
  const touch = useViewerTouch({
    enabled,
    touchesRef,
    zoom,
    zoomed: zoomMode !== 'fit',
    reduced: !!reduced,
    backdrop,
    canPrevious,
    canNext,
    onSwipe,
    onTap,
    onClose,
  });
  const neighbor =
    present && touch.peek && !pinching && !actualSize ? neighborImage(touch.peek) : undefined;
  useLayoutEffect(() => {
    const pan = panRef.current;
    if (!pan || !actualSize) return;
    pan.scrollLeft = (pan.scrollWidth - pan.clientWidth) / 2;
    pan.scrollTop = (pan.scrollHeight - pan.clientHeight) / 2;
  }, [actualSize, image.width, image.height]);
  return (
    <m.div
      ref={panRef}
      {...shortcut}
      className={cn(
        'absolute inset-0',
        actualSize && styles.pan,
        pinching && styles.pinch,
        enabled ? 'touch-none' : 'pointer-events-none',
      )}
      style={{ x: touch.x, y: touch.y }}
      onPointerDown={(event) => {
        if (event.pointerType === 'touch') return touch.down(event);
        if ((!actualSize && !pinching) || event.button !== 0) return;
        const pan = event.currentTarget;
        pan.setPointerCapture(event.pointerId);
        if (pinching) return;
        dragRef.current = { x: pan.scrollLeft + event.clientX, y: pan.scrollTop + event.clientY };
      }}
      onPointerMove={(event) => {
        if (event.pointerType === 'touch') return touch.move(event);
        const drag = dragRef.current;
        if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        event.currentTarget.scrollLeft = drag.x - event.clientX;
        event.currentTarget.scrollTop = drag.y - event.clientY;
      }}
      onPointerUp={touch.end}
      onPointerCancel={touch.end}
      onLostPointerCapture={(event) => {
        touch.end(event);
        dragRef.current = null;
      }}
      initial={{
        x: frame.slide
          ? frame.direction * frame.slide.width + frame.slide.offset
          : reduced || frame.origin
            ? 0
            : frame.direction * 48,
        opacity: frame.origin || frame.slide ? 1 : 0,
      }}
      animate={{ x: 0, opacity: 1 }}
      variants={{
        exit: (incoming: ViewerFrame) => ({
          x: reduced
            ? 0
            : incoming.slide
              ? -incoming.direction * incoming.slide.width
              : touch.x.get() - incoming.direction * 48,
          opacity: incoming.slide ? 1 : 0,
          transition: { duration: reduced ? 0 : 0.2 },
        }),
      }}
      exit="exit"
      transition={{ duration: reduced ? 0 : 0.2 }}
    >
      {neighbor && (
        <div
          aria-hidden="true"
          data-viewer-neighbor={neighbor.id}
          className="pointer-events-none absolute inset-y-0 w-full"
          style={{ left: `${touch.peek * 100}%` }}
        >
          <Image
            src={neighbor.src}
            alt=""
            fill
            unoptimized
            loading="eager"
            className="object-contain"
          />
        </div>
      )}
      <m.div
        data-viewer-image={frame.id}
        data-resolution={
          frame.large && (frame.large.src === frame.base.src || largeReady) ? 'lg' : 'md'
        }
        className={cn(
          actualSize ? 'relative' : 'absolute',
          'pointer-events-none overflow-hidden',
          styles.image,
        )}
        data-fitted={fitted}
        style={{
          width: actualSize
            ? image.width
            : fitted
              ? `min(100cqw, ${ratio * 100}cqh)`
              : ratio * baseHeight,
          height: fitted ? 'auto' : baseHeight,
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
