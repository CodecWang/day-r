import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { defaultLocale, type AppLocale } from '@/i18n/config';
import type { AlbumListQuery, PhotoListQuery, TaskDto } from '@day-r/dto';

type GalleryPreferences = {
  arrangement: 'rows' | 'columns' | 'masonry' | 'grid' | 'square';
  photoSize: number;
  photoSpacing: number;
  photoRadius: number;
};

export const galleryDefaults: GalleryPreferences = {
  arrangement: 'rows',
  photoSize: 220,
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

export function photoSearchKey(item: RecentPhotoSearch) {
  return typeof item === 'string' ? `text:${item.toLowerCase()}` : `${item.kind}:${item.id}`;
}

type Preferences = GalleryPreferences & {
  sessionOwner: string | null;
  singleKeyShortcuts: boolean;
  immersiveBrowsing: boolean;
  showPhotoTimeline: boolean;
  showDateGrouping: boolean;
  previousArrangement: Exclude<GalleryPreferences['arrangement'], 'square'>;
  language: AppLocale;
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
  albumSlides: Record<string, string>;
  setAlbumSlide: (group: string, albumId: string) => void;
  viewerActive: boolean;
  setViewerActive: (active: boolean) => void;
  selected: string[];
  selectionScope: string;
  setPreferences: (value: Partial<Preferences>) => void;
  togglePhoto: (id: string, scope: string) => void;
  selectPhotos: (ids: string[], scope: string) => void;
  clearSelection: () => void;
  notifyTasks: (tasks: TaskDto[]) => void;
  acknowledgeTasks: (ids: string[]) => void;
  rememberPhotoSearch: (entry: RecentPhotoSearch) => void;
  forgetPhotoSearch: (entry?: RecentPhotoSearch) => void;
};

export const useAppStore = create<State>()(
  persist(
    (set) => ({
      sessionOwner: null,
      singleKeyShortcuts: true,
      immersiveBrowsing: true,
      showPhotoTimeline: true,
      showDateGrouping: true,
      previousArrangement: 'rows',
      language: defaultLocale,
      material: 'glass',
      albumGroupBy: 'year',
      collapsedAlbumYears: [],
      albumSlides: {},
      setAlbumSlide: (group, albumId) =>
        set(({ albumSlides }) => ({ albumSlides: { ...albumSlides, [group]: albumId } })),
      viewerActive: false,
      setViewerActive: (viewerActive) => set({ viewerActive }),
      ...sortDefaults,
      ...galleryDefaults,
      taskNotifications: [],
      recentPhotoSearches: [],
      selected: [],
      selectionScope: '',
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
      clearSelection: () => set({ selected: [], selectionScope: '' }),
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
          ...saved,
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
        sessionOwner,
        singleKeyShortcuts,
        immersiveBrowsing,
        showPhotoTimeline,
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
        sessionOwner,
        singleKeyShortcuts,
        immersiveBrowsing,
        showPhotoTimeline,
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
    collapsedAlbumYears: [],
    albumSlides: {},
    taskNotifications: [],
    recentPhotoSearches: [],
    selected: [],
    selectionScope: '',
    viewerActive: false,
  });
}
