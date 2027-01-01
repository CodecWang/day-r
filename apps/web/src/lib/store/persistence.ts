import type { PersistOptions } from 'zustand/middleware';

import { locales } from '@/i18n/config';

import { restoreMapSource } from '../map-source';
import type { AppState } from '../store';
import { sortDefaults, type MapView, type PersistedPreferences } from './preferences';

export const storageName = 'day-r-preferences';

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

function persistedFields(state: AppState): PersistedPreferences {
  return {
    preferredTheme: state.preferredTheme,
    sessionOwner: state.sessionOwner,
    mapView: state.mapView,
    mapSource: state.mapSource,
    keyboardShortcuts: state.keyboardShortcuts,
    immersiveBrowsing: state.immersiveBrowsing,
    showPhotoTimeline: state.showPhotoTimeline,
    showFavoriteIndicators: state.showFavoriteIndicators,
    showPhotoDetails: state.showPhotoDetails,
    showDateGrouping: state.showDateGrouping,
    previousArrangement: state.previousArrangement,
    language: state.language,
    material: state.material,
    albumGroupBy: state.albumGroupBy,
    collapsedAlbumYears: state.collapsedAlbumYears,
    timeline: state.timeline,
    orderBy: state.orderBy,
    order: state.order,
    arrangement: state.arrangement,
    photoSize: state.photoSize,
    photoSpacing: state.photoSpacing,
    photoRadius: state.photoRadius,
    taskNotifications: state.taskNotifications,
    recentPhotoSearches: state.recentPhotoSearches,
  };
}

export function mergePreferences(saved: unknown, current: AppState): AppState {
  if (!saved || typeof saved !== 'object') return current;
  const fields = persistedFields(current);
  // Read only the fields we write. Old snapshots must not replace actions or transient state.
  const preferences = Object.fromEntries(
    Object.entries(saved).filter(([key]) => Object.hasOwn(fields, key)),
  );
  return {
    ...current,
    ...('singleKeyShortcuts' in saved && typeof saved.singleKeyShortcuts === 'boolean'
      ? { keyboardShortcuts: saved.singleKeyShortcuts }
      : {}),
    ...preferences,
    language:
      'language' in saved ? locales.find((locale) => locale === saved.language) : current.language,
    mapView: 'mapView' in saved && validMapView(saved.mapView) ? saved.mapView : null,
    mapSource: restoreMapSource('mapSource' in saved ? saved.mapSource : undefined),
    ...('previousArrangement' in saved && saved.previousArrangement === 'square'
      ? { previousArrangement: current.previousArrangement }
      : {}),
    orderBy:
      'orderBy' in saved && saved.orderBy === 'createdAt' ? 'createdAt' : sortDefaults.orderBy,
  };
}

export const persistence: PersistOptions<AppState, PersistedPreferences> = {
  name: storageName,
  skipHydration: true,
  partialize: persistedFields,
  merge: mergePreferences,
  onRehydrateStorage: () => (_state, error) => {
    if (error) console.error('Unable to restore DayR preferences', error);
  },
};
