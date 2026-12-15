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

type Preferences = GalleryPreferences & {
  language: AppLocale;
  material: 'glass' | 'solid';
  albumGroupBy: AlbumListQuery['groupBy'];
  collapsedAlbumYears: string[];
  timeline: PhotoListQuery['timeline'];
  orderBy: PhotoListQuery['orderBy'];
  order: PhotoListQuery['order'];
  taskNotifications: TaskDto[];
  recentPhotoSearches: string[];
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
  rememberPhotoSearch: (term: string) => void;
  forgetPhotoSearch: (term?: string) => void;
};

export const useAppStore = create<State>()(
  persist(
    (set) => ({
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
      setPreferences: (value) => set(value),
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
      rememberPhotoSearch: (term) =>
        set(({ recentPhotoSearches }) => ({
          recentPhotoSearches: [
            term,
            ...recentPhotoSearches.filter((item) => item.toLowerCase() !== term.toLowerCase()),
          ].slice(0, 5),
        })),
      forgetPhotoSearch: (term) =>
        set(({ recentPhotoSearches }) => ({
          recentPhotoSearches: term ? recentPhotoSearches.filter((item) => item !== term) : [],
        })),
    }),
    {
      name: 'day-r-preferences',
      merge: (saved, current) => {
        if (!saved || typeof saved !== 'object') return current;
        return {
          ...current,
          ...saved,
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
