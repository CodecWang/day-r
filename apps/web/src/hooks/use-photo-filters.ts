'use client';

import { useState } from 'react';

import { useAppStore } from '@/lib/store';
import { photoFiltersSchema, type PhotoFilters, type PhotoFilterOptionsDto } from '@day-r/dto';

import { useBrowseHistory } from './use-browse-history';

export type FilterDraft = {
  [K in keyof PhotoFilters]?: NonNullable<PhotoFilters[K]> extends string[] ? string[] : string;
} & { ratingComparison?: 'gte' | 'eq' | 'lte' };

export function modelsForCameraMakes(cameras: PhotoFilterOptionsDto['cameras'], makes: string[]) {
  return [
    ...new Set(
      cameras.filter((camera) => makes.includes(camera.make)).flatMap((camera) => camera.models),
    ),
  ].sort();
}

export const filterGroups = [
  {
    name: 'attributes',
    fields: [
      { label: 'favorite', keys: ['favorite'], type: 'single' },
      { label: 'rating', keys: ['rating', 'ratingComparison'], type: 'multiple' },
      { label: 'tags', keys: ['tagIds', 'tagMatch', 'untagged'], type: 'multiple' },
      { label: 'people', keys: ['personIds'], type: 'multiple' },
    ],
  },
  {
    name: 'camera',
    fields: [
      { label: 'cameraMake', keys: ['cameraMake'], type: 'multiple' },
      { label: 'cameraModel', keys: ['cameraModel'], type: 'multiple' },
      { label: 'iso', keys: ['isoMin', 'isoMax'], type: 'range' },
      { label: 'exposureTime', keys: ['exposureTimeMin', 'exposureTimeMax'], type: 'range' },
      { label: 'fNumber', keys: ['fNumberMin', 'fNumberMax'], type: 'range' },
    ],
  },
  {
    name: 'image',
    fields: [{ label: 'orientation', keys: ['orientation'], type: 'multiple' }],
  },
  {
    name: 'dates',
    fields: [{ label: 'timelineAt', keys: ['timelineFrom', 'timelineTo'], type: 'date' }],
  },
  {
    name: 'map',
    fields: [{ label: 'region', keys: ['region'], type: 'search' }],
  },
] as const;

export function countPhotoFilters(draft: FilterDraft) {
  return filterGroups.filter((group) => isPhotoFilterGroupActive(draft, group)).length;
}

export function isPhotoFilterGroupActive(draft: FilterDraft, group: (typeof filterGroups)[number]) {
  return group.fields.some((field) =>
    field.keys.some((key) => key !== 'ratingComparison' && draft[key]?.length),
  );
}

export function parsePhotoFilters(draft: FilterDraft) {
  const { ratingComparison, ...fields } = draft;
  const result = photoFiltersSchema.safeParse(
    Object.fromEntries(Object.entries(fields).filter(([, value]) => value?.length)),
  );
  if (result.success && ratingComparison && result.data.rating?.length === 1) {
    const threshold = result.data.rating[0];
    if (threshold !== 'unrated') {
      result.data.rating = (['1', '2', '3', '4', '5'] as const).filter((rating) =>
        ratingComparison === 'gte'
          ? rating >= threshold
          : ratingComparison === 'lte'
            ? rating <= threshold
            : rating === threshold,
      );
    }
  }
  return result;
}

export function usePhotoFilters(url?: { key: string; draft: FilterDraft }) {
  const { visit, remember } = useBrowseHistory();
  const initialDraft: FilterDraft = url?.draft ?? visit?.filters ?? {};
  const initialFilters = parsePhotoFilters(initialDraft);
  const [draft, setDraft] = useState<FilterDraft>(initialFilters.success ? initialDraft : {});
  const [filters, setFilters] = useState<PhotoFilters>(
    initialFilters.success ? initialFilters.data : {},
  );
  const [urlKey, setUrlKey] = useState(url?.key);
  if (url?.key !== urlKey) {
    setUrlKey(url?.key);
    setDraft(initialDraft);
    if (initialFilters.success) setFilters(initialFilters.data);
  }
  const parsed = parsePhotoFilters(draft);
  const change = (next: FilterDraft) => {
    setDraft(next);
    useAppStore.getState().clearSelection();
    const result = parsePhotoFilters(next);
    if (!result.success) return;
    if (!url) remember({ filters: next });
    setFilters(result.data);
  };
  return {
    draft,
    filters,
    change,
    count: countPhotoFilters(draft),
    errors: parsed.success ? [] : parsed.error.issues.map((issue) => String(issue.path[0])),
    resetGroup: (group: (typeof filterGroups)[number]) => {
      const next = { ...draft };
      for (const field of group.fields) for (const key of field.keys) delete next[key];
      change(next);
    },
    reset: () => change({}),
  };
}
