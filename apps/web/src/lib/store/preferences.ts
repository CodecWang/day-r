import type { AppLocale } from '@/i18n/config';
import type { PhotoListQuery } from '@day-r/dto';

import type { MapSource } from '../map-source';
import type { AppSlice } from '../store';
import { defaultAlbumGrouping, type AlbumSlice } from './albums';
import type { SearchSlice } from './search';
import type { TaskSlice } from './tasks';

type GalleryPreferences = {
  arrangement: 'rows' | 'columns' | 'masonry' | 'grid' | 'square';
  photoSize: number;
  photoSpacing: number;
  photoRadius: number;
};

export type MapView = {
  query: string;
  center: [number, number];
  zoom: number;
  panel: number;
};

type Preferences = GalleryPreferences & {
  preferredTheme: string;
  sessionOwner: string | null;
  mapView: MapView | null;
  mapSource: MapSource;
  keyboardShortcuts: boolean;
  immersiveBrowsing: boolean;
  showPhotoTimeline: boolean;
  showFavoriteIndicators: boolean;
  showPhotoDetails: boolean;
  showDateGrouping: boolean;
  previousArrangement: Exclude<GalleryPreferences['arrangement'], 'square'>;
  language: AppLocale | undefined;
  material: 'glass' | 'solid';
  timeline: PhotoListQuery['timeline'];
  orderBy: PhotoListQuery['orderBy'];
  order: PhotoListQuery['order'];
};

export type PersistedPreferences = Preferences &
  Pick<AlbumSlice, 'albumGroupBy' | 'collapsedAlbumYears'> &
  Pick<SearchSlice, 'recentPhotoSearches'> &
  Pick<TaskSlice, 'taskNotifications'>;

export type PreferenceSlice = Preferences & {
  setPreferences: (value: Partial<PersistedPreferences>) => void;
};

const compactTouchDefaults =
  typeof window !== 'undefined' &&
  window.matchMedia?.('(pointer: coarse) and ((width < 40rem) or (height < 40rem))').matches;

export const galleryDefaults: GalleryPreferences = {
  arrangement: 'rows',
  photoSize: compactTouchDefaults ? 180 : 220,
  photoSpacing: 2,
  photoRadius: 0,
};

export const sortDefaults: Pick<Preferences, 'timeline' | 'orderBy' | 'order'> = {
  timeline: 'none',
  orderBy: 'timelineAt',
  order: 'desc',
};

export const photoSizeRange = { min: 100, max: 600, step: 20 };

const displayDefaults = {
  preferredTheme: 'system',
  keyboardShortcuts: true,
  immersiveBrowsing: true,
  showPhotoTimeline: !compactTouchDefaults,
  showFavoriteIndicators: false,
  showPhotoDetails: false,
  showDateGrouping: true,
  previousArrangement: 'rows',
  material: 'glass',
  ...sortDefaults,
  ...galleryDefaults,
} satisfies Partial<Preferences>;

export const interfaceDefaults = {
  ...displayDefaults,
  albumGroupBy: defaultAlbumGrouping,
} satisfies Partial<PersistedPreferences>;

export const createPreferenceSlice: AppSlice<PreferenceSlice> = (set) => ({
  ...displayDefaults,
  sessionOwner: null,
  mapView: null,
  mapSource: 'offline',
  language: undefined,
  setPreferences: (value) =>
    set((state) =>
      value.arrangement === 'square' && state.arrangement !== 'square'
        ? { ...value, previousArrangement: state.arrangement }
        : value,
    ),
});
