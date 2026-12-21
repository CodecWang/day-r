'use client';

import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useFormatter, useTranslations } from 'next-intl';
import { Slider } from 'radix-ui';
import { useEffect, useRef, useState, type RefObject } from 'react';

import { PHOTO_SCROLL_INSET, sharedRowOffset, timelineEntryAtOffset } from '@/lib/photo-timeline';
import { cn } from '@/lib/utils';
import type { PhotoTimelineEntry } from '@day-r/dto';

import { morphTransition } from '../ui/morph-origin';

function useVisiblePhotoOffset(gallery: RefObject<HTMLDivElement | null>, total: number) {
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const element = gallery.current;
    if (!element) return;

    const visible = new Set<HTMLElement>();
    let frame = 0;

    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let first = Infinity;
        let last = 0;
        let top = Infinity;
        let topTile: HTMLElement | undefined;
        let height = 1;
        let lastPhotoVisible = false;
        for (const tile of visible) {
          const rect = tile.getBoundingClientRect();
          if (
            rect.bottom <= PHOTO_SCROLL_INSET ||
            rect.top >= window.innerHeight ||
            !tile.isConnected
          )
            continue;
          const index = Number(tile.dataset.photoOffset);
          if (index === total - 1) lastPhotoVisible = true;
          if (rect.top < top - 1) {
            topTile = tile;
            first = last = index;
            top = rect.top;
            height = rect.height;
          } else if (Math.abs(rect.top - top) < 1) {
            first = Math.min(first, index);
            last = Math.max(last, index);
          }
        }
        if (!topTile) return;
        const shared = sharedRowOffset(topTile);
        if (shared !== undefined) {
          setOffset(shared);
          return;
        }
        const progress = Math.max(0, Math.min(1, (PHOTO_SCROLL_INSET - top) / height));
        const atEnd =
          lastPhotoVisible &&
          window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
        setOffset(atEnd ? total - 1 : Math.min(total - 1, first + progress * (last - first + 1)));
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (!(target instanceof HTMLElement)) continue;
          if (isIntersecting) visible.add(target);
          else visible.delete(target);
        }
        update();
      },
      { rootMargin: `-${PHOTO_SCROLL_INSET}px 0px 0px` },
    );

    let tiles = new Set<HTMLElement>();
    const observeTiles = () => {
      const next = new Set(element.querySelectorAll<HTMLElement>('[data-photo-offset]'));
      for (const tile of tiles) {
        if (!next.has(tile)) {
          observer.unobserve(tile);
          visible.delete(tile);
        }
      }
      for (const tile of next) if (!tiles.has(tile)) observer.observe(tile);
      tiles = next;
      update();
    };
    const mutations = new MutationObserver(observeTiles);
    mutations.observe(element, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-photo-offset'],
    });

    const resize = new ResizeObserver(update);
    resize.observe(element);
    observeTiles();
    window.addEventListener('scroll', update, { passive: true });

    return () => {
      mutations.disconnect();
      resize.disconnect();
      observer.disconnect();
      window.removeEventListener('scroll', update);
      cancelAnimationFrame(frame);
    };
  }, [gallery, total]);

  return offset;
}

export function useGalleryOverflow(gallery: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const element = gallery.current;
    if (!enabled || !element) return;
    const update = () =>
      setOverflow(element.getBoundingClientRect().height + PHOTO_SCROLL_INSET > window.innerHeight);
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [gallery, enabled]);

  return overflow;
}

