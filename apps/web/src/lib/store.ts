import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PhotoListQuery } from '@day-r/dto';
import { defaultLocale, type AppLocale } from '@/i18n/config';

export type TrackedTask = { taskId: string; type: 'scan' | 'upload' };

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
  tasks: TrackedTask[];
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
  trackTask: (task: TrackedTask) => void;
  dismissTask: (id: string) => void;
};

export const useAppStore = create<State>()(
  persist(
    (set) => ({
      language: defaultLocale,
      material: 'glass',
      viewerActive: false,
      setViewerActive: (viewerActive) => set({ viewerActive }),
      timeline: 'none',
      orderBy: 'birthTime',
      order: 'desc',
      ...galleryDefaults,
      tasks: [],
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
      trackTask: (task) =>
        set((state) => ({
          tasks: [...state.tasks.filter((item) => item.taskId !== task.taskId), task],
        })),
      dismissTask: (id) =>
        set((state) => ({ tasks: state.tasks.filter((task) => task.taskId !== id) })),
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
        tasks,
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
        tasks,
      }),
    },
  ),
);
