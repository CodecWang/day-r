import type { AppSlice } from '../store';

export type SearchCollection = {
  kind: 'tag' | 'album' | 'person';
  id: string;
  name: string | null;
};

type RecentPhotoSearch = string | SearchCollection;

export type SearchSlice = {
  recentPhotoSearches: RecentPhotoSearch[];
  rememberPhotoSearch: (entry: RecentPhotoSearch) => void;
  forgetPhotoSearch: (entry?: RecentPhotoSearch) => void;
};

export function photoSearchKey(item: RecentPhotoSearch) {
  return typeof item === 'string' ? `text:${item.toLowerCase()}` : `${item.kind}:${item.id}`;
}

export const createSearchSlice: AppSlice<SearchSlice> = (set) => ({
  recentPhotoSearches: [],
  rememberPhotoSearch: (entry) =>
    set(({ recentPhotoSearches }) => ({
      recentPhotoSearches: [
        entry,
        ...recentPhotoSearches.filter((item) => photoSearchKey(item) !== photoSearchKey(entry)),
      ].slice(0, 5),
    })),
  forgetPhotoSearch: (entry) =>
    set(({ recentPhotoSearches }) => ({
      recentPhotoSearches:
        entry === undefined
          ? []
          : recentPhotoSearches.filter((item) => photoSearchKey(item) !== photoSearchKey(entry)),
    })),
});