function useTimelineReveal(railRef: RefObject<HTMLSpanElement | null>) {
  const minDistance = 75;
  const [active, setActive] = useState(false);
  const [touch, setTouch] = useState(false);
  const [hover, setHover] = useState<number>();

  useEffect(() => {
    const coarse = window.matchMedia('(any-pointer: coarse)');
    let touchInput: boolean;
    const updateInput = (event?: PointerEvent) => {
      const next = event ? event.pointerType === 'touch' : coarse.matches;
      const changed = next !== touchInput;
      if (changed) {
        touchInput = next;
        setTouch(next);
        setHover(undefined);
      }
      const rail = railRef.current;
      if (!rail || event?.pointerType !== 'mouse' || event.type !== 'pointermove') return;
      // The first mouse movement on a hybrid device can land on the photo under the rail.
      if (!changed && (!(event.target instanceof Node) || !rail.contains(event.target))) return;
      const rect = rail.getBoundingClientRect();
      if (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      ) {
        setHover((event.clientY - rect.top) / rect.height);
      }
    };
    const resetInput = () => updateInput();
    resetInput();
    let lastY = window.scrollY;
    let lastTime = performance.now();
    let timeout: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      const now = performance.now();
      const distance = Math.abs(window.scrollY - lastY);
      const elapsed = Math.max(16, Math.min(100, now - lastTime));
      if (touchInput || (distance >= minDistance && distance / elapsed >= 0.7)) {
        setActive(true);
        clearTimeout(timeout);
        timeout = setTimeout(() => setActive(false), touchInput ? 1500 : 1000);
      }
      if (now - lastTime >= 80 || distance >= minDistance) {
        lastY = window.scrollY;
        lastTime = now;
      }
    };

    coarse.addEventListener('change', resetInput);
    window.addEventListener('pointermove', updateInput, { passive: true });
    window.addEventListener('pointerdown', updateInput, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearTimeout(timeout);
      coarse.removeEventListener('change', resetInput);
      window.removeEventListener('pointermove', updateInput);
      window.removeEventListener('pointerdown', updateInput);
      window.removeEventListener('scroll', onScroll);
    };
  }, [railRef]);
  return { scrolling: active, touch, hover, clearHover: () => setHover(undefined) };
}

