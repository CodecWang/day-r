import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';

import { usePhotos, usePhotoTimeline } from '../src/hooks/use-library';
import { countPhotoFilters } from '../src/hooks/use-photo-filters';
import { useSemanticAction, useSemanticStatus } from '../src/hooks/use-semantic';
import { messages } from '../src/i18n/config';
import { readPhotoSearch, withSearchFilters, withSearchQuery } from '../src/lib/photo-search';
import { parseTagNameList } from '../src/lib/tag-name-url';

describe('semantic photo search', () => {
  it('uses parsed filters without a visual term, preserving unrelated filters and discarding broader results', () => {
    const params = withSearchQuery(
      new URLSearchParams('mode=semantic&q=dog&broader=true&photo=photo001&rating=3&isoMin=100'),
      {
        mode: 'semantic',
        place: '合肥',
        rating: ['4'],
        ratingComparison: 'gte',
        timelineFrom: '2025-01-01',
        timelineTo: '2025-12-31',
        personIds: ['person01'],
      },
    );
    expect(readPhotoSearch(params)).toEqual({
      query: { mode: 'semantic', place: '合肥' },
      draft: {
        rating: ['4'],
        ratingComparison: 'gte',
        timelineFrom: '2025-01-01',
        timelineTo: '2025-12-31',
        personIds: ['person01'],
        isoMin: '100',
      },
    });
    expect(params.has('photo')).toBe(false);
    expect(params.has('broader')).toBe(false);
    expect(readPhotoSearch(withSearchFilters(params, {}, []))?.query.place).toBe('合肥');
    params.delete('place');
    expect(withSearchFilters(params, {}, []).size).toBe(0);
  });

  it('keeps broader results in the URL through filter changes', () => {
    const params = withSearchFilters(
      new URLSearchParams('mode=semantic&q=dog&broader=true'),
      { rating: ['5'] },
      [],
    );
    expect(readPhotoSearch(params)?.query.broader).toBe('true');
  });
  it('round-trips description, place and filters separately and drops semantic state on keyword search', () => {
    const query = { mode: 'semantic', q: '海边的小狗', place: '香港 & 澳门' } as const;
    const params = withSearchQuery(new URLSearchParams('photo=photo001'), query);
    const filtered = withSearchFilters(params, { rating: ['4'] }, ['旅行']);
    expect(readPhotoSearch(filtered, ['tag00001'])).toEqual({
      query,
      draft: { rating: ['4'], tagIds: ['tag00001'] },
    });
    expect(readPhotoSearch(withSearchFilters(filtered, {}, []))).toEqual({ query, draft: {} });
    const href = filtered.toString();
    expect(withSearchQuery(filtered, query).toString()).toBe(href);
    expect(withSearchQuery(params, { q: 'dog' }).toString()).toBe('q=dog');
  });

  it.each(['mode=semantic', 'mode=semantic&q=+', 'mode=other&q=dog', 'q=dog&place=town'])(
    'rejects invalid links rather than broadening search: %s',
    (query) => expect(readPhotoSearch(new URLSearchParams(query))).toBeNull(),
  );

  it('requests filtered matches without a timeline or saved chronological order', async () => {
    const client = new QueryClient();
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json({ groups: [], total: 0, take: 100, skip: 0 }));
    vi.stubGlobal('fetch', fetch);
    const filters = { mode: 'semantic' as const, q: 'dog', place: '上海', isoMin: 100 };
    const view = renderHook(
      () => {
        usePhotoTimeline(undefined, filters);
        return usePhotos(undefined, 0, filters);
      },
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>
            <NextIntlClientProvider locale="en" messages={messages.en} timeZone="UTC">
              {children}
            </NextIntlClientProvider>
          </QueryClientProvider>
        ),
      },
    );
    try {
      await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
      expect(fetch).toHaveBeenCalledTimes(1);
      const url = new URL(String(fetch.mock.calls[0][0]), 'http://localhost');
      expect(url.pathname).toBe('/api/v1/photos');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        ...filters,
        isoMin: '100',
        skip: '0',
        take: '100',
      });
    } finally {
      view.unmount();
      client.clear();
      vi.unstubAllGlobals();
    }
  });

  it('updates shared availability and evicts indexed results on reset', async () => {
    const client = new QueryClient();
    client.setQueryData(['photos', 'semantic', { q: 'dog' }], ['stale']);
    const status = { enabled: true, paused: false, indexed: 10, failed: 0, total: 10, error: null };
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json(status))
      .mockResolvedValueOnce(Response.json({ ...status, enabled: false, indexed: 0 }));
    vi.stubGlobal('fetch', fetch);
    const view = renderHook(() => ({ status: useSemanticStatus(), change: useSemanticAction() }), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    try {
      await waitFor(() => expect(view.result.current.status.data).toEqual(status));
      await act(async () => {
        await view.result.current.change.mutateAsync('reset');
      });
      expect(fetch).toHaveBeenLastCalledWith(
        '/api/v1/semantic',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ action: 'reset' }),
        }),
      );
      await waitFor(() => expect(view.result.current.status.data?.enabled).toBe(false));
      expect(client.getQueriesData({ queryKey: ['photos', 'semantic'] })).toEqual([]);
    } finally {
      view.unmount();
      client.clear();
      vi.unstubAllGlobals();
    }
  });
});

