import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { BrowseHistoryContext, createBrowseHistory } from '../src/hooks/use-browse-history';
import {
  countPhotoFilters,
  filterGroups,
  modelsForCameraMakes,
  parsePhotoFilters,
  usePhotoFilters,
} from '../src/hooks/use-photo-filters';
import {
  updatePhotoAttributes,
  updatePhotoAttributesBatch,
  listPhotos,
  getPhotoTimeline,
} from '../src/lib/api/photos';
import { formatExposureTime } from '../src/lib/exposure';
import { useAppStore } from '../src/lib/store';

afterEach(() => {
  vi.unstubAllGlobals();
  useAppStore.getState().clearSelection();
});

describe('photo filter requests', () => {
  function renderPhotoFilters() {
    const history = createBrowseHistory();
    const previousState = window.history.state;
    onTestFinished(() => window.history.replaceState(previousState, ''));
    return renderHook(() => usePhotoFilters(), {
      wrapper: ({ children }) => (
        <BrowseHistoryContext value={history}>{children}</BrowseHistoryContext>
      ),
    });
  }

  it('normalizes fractional exposure filters and resets them with camera filters', () => {
    const { result, unmount } = renderPhotoFilters();
    try {
      act(() =>
        result.current.change({
          exposureTimeMin: '1/1000',
          exposureTimeMax: '1/125',
          fNumberMin: '2.8',
        }),
      );
      expect(result.current.filters).toEqual({
        exposureTimeMin: 0.001,
        exposureTimeMax: 0.008,
        fNumberMin: 2.8,
      });
      expect(result.current.count).toBe(1);
      act(() => result.current.change({ exposureTimeMin: '1/125', exposureTimeMax: '1/1000' }));
      expect(result.current.errors).toContain('exposureTimeMax');
      expect(result.current.filters.exposureTimeMin).toBe(0.001);
      act(() => result.current.resetGroup(filterGroups[1]));
      expect(result.current.filters).toEqual({});
    } finally {
      unmount();
    }
  });

  it.each([
    [0.008, '1/125 s'],
    [0.000125, '1/8000 s'],
    [0.3, '0.3 s'],
    [1.5, '1.5 s'],
    [30, '30 s'],
  ])(
    'formats exposure %s without rounding non-reciprocal times to the wrong shutter speed',
    (seconds, display) => expect(formatExposureTime(Number(seconds))).toBe(display),
  );

  it.each([
    ['gte', ['3', '4', '5']],
    ['eq', ['3']],
    ['lte', ['1', '2', '3']],
  ] as const)(
    'expands the %s star comparison into exact server-side values',
    (ratingComparison, rating) => {
      expect(parsePhotoFilters({ rating: ['3'], ratingComparison })).toEqual({
        success: true,
        data: { rating },
      });
      expect(parsePhotoFilters({ rating: ['6'], ratingComparison }).success).toBe(false);
    },
  );

  it('keeps comparison-only drafts unrestricted and resets the operator with the group', () => {
    const { result, unmount } = renderPhotoFilters();
    try {
      act(() => result.current.change({ ratingComparison: 'lte' }));
      expect(result.current.count).toBe(0);
      expect(result.current.filters).toEqual({});
      act(() => result.current.change({ rating: ['1'], ratingComparison: 'lte' }));
      expect(result.current.filters).toEqual({ rating: ['1'] });
      act(() => result.current.change({ rating: ['5'], ratingComparison: 'gte' }));
      expect(result.current.filters).toEqual({ rating: ['5'] });
      act(() => result.current.resetGroup(filterGroups[0]));
      expect(result.current.draft).toEqual({});
      expect(result.current.filters).toEqual({});
    } finally {
      unmount();
    }
  });

  it('keeps organization as one group and resets ratings, tag matching and untagged together', () => {
    const { result, unmount } = renderPhotoFilters();
    try {
      act(() =>
        result.current.change({
          favorite: 'false',
          rating: ['unrated', '5'],
          tagIds: ['tag00001', 'tag00002'],
          tagMatch: 'all',
          cameraMake: ['Canon'],
        }),
      );
      expect(result.current.count).toBe(2);
      expect(result.current.filters).toMatchObject({ rating: ['5', 'unrated'], tagMatch: 'all' });
      act(() => result.current.resetGroup(filterGroups[0]));
      expect(result.current.filters).toEqual({ cameraMake: ['Canon'] });
      act(() => result.current.change({ untagged: 'true' }));
      expect(result.current.count).toBe(1);
      expect(result.current.filters).toEqual({ untagged: 'true' });
    } finally {
      unmount();
    }
  });

  it('sends only the favorite change and reads back the personal state', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ photoId: 'photo001', rating: 2, favorite: true, tags: [] })),
      );
    vi.stubGlobal('fetch', fetch);
    const result = await updatePhotoAttributes('photo001', { favorite: true });
    expect(result).toMatchObject({ favorite: true, rating: 2 });
    expect(fetch.mock.calls[0]).toMatchObject([
      '/api/v1/photos/photo001/attributes',
      { method: 'PATCH', body: '{"favorite":true}' },
    ]);
  });

  it('sends incremental tag changes and explicit null ratings without replacing metadata', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ photoId: 'photo001', rating: null, tags: [] })),
      )
      .mockResolvedValueOnce(new Response('{"count":2}'));
    vi.stubGlobal('fetch', fetch);
    await updatePhotoAttributes('photo001', { rating: null });
    await updatePhotoAttributesBatch({
      photoIds: ['photo001', 'photo002'],
      tags: { operation: 'remove', tagIds: ['tag00001'] },
    });
    expect(fetch.mock.calls[0]).toMatchObject([
      '/api/v1/photos/photo001/attributes',
      {
        method: 'PATCH',
        body: '{"rating":null}',
      },
    ]);
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body))).toEqual({
      photoIds: ['photo001', 'photo002'],
      tags: { operation: 'remove', tagIds: ['tag00001'] },
    });
  });
  it('offers only models of selected brands and deduplicates shared model names', () => {
    const cameras = [
      { make: 'A', models: ['Shared', 'A1'] },
      { make: 'B', models: ['Shared', 'B1'] },
      { make: 'C', models: [] },
    ];
    expect(modelsForCameraMakes(cameras, [])).toEqual([]);
    expect(modelsForCameraMakes(cameras, ['A', 'B'])).toEqual(['A1', 'B1', 'Shared']);
    expect(modelsForCameraMakes(cameras, ['B'])).toEqual(['B1', 'Shared']);
    expect(modelsForCameraMakes(cameras, ['C'])).toEqual([]);
  });

  it('applies multiple selections immediately and keeps the last valid range on invalid input', () => {
    const { result, unmount } = renderPhotoFilters();
    try {
      useAppStore.getState().selectPhotos(['photo001'], 'library');
      act(() => result.current.change({ cameraMake: ['Canon', 'Nikon'] }));
      expect(result.current.filters).toEqual({ cameraMake: ['Canon', 'Nikon'] });
      expect(useAppStore.getState().selected).toEqual([]);
      act(() => result.current.reset());
      expect(result.current.filters).toEqual({});
      act(() => result.current.change({ isoMin: '100', isoMax: '800' }));
      act(() => result.current.change({ isoMin: '100', isoMax: '80' }));
      expect(result.current.filters).toEqual({ isoMin: 100, isoMax: 800 });
      expect(result.current.errors).toContain('isoMax');
      act(() => result.current.change({ cameraMake: ['Nikon'] }));
      useAppStore.getState().selectPhotos(['photo001'], 'library');
      act(() => result.current.change({ cameraMake: [] }));
      expect(result.current.filters).toEqual({});
      expect(useAppStore.getState().selected).toEqual([]);
    } finally {
      unmount();
    }
  });
  it('counts changed groups once regardless of their changed fields', () => {
    const draft = {
      timelineFrom: '2026-01-01',
      timelineTo: '2026-02-01',
      isoMin: '100',
      isoMax: '800',
      cameraMake: ['Canon', 'Nikon'],
      cameraModel: ['EOS'],
      orientation: ['portrait', 'square'],
    };
    expect(countPhotoFilters(draft)).toBe(3);
    expect(parsePhotoFilters(draft)).toMatchObject({
      success: true,
      data: {
        timelineFrom: draft.timelineFrom,
        timelineTo: draft.timelineTo,
        isoMin: 100,
        isoMax: 800,
        orientation: ['portrait', 'square'],
      },
    });
    expect(parsePhotoFilters({ isoMin: '800', isoMax: '100' }).success).toBe(false);
  });
  it('resets an entire group, including invalid edits, without changing other groups', () => {
    const { result, unmount } = renderPhotoFilters();
    try {
      act(() =>
        result.current.change({
          orientation: ['portrait'],
          cameraMake: ['Canon'],
          cameraModel: ['EOS'],
          isoMin: '800',
          isoMax: '100',
        }),
      );
      expect(result.current.count).toBe(2);
      act(() => result.current.resetGroup(filterGroups[1]));
      expect(result.current.count).toBe(1);
      expect(result.current.errors).toEqual([]);
      expect(result.current.filters).toEqual({ orientation: ['portrait'] });
      expect(result.current.draft.cameraMake).toBeUndefined();
      expect(result.current.draft.cameraModel).toBeUndefined();
    } finally {
      unmount();
    }
  });

  it('serializes filters identically for album photos and timeline without undefined values', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ groups: [], total: 0, take: 10, skip: 0 })),
      )
      .mockResolvedValueOnce(new Response('[]'));
    vi.stubGlobal('fetch', fetch);
    const filters = {
      cameraModel: ['a & b,100%', 'EOS'],
      favorite: 'true' as const,
      cameraMake: [],
      isoMin: 100,
      timelineFrom: undefined,
    };
    await listPhotos(
      { ...filters, orderBy: 'timelineAt', order: 'desc', timeline: 'none', take: 10, skip: 0 },
      'album001',
    );
    await getPhotoTimeline({ ...filters, orderBy: 'timelineAt', order: 'desc' }, 'album001');
    for (const [path] of fetch.mock.calls) {
      const url = new URL(String(path), 'http://localhost');
      expect(url.pathname).toContain('/albums/album001/photos');
      expect(url.searchParams.getAll('cameraModel')).toEqual(filters.cameraModel);
      expect(url.searchParams.get('favorite')).toBe('true');
      expect(url.searchParams.has('cameraMake')).toBe(false);
      expect(url.searchParams.get('isoMin')).toBe('100');
      expect(url.searchParams.has('timelineFrom')).toBe(false);
    }
  });
});
