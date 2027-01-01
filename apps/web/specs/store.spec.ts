import { afterEach, expect, it } from 'vitest';

import { resetPrivateState, selectAccountPreferences, useAppStore } from '../src/lib/store';

const legacyKey = 'day-r-preferences';

afterEach(() => {
  useAppStore.persist.setOptions({ name: legacyKey });
  useAppStore.setState(useAppStore.getInitialState(), true);
  localStorage.clear();
});

it('migrates legacy display preferences without restoring transient state or replacing actions', async () => {
  localStorage.setItem(
    legacyKey,
    JSON.stringify({
      version: 0,
      state: {
        singleKeyShortcuts: false,
        material: 'solid',
        language: 'en',
        selected: ['photo001'],
        explicitSelection: true,
        viewerActive: true,
        albumSlides: { '2026': { albumId: 'album001', firstId: 'album001' } },
        clearSelection: null,
      },
    }),
  );
  await useAppStore.persist.rehydrate();
  selectAccountPreferences(1, 'dark');
  expect(useAppStore.getState()).toMatchObject({
    keyboardShortcuts: false,
    preferredTheme: 'dark',
    material: 'solid',
    language: 'en',
    selected: [],
    explicitSelection: false,
    viewerActive: false,
    albumSlides: {},
    clearSelection: expect.any(Function),
  });
});

it('switches between account snapshots without treating another account as legacy settings', () => {
  selectAccountPreferences(2, 'system');
  resetPrivateState('2:1');
  useAppStore.getState().setPreferences({ material: 'solid', photoSize: 320 });
  useAppStore.getState().rememberPhotoSearch('Lake');
  selectAccountPreferences(1, 'dark');
  expect(useAppStore.getState()).toMatchObject({
    material: 'glass',
    photoSize: useAppStore.getInitialState().photoSize,
    recentPhotoSearches: [],
    sessionOwner: null,
  });
  selectAccountPreferences(2, 'system');
  expect(useAppStore.getState()).toMatchObject({
    material: 'solid',
    photoSize: 320,
    recentPhotoSearches: ['Lake'],
    sessionOwner: '2:1',
  });
});

it('clears library data together while retaining account preferences and square layout history', () => {
  selectAccountPreferences(2, 'system');
  resetPrivateState('2:1');
  const state = useAppStore.getState();
  state.setPreferences({
    arrangement: 'grid',
    albumGroupBy: 'none',
    collapsedAlbumYears: ['2025'],
    mapSource: 'overview',
    mapView: { query: '', center: [10, 30], zoom: 5, panel: 1 },
  });
  state.setPreferences({ arrangement: 'square' });
  state.setAlbumSlide('2025', 'album002', 'album001');
  state.rememberPhotoSearch({ kind: 'album', id: 'album002', name: 'Trip' });
  state.enterSelection('library');
  state.selectPhotos(['photo001'], 'library');
  state.setViewerActive(true);
  const snapshot = localStorage.getItem(`${legacyKey}:2`)!;
  expect(snapshot).toContain('album002');
  for (const key of [
    'selected',
    'selectionScope',
    'explicitSelection',
    'viewerActive',
    'albumSlides',
  ]) {
    expect(snapshot).not.toContain(`"${key}"`);
  }

  resetPrivateState('2:2');
  expect(useAppStore.getState()).toMatchObject({
    sessionOwner: '2:2',
    selected: [],
    selectionScope: '',
    explicitSelection: false,
    viewerActive: false,
    recentPhotoSearches: [],
    albumSlides: {},
    collapsedAlbumYears: [],
    mapSource: 'offline',
    mapView: null,
    albumGroupBy: 'none',
    arrangement: 'square',
    previousArrangement: 'grid',
  });
  expect(localStorage.getItem(`${legacyKey}:2`)).not.toContain('album002');
});
