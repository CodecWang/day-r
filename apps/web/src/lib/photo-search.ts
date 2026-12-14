import { createContext, type RefObject } from 'react';

import type { FilterDraft } from '@/hooks/use-photo-filters';
import { photoFiltersSchema, photoSearchQuerySchema, type PhotoSearchQuery } from '@day-r/dto';

import { encodeTagNameList } from './tag-name-url';

export const SEARCH_PATH = '/search';
export const searchRouteKeys = ['q', 'photo'] as const;

type GalleryDepthKey = 'photoSearchDepth' | 'albumDepth';

export function galleryHistoryDepth(key: GalleryDepthKey) {
  const depth: unknown = window.history.state?.[key];
  return typeof depth === 'number' && Number.isSafeInteger(depth) && depth > 0 ? depth : 0;
}

export function updateGalleryHistory(key: GalleryDepthKey, href: string, replace = false) {
  const depth = galleryHistoryDepth(key);
  // Next copies its own router state; forwarding it here bypasses URL synchronization.
  const state = {
    [key]: depth ? depth + (replace ? 0 : 1) : undefined,
  };
  if (replace) window.history.replaceState(state, '', href);
  else window.history.pushState(state, '', href);
}

export function navigateBackFromAlbum(event: { preventDefault: () => void }) {
  const depth = galleryHistoryDepth('albumDepth');
  if (!depth) return;
  event.preventDefault();
  window.history.go(-depth);
}

export function searchHref(params: URLSearchParams) {
  const query = params.toString();
  return query ? `${SEARCH_PATH}?${query}` : SEARCH_PATH;
}

export function readPhotoSearch(params: URLSearchParams, tagIds: string[] = []) {
  const values = (key: string) => {
    const all = params.getAll(key);
    return all.length > 1 ? all : all[0];
  };
  const search = photoSearchQuerySchema.safeParse({
    q: values('q'),
  });
  const filterParams = new URLSearchParams(params);
  for (const key of searchRouteKeys) filterParams.delete(key);
  filterParams.delete('tags');
  if (tagIds.length) {
    filterParams.delete('tagIds');
    for (const tagId of tagIds) filterParams.append('tagIds', tagId);
  }
  const comparison = values('ratingComparison');
  filterParams.delete('ratingComparison');
  const filters = photoFiltersSchema.safeParse(
    Object.fromEntries(
      [...filterParams.keys()].map((key) => {
        const all = filterParams.getAll(key);
        return [key, all.length > 1 ? all : all[0]];
      }),
    ),
  );
  if (
    !search.success ||
    !filters.success ||
    (comparison !== undefined &&
      comparison !== 'gte' &&
      comparison !== 'eq' &&
      comparison !== 'lte') ||
    (filters.data.rating &&
      (filters.data.rating.length !== 1 || filters.data.rating[0] === 'unrated'))
  ) {
    return null;
  }
  const draft: FilterDraft = Object.fromEntries(
    Object.entries(filters.data).map(([key, value]) => [
      key,
      Array.isArray(value) ? filterParams.getAll(key) : String(value),
    ]),
  );
  if (comparison) draft.ratingComparison = comparison;
  return { query: search.data, draft };
}

export function withSearchFilters(
  params: URLSearchParams,
  draft: FilterDraft,
  tagNames: string[],
) {
  const next = new URLSearchParams();
  for (const key of searchRouteKeys) {
    for (const value of params.getAll(key)) next.append(key, value);
  }
  for (const [key, value] of Object.entries(draft)) {
    if (key === 'tagIds') continue;
    if (key === 'ratingComparison' && !draft.rating?.length) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item) next.append(key, item);
    }
  }
  if (tagNames.length) next.set('tags', encodeTagNameList(tagNames));
  return next;
}

export function withSearchQuery(
  params: URLSearchParams,
  query: PhotoSearchQuery,
  tagName?: string,
) {
  for (const key of searchRouteKeys) params.delete(key);
  if (query.q) params.set('q', query.q);
  if (tagName !== undefined) {
    for (const key of ['tagIds', 'tagMatch', 'untagged']) params.delete(key);
    params.set('tags', encodeTagNameList([tagName]));
  }
  return params;
}

export const SearchFilterContext = createContext<{
  open: boolean;
  fromShell: boolean;
  shellTriggerRef: RefObject<HTMLButtonElement | null>;
  show: (fromShell: boolean) => void;
  close: () => void;
} | null>(null);
