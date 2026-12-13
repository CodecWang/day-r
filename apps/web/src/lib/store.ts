import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { defaultLocale, type AppLocale } from '@/i18n/config';
import type { PhotoListQuery, TaskDto } from '@day-r/dto';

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
  timeline: PhotoListQuery['timeline'];
  orderBy: PhotoListQuery['orderBy'];
  order: PhotoListQuery['order'];
  taskNotifications: TaskDto[];
};

export const sortDefaults: Pick<Preferences, 'timeline' | 'orderBy' | 'order'> = {
  timeline: 'none',
  orderBy: 'birthTime',
  order: 'desc',
};

type State = Preferences & {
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
};

export const useAppStore = create<State>()(
  persist(
    (set) => ({
      language: defaultLocale,
      material: 'glass',
      viewerActive: false,
      setViewerActive: (viewerActive) => set({ viewerActive }),
      ...sortDefaults,
      ...galleryDefaults,
      taskNotifications: [],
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
    }),
    {
      name: 'day-r-preferences',
      skipHydration: true,
      onRehydrateStorage: () => (_state, error) => {
        if (error) console.error('Unable to restore DayR preferences', error);
      },
      partialize: ({
        language,
        material,
        timeline,
        orderBy,
        order,
        arrangement,
        photoSize,
        photoSpacing,
        photoRadius,
        taskNotifications,
      }) => ({
        language,
        material,
        timeline,
        orderBy,
        order,
        arrangement,
        photoSize,
        photoSpacing,
        photoRadius,
        taskNotifications,
      }),
    },
  ),
);