export function PhotoTimeline({
  entries,
  total,
  gallery,
  pendingOffset,
  orderLabel,
  onJump,
  sidebarOpen = false,
}: {
  entries: PhotoTimelineEntry[];
  total: number;
  gallery: RefObject<HTMLDivElement | null>;
  pendingOffset?: number;
  orderLabel: string;
  onJump: (offset: number) => void;
  sidebarOpen?: boolean;
}) {
  const t = useTranslations();
  const reducedMotion = useReducedMotion();
  const format = useFormatter();
  const current = useVisiblePhotoOffset(gallery, total);
  const railRef = useRef<HTMLSpanElement>(null);
  const { scrolling, touch, hover, clearHover } = useTimelineReveal(railRef);
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<number>();
  const pointerRef = useRef<{ id: number; offset: number; startY: number } | null>(null);
  const [height, setHeight] = useState(0);
  const max = total - 1;
  const clamp = (offset: number) => Math.max(0, Math.min(max, offset));
  const value = clamp(draft ?? pendingOffset ?? current);
  const active = clamp(draft ?? (hover === undefined ? (pendingOffset ?? current) : hover * max));
  const revealed = hover !== undefined || draft !== undefined || focused || scrolling;
  const label = (offset: number) =>
    format.dateTime(new Date(`${timelineEntryAtOffset(entries, offset).month}-01T00:00:00Z`), {
      year: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });

  useEffect(() => {
    const element = railRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const yearLabels: PhotoTimelineEntry[] = [];
  let lastLabel = -Infinity;
  for (let i = 0; i < entries.length; i++) {
    if (i > 0 && entries[i].month.slice(0, 4) === entries[i - 1].month.slice(0, 4)) continue;
    const y = (entries[i].offset / max) * height;
    if (y - lastLabel < 24) continue;
    lastLabel = y;
    yearLabels.push(entries[i]);
  }

  const resetPointer = () => {
    pointerRef.current = null;
    setDraft(undefined);
  };

  return (
    <m.aside
      data-slot="photo-timeline"
      data-visible={revealed}
      initial={false}
      animate={{ right: sidebarOpen ? 320 : 0 }}
      transition={reducedMotion ? { duration: 0 } : morphTransition}
      className={cn(
        'fixed inset-y-20 right-0 z-20 w-16 transition-opacity duration-200 motion-reduce:transition-none',
        touch && 'pointer-events-none',
        revealed ? 'opacity-100' : 'opacity-0',
      )}
    >
      <Slider.Root
        ref={railRef}
        className="relative flex h-full w-full cursor-ns-resize touch-none flex-col items-end pr-1.5 select-none"
        orientation="vertical"
        inverted
        max={max}
        step={0.001}
        value={[value]}
        onValueChange={([next]) => {
          if (pointerRef.current) {
            pointerRef.current.offset = next;
            setDraft(next);
          }
        }}
        onKeyDown={(event) => {
          const keys: Record<string, number> = {
            Home: 0,
            End: max,
            ArrowDown: value + 1,
            ArrowRight: value + 1,
            ArrowUp: value - 1,
            ArrowLeft: value - 1,
            PageDown: value + 10,
            PageUp: value - 10,
          };
          if (event.key in keys) {
            event.preventDefault();
            onJump(clamp(keys[event.key]));
          }
        }}
        onFocus={(event) => setFocused(event.target.matches(':focus-visible'))}
        onBlur={() => setFocused(false)}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) {
            event.preventDefault();
            return;
          }
          pointerRef.current = { id: event.pointerId, offset: value, startY: event.clientY };
          setDraft(value);
        }}
        onPointerUp={(event) => {
          const pointer = pointerRef.current;
          if (
            pointer?.id === event.pointerId &&
            (event.pointerType !== 'touch' || Math.abs(event.clientY - pointer.startY) >= 4)
          ) {
            onJump(clamp(pointer.offset));
          }
          if (event.pointerType !== 'mouse') clearHover();
        }}
        onPointerLeave={clearHover}
        onTouchEnd={(event) => {
          // A touch jump must not synthesize a click on the photo underneath.
          event.preventDefault();
        }}
        onLostPointerCapture={resetPointer}
        onPointerCancel={resetPointer}
      >
        <Slider.Track
          data-slot="photo-timeline-track"
          className="pointer-events-none relative h-full w-px bg-muted-foreground/45 dark:bg-border"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-1.5">
          {yearLabels.map(({ month, offset }) => (
            <span
              key={month}
              className="absolute right-0 flex -translate-y-1/2 items-center gap-1 rounded-sm bg-background/70 px-1 text-xs whitespace-nowrap text-foreground/75 tabular-nums"
              style={{ top: `${(offset / max) * 100}%` }}
            >
              {month.slice(0, 4)}
              <span className="w-1 border-t border-foreground/35" />
            </span>
          ))}
        </div>
        <Slider.Thumb
          aria-label={t('photoTimelineLabel', { date: orderLabel })}
          aria-valuetext={label(value)}
          className={cn(
            'relative right-[-0.28125rem] block rounded-full bg-primary ring-2 ring-background outline-none before:absolute focus-visible:ring-ring',
            touch
              ? 'h-7 w-3 before:top-1/2 before:right-0 before:size-10 before:-translate-y-1/2'
              : 'size-2.5 before:-inset-2',
            touch && revealed && 'pointer-events-auto',
          )}
        />
        <span
          data-slot="photo-timeline-label"
          aria-hidden="true"
          className={cn(
            'material-surface pointer-events-none absolute rounded-md border px-2 py-1 text-xs whitespace-nowrap text-popover-foreground shadow-sm',
            touch && draft !== undefined
              ? 'right-16 -translate-y-full'
              : 'right-5 -translate-y-1/2',
          )}
          style={{ top: `${(active / max) * 100}%` }}
        >
          {label(active)}
        </span>
      </Slider.Root>
    </m.aside>
  );
}
