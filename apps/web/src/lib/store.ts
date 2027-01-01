import { create, type StateCreator } from 'zustand';
import { persist } from 'zustand/middleware';

import { createAlbumSlice, type AlbumSlice } from './store/albums';
import { mergePreferences, persistence, storageName } from './store/persistence';
import { createPreferenceSlice, type PreferenceSlice } from './store/preferences';
import { createSearchSlice, type SearchSlice } from './store/search';
import { createSelectionSlice, type SelectionSlice } from './store/selection';
import { createTaskSlice, type TaskSlice } from './store/tasks';

export { ALBUM_PICKER_PHOTO_SIZE } from './store/albums';
export {
  galleryDefaults,
  interfaceDefaults,
  photoSizeRange,
  sortDefaults,
  type MapView,
} from './store/preferences';
export { photoSearchKey, type SearchCollection } from './store/search';

export type AppState = PreferenceSlice & AlbumSlice & SelectionSlice & SearchSlice & TaskSlice;
export type AppSlice<T> = StateCreator<AppState, [], [], T>;

export const useAppStore = create<AppState>()(
  persist(
    (...args) => ({
      ...createPreferenceSlice(...args),
      ...createAlbumSlice(...args),
      ...createSelectionSlice(...args),
      ...createSearchSlice(...args),
      ...createTaskSlice(...args),
    }),
    persistence,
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
  const name = userId ? `${storageName}:${userId}` : storageName;
  const previousName = storage.getOptions().name;
  if (previousName === name) return;
  const previous = useAppStore.getState();
  const initial = useAppStore.getInitialState();
  // Only the first account can inherit the legacy, unscoped browser preferences.
  const defaults =
    userId === 1 && previousName === storageName
      ? { ...previous, preferredTheme: theme }
      : { ...initial, language: previous.language };
  storage.setOptions({ name, merge: (saved) => mergePreferences(saved, defaults) });
  void storage.rehydrate();
  storage.setOptions({ merge: mergePreferences });
}
