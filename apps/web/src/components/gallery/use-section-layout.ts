import { useLayoutEffect, useRef } from 'react';

import { useShortcut } from '@/hooks/use-shortcut';
import { firstVisiblePhoto, PHOTO_SCROLL_INSET } from '@/lib/photo-timeline';
import { photoSizeRange, useAppStore } from '@/lib/store';
import type { PhotoGroupDto } from '@day-r/dto';

export function useThumbnailResize(
  sectionsRef: React.RefObject<HTMLDivElement | null>,
  photoSize: number,
  canResize: boolean,
) {
  const setPreferences = useAppStore((state) => state.setPreferences);
  const sizeAnchorRef = useRef<{ id: string; top: number; focused: boolean } | null>(null);
  const sizeShortcut = useShortcut(
    'gallery',
    '[ ]',
    (key) => {
      const { min, max, step } = photoSizeRange;
      const next = Math.min(max, Math.max(min, photoSize + (key === ']' ? step : -step)));
      if (next === photoSize) return true;
      const container = sectionsRef.current;
      if (!container) return false;
      const focused = container.querySelector<HTMLElement>('[data-photo-id]:focus-within');
      const rect = focused?.getBoundingClientRect();
      const anchor =
        rect && rect.bottom > PHOTO_SCROLL_INSET && rect.top < window.innerHeight
          ? focused
          : firstVisiblePhoto(container);
      if (anchor?.dataset.photoId) {
        sizeAnchorRef.current = {
          id: anchor.dataset.photoId,
          top: anchor.getBoundingClientRect().top,
          focused: anchor === focused,
        };
      }
      setPreferences({ photoSize: next });
      return true;
    },
    () => canResize,
  );

  useLayoutEffect(() => {
    const anchor = sizeAnchorRef.current;
    if (!anchor) return;
    sizeAnchorRef.current = null;
    const restore = () => {
      const tile = sectionsRef.current?.querySelector<HTMLElement>(
        `[data-photo-id="${CSS.escape(anchor.id)}"]`,
      );
      if (!tile) return;
      if (anchor.focused && document.activeElement === document.body) {
        tile
          .querySelector<HTMLButtonElement>('[data-photo-action]')
          ?.focus({ preventScroll: true });
      }
      // WebKit truncates fractional scroll deltas, which can drift on repeated resizes.
      const delta = Math.round(tile.getBoundingClientRect().top - anchor.top);
      if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
    };
    restore();
    const frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, [photoSize, sectionsRef]);
  return canResize ? sizeShortcut['aria-keyshortcuts'] : undefined;
}
export function useGroupAlignment(
  sectionsRef: React.RefObject<HTMLDivElement | null>,
  groups: PhotoGroupDto[],
  photoSpacing: number,
) {
  const grouped =
    groups.length > 1 && !groups.some(({ title }) => title === 'metadata' || title === 'visual');
  const groupKeys = groups.map((group) => group.title).join('|');
  useLayoutEffect(() => {
    const container = sectionsRef.current;
    if (!container) return;
    if (!grouped) {
      container
        .querySelector<HTMLElement>(':scope > section > h2')
        ?.style.removeProperty('--date-inset');
      return;
    }
    const headings = container.querySelectorAll<HTMLElement>(':scope > section > h2');
    const nearby = new Set<HTMLElement>();
    const align = () => {
      if (!nearby.size) return;
      const left = headings[0].offsetLeft;
      const positions = Array.from(nearby, (heading) => ({
        heading,
        inset: heading.offsetLeft === left ? '1rem' : '0px',
      }));
      for (const { heading, inset } of positions) {
        if (heading.style.getPropertyValue('--date-inset') !== inset) {
          heading.style.setProperty('--date-inset', inset);
        }
      }
    };
    // IntersectionObserver runs after paint. Position the initial rows before the first frame.
    const margin = 400;
    const bottom = window.innerHeight + margin;
    let start = 0;
    let end = headings.length;
    // Wrapped rows stay in document order, even when restoring a deep scroll position.
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      if (headings[mid].getBoundingClientRect().bottom < -margin) start = mid + 1;
      else end = mid;
    }
    for (let i = start; i < headings.length; i++) {
      if (headings[i].getBoundingClientRect().top > bottom) break;
      nearby.add(headings[i]);
    }
    align();
    const resize = new ResizeObserver(align);
    // Observe headings, not whole date sections that can span many screens.
    const visibility = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (!(target instanceof HTMLElement)) continue;
          if (isIntersecting) {
            nearby.add(target);
            target.style.setProperty('--date-duration', '200ms');
            resize.observe(target);
          } else if (nearby.delete(target)) {
            resize.unobserve(target);
          }
        }
      },
      { rootMargin: `${margin}px 0px` },
    );
    resize.observe(container);
    headings.forEach((heading) => visibility.observe(heading));
    return () => {
      visibility.disconnect();
      resize.disconnect();
    };
  }, [grouped, groupKeys, photoSpacing, sectionsRef]);
  return grouped;
}
