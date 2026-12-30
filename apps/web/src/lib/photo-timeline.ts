import type { PhotoTimelineEntry } from '@day-r/dto';

export const PHOTO_SCROLL_INSET = 56;

export function firstVisiblePhoto(container: HTMLElement) {
  for (const tile of container.querySelectorAll<HTMLElement>('[data-photo-id]')) {
    const rect = tile.getBoundingClientRect();
    if (rect.bottom > PHOTO_SCROLL_INSET && rect.top < window.innerHeight) return tile;
  }
  return null;
}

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

export function sharedRowOffset(tile: HTMLElement) {
  const group = tile.closest<HTMLElement>('[data-photo-group]');
  if (!group?.dataset.photoGroup) return;
  const top = group.offsetTop;
  let first = group;
  while (
    first.previousElementSibling instanceof HTMLElement &&
    first.previousElementSibling.offsetTop === top
  ) {
    first = first.previousElementSibling;
  }
  if (
    first === group &&
    !(group.nextElementSibling instanceof HTMLElement && group.nextElementSibling.offsetTop === top)
  )
    return;
  const offset = first.querySelector<HTMLElement>('[data-photo-offset]')?.dataset.photoOffset;
  return offset === undefined ? undefined : Number(offset);
}

export function photoScrollTarget(gallery: HTMLElement, offset: number) {
  const tile = gallery.querySelector<HTMLElement>(`[data-photo-offset="${Math.floor(offset)}"]`);
  if (!tile) return;

  const rect = tile.getBoundingClientRect();
  if (!rect.height) return;
  const heading = tile.closest('[data-photo-group]')?.querySelector('h2');
  if (heading) {
    const bounds = heading.getBoundingClientRect();
    if (Math.abs(rect.top - bounds.bottom) < 1) {
      return { top: bounds.top + window.scrollY - PHOTO_SCROLL_INSET, heading };
    }
  }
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
  return { top: rect.top + window.scrollY - PHOTO_SCROLL_INSET + progress * (nextTop - rect.top) };
}
