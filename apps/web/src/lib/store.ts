import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { locales, type AppLocale } from '@/i18n/config';
import type { AlbumListQuery, PhotoListQuery, TaskDto } from '@day-r/dto';

import { restoreMapSource, type MapSource } from './map-source';

type GalleryPreferences = {
  arrangement: 'rows' | 'columns' | 'masonry' | 'grid' | 'square';
  photoSize: number;
  photoSpacing: number;
  photoRadius: number;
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

export const ALBUM_PICKER_PHOTO_SIZE = 160;

export type SearchCollection = {
  kind: 'tag' | 'album' | 'person';
  id: string;
  name: string | null;
};

type RecentPhotoSearch = string | SearchCollection;

export type MapView = {
  query: string;
  center: [number, number];
  zoom: number;
  panel: number;
};

function validMapView(value: unknown): value is MapView {
  return (
    !!value &&
    typeof value === 'object' &&
    'query' in value &&
    typeof value.query === 'string' &&
    'center' in value &&
    Array.isArray(value.center) &&
    value.center.length === 2 &&
    value.center.every(Number.isFinite) &&
    Math.abs(value.center[0]) <= 180 &&
    Math.abs(value.center[1]) <= 90 &&
    'zoom' in value &&
    typeof value.zoom === 'number' &&
    value.zoom >= -2 &&
    value.zoom <= 18 &&
    'panel' in value &&
    typeof value.panel === 'number' &&
    [0, 1, 2].includes(value.panel)
  );
}

export function photoSearchKey(item: RecentPhotoSearch) {
  return typeof item === 'string' ? `text:${item.toLowerCase()}` : `${item.kind}:${item.id}`;
}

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
  albumGroupBy: AlbumListQuery['groupBy'];
  collapsedAlbumYears: string[];
  timeline: PhotoListQuery['timeline'];
  orderBy: PhotoListQuery['orderBy'];
  order: PhotoListQuery['order'];
  taskNotifications: TaskDto[];
  recentPhotoSearches: RecentPhotoSearch[];
};

export const sortDefaults: Pick<Preferences, 'timeline' | 'orderBy' | 'order'> = {
  timeline: 'none',
  orderBy: 'timelineAt',
  order: 'desc',
};

type State = Preferences & {
  albumSlides: Record<string, { albumId: string; firstId: string }>;
  setAlbumSlide: (group: string, albumId: string, firstId: string) => void;
  viewerActive: boolean;
  setViewerActive: (active: boolean) => void;
  selected: string[];
  selectionScope: string;
  explicitSelection: boolean;
  enterSelection: (scope: string) => void;
  setPreferences: (value: Partial<Preferences>) => void;
  togglePhoto: (id: string, scope: string) => void;
  selectPhotos: (ids: string[], scope: string) => void;
  clearSelection: () => void;
  notifyTasks: (tasks: TaskDto[]) => void;
  acknowledgeTasks: (ids: string[]) => void;
  rememberPhotoSearch: (entry: RecentPhotoSearch) => void;
  forgetPhotoSearch: (entry?: RecentPhotoSearch) => void;
};

export const photoSizeRange = { min: 100, max: 600, step: 20 };

export const interfaceDefaults = {
  preferredTheme: 'system',
  keyboardShortcuts: true,
  immersiveBrowsing: true,
  showPhotoTimeline: !compactTouchDefaults,
  showFavoriteIndicators: false,
  showPhotoDetails: false,
  showDateGrouping: true,
  previousArrangement: 'rows',
  material: 'glass',
  albumGroupBy: 'year',
  ...sortDefaults,
  ...galleryDefaults,
} satisfies Partial<Preferences>;

function migrateShortcutPreference(saved: object) {
  if (!('singleKeyShortcuts' in saved)) return saved;
  const { singleKeyShortcuts, ...preferences } = saved;
  return typeof singleKeyShortcuts === 'boolean'
    ? { keyboardShortcuts: singleKeyShortcuts, ...preferences }
    : preferences;
}

