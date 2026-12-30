import { createContext, type RefObject } from 'react';

import type { FilterDraft } from '@/hooks/use-photo-filters';
import {
  photoFiltersSchema,
  photoListQuerySchema,
  type PhotoListQuery,
  type SemanticQuery,
} from '@day-r/dto';

import { encodeTagNameList } from './tag-name-url';

export const SEARCH_PATH = '/search';
export const searchRouteKeys = ['q', 'mode', 'place', 'broader', 'photo'] as const;
export type SearchQuery = Pick<PhotoListQuery, 'q' | 'mode' | 'place' | 'broader'>;
export type SearchSubmission = SearchQuery & SemanticQuery;

export function looksLikeFilename(term: string) {
  return /^(?:(?:img|dsc[fno]?|pxl|mvimg|screenshot)[_-]?\d+[\w.-]*|.+\.(?:jpe?g|png|webp|heic|heif|avif|gif|tiff?|bmp|dng|raw|cr[23]|nef|arw))$/i.test(
    term,
  );
}

type GalleryDepthKey = 'photoSearchDepth' | 'collectionDepth';

export function galleryHistoryDepth(key: GalleryDepthKey) {
  const depth: unknown = window.history.state?.[key];
  return typeof depth === 'number' && Number.isSafeInteger(depth) && depth > 0 ? depth : 0;
}

export function updateGalleryHistory(
  key: GalleryDepthKey,
  href: string,
  replace = false,
  viewer = false,
) {
  const depth = galleryHistoryDepth(key);
  // Next copies its own router state; forwarding it here bypasses URL synchronization.
  const state = {
    [key]: depth ? depth + (replace ? 0 : 1) : undefined,
    photoSearchText: key === 'photoSearchDepth' ? window.history.state?.photoSearchText : undefined,
    browseId: replace || viewer ? window.history.state?.browseId : undefined,
    galleryViewer: replace ? window.history.state?.galleryViewer : viewer,
  };
  if (replace) window.history.replaceState(state, '', href);
  else window.history.pushState(state, '', href);
}

export function updateViewerHistory(key: GalleryDepthKey, href: string, photo: string | null) {
  const viewing = new URLSearchParams(window.location.search).has('photo');
  if (!photo && window.history.state?.galleryViewer) {
    window.history.back();
    return;
  }
  updateGalleryHistory(key, href, viewing, !!photo);
}

export function returnFromCollection() {
  const depth = galleryHistoryDepth('collectionDepth');
  if (!depth) return false;
  window.history.go(-depth);
  return true;
}

export function navigateBackFromCollection(event: { preventDefault: () => void }) {
  if (returnFromCollection()) event.preventDefault();
}

export function searchHref(params: URLSearchParams) {
  const query = params.toString();
  return query ? `${SEARCH_PATH}?${query}` : SEARCH_PATH;
}

export function cameraSearchHref(make: string | null | undefined, model: string) {
  const params = new URLSearchParams();
  if (make?.trim()) params.set('cameraMake', make);
  params.set('cameraModel', model);
  return searchHref(params);
}

export function readPhotoSearch(params: URLSearchParams, tagIds: string[] = []) {
  const values = (key: string) => {
    const all = params.getAll(key);
    return all.length > 1 ? all : all[0];
  };
  const search = photoListQuerySchema.safeParse({
    q: values('q'),
    mode: values('mode'),
    place: values('place'),
    broader: values('broader'),
    timelineFrom: values('timelineFrom'),
    timelineTo: values('timelineTo'),
    personIds: values('personIds'),
    favorite: values('favorite'),
    rating: values('rating'),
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
  const { q, mode, place, broader } = search.data;
  return { query: { q, mode, place, broader }, draft };
}

export function withSearchFilters(params: URLSearchParams, draft: FilterDraft, tagNames: string[]) {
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
  return normalizeSearchMode(next);
}

export function normalizeSearchMode(params: URLSearchParams) {
  if (
    !['q', 'place', 'timelineFrom', 'timelineTo', 'rating', 'personIds', 'favorite'].some((key) =>
      params.has(key),
    )
  ) {
    params.delete('mode');
  }
  return params;
}

export function withSearchQuery(params: URLSearchParams, query: SearchSubmission) {
  // Use the same order as withSearchFilters so submission needs no follow-up history replacement.
  const filters = new URLSearchParams(params);
  for (const key of searchRouteKeys) filters.delete(key);
  for (const key of [
    'timelineFrom',
    'timelineTo',
    'rating',
    'ratingComparison',
    'personIds',
  ] as const) {
    const value = query[key];
    if (!value) continue;
    filters.delete(key);
    for (const item of Array.isArray(value) ? value : [value]) filters.append(key, item);
  }
  for (const key of new Set(params.keys())) params.delete(key);
  if (query.q) params.set('q', query.q);
  if (query.mode) params.set('mode', query.mode);
  if (query.place) params.set('place', query.place);
  for (const [key, value] of filters) params.append(key, value);
  return params;
}

export const SearchFilterContext = createContext<{
  markSearchEntry: () => void;
  markCollectionEntry: (href: string, source?: string) => void;
  open: boolean;
  fromShell: boolean;
  shellTriggerRef: RefObject<HTMLButtonElement | null>;
  show: (fromShell: boolean) => void;
  close: () => void;
} | null>(null);