describe('photo search people URLs', () => {
  it('preserves selected people across query changes', () => {
    const params = new URLSearchParams(
      'q=An&photo=photo001&personIds=person01&rating=4&personIds=person02',
    );
    const search = readPhotoSearch(withSearchQuery(params, { q: 'holiday' }));
    expect(search?.draft).toEqual({ personIds: ['person01', 'person02'], rating: ['4'] });
    expect(countPhotoFilters(search!.draft)).toBe(1);
    expect(withSearchFilters(params, {}, []).toString()).toBe('q=holiday');
  });

  it('rejects malformed people links instead of dropping the restriction', () => {
    expect(readPhotoSearch(new URLSearchParams('personIds=person01&personIds=bad'))).toBeNull();
  });
});

describe('photo search tag URLs', () => {
  it('writes escaped tag filters without changing the search term', () => {
    const tagName = 'Family, friends\\2026';
    const params = withSearchFilters(
      new URLSearchParams('q=Family&untagged=true'),
      { tagIds: ['tag00001'], rating: ['5'] },
      [tagName],
    );
    expect(parseTagNameList(params.getAll('tags'))).toEqual([tagName]);
    expect(params.get('q')).toBe('Family');
    expect(params.has('untagged')).toBe(false);
    expect(params.get('rating')).toBe('5');
    const search = readPhotoSearch(params, ['tag00001']);
    expect(search).toEqual({
      query: { q: 'Family' },
      draft: { rating: ['5'], tagIds: ['tag00001'] },
    });
  });

  it('keeps a negative favorite filter across search edits until removed', () => {
    const params = withSearchFilters(
      new URLSearchParams('mode=semantic'),
      { favorite: 'false' },
      [],
    );
    const search = readPhotoSearch(params);
    expect(search).toMatchObject({ query: { mode: 'semantic' }, draft: { favorite: 'false' } });
    expect(countPhotoFilters(search!.draft)).toBe(1);
    const updated = withSearchQuery(params, { q: 'new' });
    expect(updated.get('favorite')).toBe('false');
    expect(withSearchFilters(updated, {}, []).toString()).toBe('q=new');
    expect(readPhotoSearch(new URLSearchParams('favorite=all'))).toBeNull();
  });

  it('keeps tag filters on subsequent queries and clears them with the filter reset', () => {
    const params = withSearchFilters(
      new URLSearchParams('q=old'),
      { tagIds: ['tag00001', 'tag00002'], tagMatch: 'all', rating: ['3'], ratingComparison: 'gte' },
      ['旅行', '风景'],
    );
    expect(params.has('tagIds')).toBe(false);
    expect(readPhotoSearch(params, ['tag00001', 'tag00002'])).toEqual({
      query: { q: 'old' },
      draft: {
        tagIds: ['tag00001', 'tag00002'],
        tagMatch: 'all',
        rating: ['3'],
        ratingComparison: 'gte',
      },
    });
    const updated = withSearchQuery(params, { q: 'new' });
    expect(parseTagNameList(updated.getAll('tags'))).toEqual(['旅行', '风景']);
    expect(updated.get('tagMatch')).toBe('all');
    expect(withSearchFilters(updated, {}, []).toString()).toBe('q=new');
    expect(
      readPhotoSearch(new URLSearchParams('tags=旅行&untagged=true'), ['tag00001']),
    ).toBeNull();
  });
});