export const useAppStore = create<State>()(
  persist(
    (set) => ({
      ...interfaceDefaults,
      sessionOwner: null,
      mapView: null,
      mapSource: 'offline',
      language: undefined,
      collapsedAlbumYears: [],
      albumSlides: {},
      setAlbumSlide: (group, albumId, firstId) =>
        set(({ albumSlides }) => ({
          albumSlides: { ...albumSlides, [group]: { albumId, firstId } },
        })),
      viewerActive: false,
      setViewerActive: (viewerActive) => set({ viewerActive }),
      taskNotifications: [],
      recentPhotoSearches: [],
      selected: [],
      selectionScope: '',
      explicitSelection: false,
      enterSelection: (scope) =>
        set({ selected: [], selectionScope: scope, explicitSelection: true }),
      setPreferences: (value) =>
        set((state) =>
          value.arrangement === 'square' && state.arrangement !== 'square'
            ? { ...value, previousArrangement: state.arrangement }
            : value,
        ),
      togglePhoto: (id, scope) =>
        set((state) => {
          const selected = state.selectionScope === scope ? state.selected : [];
          return {
            selectionScope: scope,
            selected: selected.includes(id)
              ? selected.filter((item) => item !== id)
              : [...selected, id],
          };
        }),
      selectPhotos: (ids, scope) => set({ selected: ids, selectionScope: scope }),
      clearSelection: () => set({ selected: [], selectionScope: '', explicitSelection: false }),
      notifyTasks: (tasks) =>
        set((state) => ({
          taskNotifications: [
            ...new Map(
              [...state.taskNotifications, ...tasks].map((task) => [task.taskId, task]),
            ).values(),
          ],
        })),
      acknowledgeTasks: (ids) =>
        set((state) => {
          const remaining = state.taskNotifications.filter((task) => !ids.includes(task.taskId));
          return remaining.length === state.taskNotifications.length
            ? state
            : { taskNotifications: remaining };
        }),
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
              : recentPhotoSearches.filter(
                  (item) => photoSearchKey(item) !== photoSearchKey(entry),
                ),
        })),
    }),
    {
      name: 'day-r-preferences',
      merge: (saved, current) => {
        if (!saved || typeof saved !== 'object') return current;
        return {
          ...current,
          ...migrateShortcutPreference(saved),
          language:
            'language' in saved
              ? locales.find((locale) => locale === saved.language)
              : current.language,
          mapView: 'mapView' in saved && validMapView(saved.mapView) ? saved.mapView : null,
          mapSource: restoreMapSource('mapSource' in saved ? saved.mapSource : undefined),
          ...('previousArrangement' in saved && saved.previousArrangement === 'square'
            ? { previousArrangement: current.previousArrangement }
            : {}),
          orderBy:
            'orderBy' in saved && saved.orderBy === 'createdAt'
              ? 'createdAt'
              : sortDefaults.orderBy,
        };
      },
      skipHydration: true,
      onRehydrateStorage: () => (_state, error) => {
        if (error) console.error('Unable to restore DayR preferences', error);
      },
      partialize: ({
        preferredTheme,
        sessionOwner,
        mapView,
        mapSource,
        keyboardShortcuts,
        immersiveBrowsing,
        showPhotoTimeline,
        showFavoriteIndicators,
        showPhotoDetails,
        showDateGrouping,
        previousArrangement,
        language,
        material,
        albumGroupBy,
        collapsedAlbumYears,
        timeline,
        orderBy,
        order,
        arrangement,
        photoSize,
        photoSpacing,
        photoRadius,
        taskNotifications,
        recentPhotoSearches,
      }) => ({
        preferredTheme,
        sessionOwner,
        mapView,
        mapSource,
        keyboardShortcuts,
        immersiveBrowsing,
        showPhotoTimeline,
        showFavoriteIndicators,
        showPhotoDetails,
        showDateGrouping,
        previousArrangement,
        language,
        material,
        albumGroupBy,
        collapsedAlbumYears,
        timeline,
        orderBy,
        order,
        arrangement,
        photoSize,
        photoSpacing,
        photoRadius,
        taskNotifications,
        recentPhotoSearches,
      }),
    },
  ),
);

export function resetPrivateState(sessionOwner: string | null) {
  useAppStore.setState({
    sessionOwner,
    mapView: null,
    mapSource: 'offline',
    collapsedAlbumYears: [],
    albumSlides: {},
    taskNotifications: [],
    recentPhotoSearches: [],
    selected: [],
    selectionScope: '',
    explicitSelection: false,
    viewerActive: false,
  });
}

export function selectAccountPreferences(userId: number | undefined, theme: string) {
  const storage = useAppStore.persist;
  const name = userId ? `day-r-preferences:${userId}` : 'day-r-preferences';
  if (storage.getOptions().name === name) return;
  const previous = useAppStore.getState();
  const initial = useAppStore.getInitialState();
  const merge = storage.getOptions().merge;
  // Hydrate from defaults, not from the last account's in-memory preferences.
  storage.setOptions({
    name,
    merge: (saved) => {
      const defaults =
        userId === 1
          ? { ...previous, preferredTheme: theme }
          : { ...initial, language: previous.language };
      return merge && saved ? merge(saved, defaults) : defaults;
    },
  });
  void storage.rehydrate();
  storage.setOptions({ merge });
}
