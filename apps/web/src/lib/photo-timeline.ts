import type { PhotoTimelineEntry } from '@day-r/dto';

export const PHOTO_SCROLL_INSET = 56;

export function timelineEntryAtOffset(entries: PhotoTimelineEntry[], offset: number) {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (entries[middle].offset <= offset) low = middle + 1;
    else high = middle;
  }
  return entries[Math.max(0, low - 1)];
}

export function photoScrollTop(gallery: HTMLElement, offset: number) {
  const tile = gallery.querySelector<HTMLElement>(`[data-photo-offset="${Math.floor(offset)}"]`);
  if (!tile || tile.getBoundingClientRect().height === 0) return undefined;

  const rect = tile.getBoundingClientRect();
  let first = Math.floor(offset);
  let last = first;
  let nextTop = rect.bottom;

  for (const other of gallery.querySelectorAll<HTMLElement>('[data-photo-offset]')) {
    const otherRect = other.getBoundingClientRect();
    const index = Number(other.dataset.photoOffset);
    if (Math.abs(otherRect.top - rect.top) < 1) {
      first = Math.min(first, index);
      last = Math.max(last, index);
    } else if (index > last && otherRect.top > rect.top) {
      nextTop = Math.min(nextTop, otherRect.top);
    }
  }

  const progress = (offset - first) / (last - first + 1);
  return rect.top + window.scrollY - PHOTO_SCROLL_INSET + progress * (nextTop - rect.top);
}
