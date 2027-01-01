import { maxBatchIds } from '@day-r/dto';

export function canSelectPhotos(count: number) {
  return count > 0 && count <= maxBatchIds;
}

export type PhotoRange = {
  anchor: string;
  base: ReadonlySet<string>;
  result: Set<string>;
};

export function extendPhotoRange(
  orderedIds: string[],
  selected: ReadonlySet<string>,
  previous: PhotoRange | null,
  target: string,
  origin = target,
): PhotoRange {
  const continuing =
    previous &&
    orderedIds.includes(previous.anchor) &&
    previous.result.size === selected.size &&
    [...selected].every((id) => previous.result.has(id));
  const anchor = continuing ? previous.anchor : origin;
  // Rebuild from the pre-range selection so reversing direction can shrink the range.
  const base = continuing ? previous.base : selected;
  const start = orderedIds.indexOf(anchor);
  const end = orderedIds.indexOf(target);
  const result = new Set(base);
  for (let i = Math.min(start, end); i <= Math.max(start, end); i++) result.add(orderedIds[i]);
  return { anchor, base, result };
}
