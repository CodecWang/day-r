import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { photoListDtoSchema, type PhotoDto, type ThumbnailDto, type TaskDto } from '@day-r/dto';

import { GET as proxyGet, POST as proxyPost } from '../src/app/api/v1/[...path]/route';
import { CaptureTime, RelativeTime } from '../src/components/date-time';
import { FaceAvatar } from '../src/components/face-avatar';
import { ActionButton, InlineLoading, SectionSkeleton } from '../src/components/loading';
import { PhotoViewerLoading } from '../src/components/photo-viewer/photo-viewer-loading';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { BrowseHistoryContext, createBrowseHistory } from '../src/hooks/use-browse-history';
import { usePhotos, usePhotoTimeline } from '../src/hooks/use-library';
import {
  countPhotoFilters,
  filterGroups,
  modelsForCameraMakes,
  parsePhotoFilters,
  usePhotoFilters,
} from '../src/hooks/use-photo-filters';
import { useSemanticAction, useSemanticStatus } from '../src/hooks/use-semantic';
import { messages, resolveLocale } from '../src/i18n/config';
import {
  ApiError,
  api,
  mergePhotoPages,
  nextPageOffset,
  request,
  sessionExpiredEvent,
} from '../src/lib/api';
import { canIgnoreDirectory, fileLocations, relativeDirectory } from '../src/lib/content-sources';
import { elapsedTime, timestampFormatter } from '../src/lib/date-time';
import { formatExposureTime } from '../src/lib/exposure';
import { selectPreview } from '../src/lib/photo-previews';
import { readPhotoSearch, withSearchFilters, withSearchQuery } from '../src/lib/photo-search';
import { timelineEntryAtOffset } from '../src/lib/photo-timeline';
import { getApiOrigin, getWebPort } from '../src/lib/server-config.mjs';
import { createShortcuts, type ShortcutHandler } from '../src/lib/shortcuts';
import { useAppStore } from '../src/lib/store';
import { parseTagNameList } from '../src/lib/tag-name-url';
import { watchTasks } from '../src/lib/task-events';
import { taskPercentage } from '../src/lib/task-state';

it('prefers the deployment language over supported browser languages in priority order', () => {
  expect(resolveLocale('en', 'zh-CN')).toBe('en');
  expect(resolveLocale('zh', 'en-US')).toBe('zh');
  expect(resolveLocale('', 'fr, zh-TW;q=0.4, en-US;q=0.8')).toBe('en');
  expect(resolveLocale(undefined, 'fr, en;q=0')).toBe('zh');
  expect(resolveLocale(undefined, null)).toBe('zh');
});

it('uses elapsed, not calendar, units up to exactly seven days', () => {
  expect(elapsedTime(-1)).toEqual({ unit: 'future' });
  expect(elapsedTime(59_999)).toEqual({ unit: 'now' });
  expect(elapsedTime(60_000)).toEqual({ unit: 'minute', count: 1 });
  expect(elapsedTime(3_599_999)).toEqual({ unit: 'minute', count: 59 });
  expect(elapsedTime(3_600_000)).toEqual({ unit: 'hour', count: 1 });
  expect(elapsedTime(86_399_999)).toEqual({ unit: 'hour', count: 23 });
  expect(elapsedTime(86_400_000)).toEqual({ unit: 'day', count: 1 });
  expect(elapsedTime(604_799_999)).toEqual({ unit: 'day', count: 6 });
  expect(elapsedTime(604_800_000)).toEqual({ unit: 'absolute' });
});

it('uses the offset at the instant, including the skipped spring hour', () => {
  const format = timestampFormatter('America/New_York');
  expect(format(new Date('2026-03-08T06:59:59Z'))).toEqual({
    full: '2026-03-08 01:59:59',
    offset: 'GMT-05:00',
  });
  expect(format(new Date('2026-03-08T07:00:00Z'))).toEqual({
    full: '2026-03-08 03:00:00',
    offset: 'GMT-04:00',
  });
});

it.each(['zh', 'en'] as const)(
  'refreshes recent %s events but preserves local camera time',
  (locale) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T00:00:00Z'));
    try {
      const view = render(
        <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="UTC">
          <TooltipProvider>
            <RelativeTime value="2026-01-01T23:59:10Z" />
            <RelativeTime value="2025-12-26T00:00:00Z" />
            <CaptureTime
              value="2026-01-01T23:59:10Z"
              local="2026-01-02T05:44:10"
              offsetMinutes={345}
            />
          </TooltipProvider>
        </NextIntlClientProvider>,
      );
      expect(view.getByText(locale === 'zh' ? '刚刚' : 'Just now')).toBeTruthy();
      expect(view.getByText('2025-12-26 00:00')).toBeTruthy();
      act(() => vi.advanceTimersByTime(10_000));
      expect(view.getByText(locale === 'zh' ? '1 分钟前' : '1 minute ago')).toBeTruthy();
      expect(view.getByText('2026-01-02 05:44:10 GMT+05:45')).toBeTruthy();
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  },
);

it('limits exclusions to distinct subtrees and stores relative slash paths', () => {
  for (const path of [
    '/pics',
    '/pics2',
    '/pics/../x',
    '/pics/./x',
    '/pics/temp',
    '/pics/temp/x',
    '/pics/old',
  ]) {
    expect(canIgnoreDirectory('/pics', path, ['temp', 'old/x'])).toBe(false);
  }
  expect(canIgnoreDirectory('/pics', '/pics/temp-backup', ['temp'])).toBe(true);
  expect(relativeDirectory('/', '/a/b')).toBe('a/b');
  expect(relativeDirectory('D:\\Photos', 'd:\\photos\\a\\b')).toBe('a/b');
  expect(canIgnoreDirectory('D:\\Photos', 'D:\\Photos\\A\\b', ['a'])).toBe(false);
});

it('groups duplicate and deletion paths under the displayed source', () => {
  const path = '/volume1/family/trip/image.jpg';
  expect(
    fileLocations([{ path }], [{ path: '/photos', displayPath: '/volume1/family' }]).get(path),
  ).toEqual({ name: 'image.jpg', directory: '/trip', sourceLabel: 'family', fullPath: path });
});

it('distinguishes historical folders and keeps original Windows paths for copying', () => {
  const paths = ['/old/phone/2026/x.jpg', '/old/camera/2026/x.jpg', 'd:/Photos/trip/image.jpg'];
  const locations = fileLocations(
    paths.map((path) => ({ path })),
    [{ path: 'D:\\Photos' }],
  );
  expect(locations.get(paths[0])?.sourceLabel).toBe('phone › 2026');
  expect(locations.get(paths[1])?.sourceLabel).toBe('camera › 2026');
  expect(locations.get(paths[2])).toEqual({
    name: 'image.jpg',
    directory: '/trip',
    sourceLabel: 'Photos',
    fullPath: paths[2],
  });
});

it('falls back once to the small thumbnail when the medium tier was deduplicated', () => {
  const face = {
    personId: 'person01',
    faceId: 'face0001',
    photoId: 'photo001',
    name: null,
    x: 0.1,
    y: 0.2,
    width: 0.2,
    height: 0.3,
  };
  const view = render(<FaceAvatar face={face} />);
  const image = view.container.querySelector('img')!;
  expect(image.src).toContain('photo001/thumbnails?type=md');
  fireEvent.error(image);
  expect(image.src).toContain('photo001/thumbnails?type=sm');
  fireEvent.error(image);
  expect(image.src).toContain('photo001/thumbnails?type=sm');
  view.rerender(<FaceAvatar face={{ ...face, photoId: 'photo002' }} />);
  expect(image.src).toContain('photo002/thumbnails?type=md');
  view.unmount();
});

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

const photo = (photoId: string): PhotoDto => ({
  photoId,
  blurHash: '',
  ratio: 1.5,
  timelineAt: '2026-01-01T00:00:00.000Z',
  thumbnails: [],
});

it('blocks repeat actions immediately, then reveals action and content feedback separately', () => {
  vi.useFakeTimers();
  const feedback = (busy: boolean) => (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ loading: 'Loading' }}>
      <ActionButton busy={busy}>Save</ActionButton>
      {busy && <SectionSkeleton />}
      {busy && <InlineLoading />}
    </NextIntlClientProvider>
  );
  const view = render(feedback(true));
  try {
    const button = view.getByRole('button', { name: 'Save' });
    expect(button.hasAttribute('disabled')).toBe(true);
    act(() => vi.advanceTimersByTime(149));
    expect(view.container.querySelector('[data-slot="spinner"]')).toBeNull();
    view.rerender(feedback(true));
    act(() => vi.advanceTimersByTime(1));
    expect(button.querySelector('[data-slot="spinner"]')).not.toBeNull();
    expect(view.getByRole('button', { name: 'Save' })).toBe(button);
    act(() => vi.advanceTimersByTime(49));
    expect(view.queryAllByText('Loading')).toHaveLength(0);
    act(() => vi.advanceTimersByTime(1));
    expect(view.getAllByText('Loading')).toHaveLength(2);
    view.rerender(feedback(false));
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(view.container.querySelector('[data-slot="spinner"]')).toBeNull();
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

describe('viewer loading feedback', () => {
  const feedback = (pending: boolean) => (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ loading: 'Loading' }}>
      {pending && <PhotoViewerLoading />}
    </NextIntlClientProvider>
  );

  it('waits 200ms without restarting the delay on a pending rerender', () => {
    vi.useFakeTimers();
    const view = render(feedback(true));
    try {
      act(() => vi.advanceTimersByTime(199));
      expect(view.queryByRole('status')).toBeNull();
      view.rerender(feedback(true));
      act(() => vi.advanceTimersByTime(1));
      expect(view.getByRole('status').textContent).toBe('Loading');
      expect(view.getByText('Loading').classList.contains('sr-only')).toBe(true);
      view.rerender(feedback(false));
      expect(view.queryByRole('status')).toBeNull();
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });

  it('cancels fast waits and gives the next wait its own full delay', () => {
    vi.useFakeTimers();
    const view = render(feedback(true));
    try {
      act(() => vi.advanceTimersByTime(150));
      view.rerender(feedback(false));
      act(() => vi.advanceTimersByTime(100));
      expect(view.queryByRole('status')).toBeNull();
      view.rerender(feedback(true));
      act(() => vi.advanceTimersByTime(199));
      expect(view.queryByRole('status')).toBeNull();
      act(() => vi.advanceTimersByTime(1));
      expect(view.getByRole('status').textContent).toBe('Loading');
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
});

it('ignores keydown events without a key, including modified events', () => {
  const shortcuts = createShortcuts();
  for (const ctrlKey of [false, true]) {
    const event = new KeyboardEvent('keydown', { ctrlKey, cancelable: true });
    Object.defineProperty(event, 'key', { value: undefined });
    shortcuts.dispatch(event, false);
    expect(event.defaultPrevented).toBe(false);
  }
});

it('accepts shifted plus but leaves browser zoom and text entry alone', () => {
  const shortcuts = createShortcuts();
  const viewer = document.createElement('div');
  viewer.setAttribute('role', 'dialog');
  viewer.dataset.shortcutViewer = '';
  const input = document.createElement('input');
  viewer.append(input);
  viewer.addEventListener('keydown', (event) => shortcuts.dispatch(event, true));
  const handle = vi.fn<ShortcutHandler>(() => true);
  for (const key of ['Plus', '-']) {
    shortcuts.register('viewer', key, { handle, available: () => true });
  }
  for (const key of ['+', '-']) {
    for (const modifier of ['ctrlKey', 'metaKey']) {
      expect(fireEvent.keyDown(viewer, { key, [modifier]: true })).toBe(true);
    }
    expect(fireEvent.keyDown(input, { key })).toBe(true);
  }
  expect(handle).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(viewer, { key: '+', shiftKey: true })).toBe(false);
  expect(handle).toHaveBeenCalledWith('Plus');
});

it('viewer shortcuts ignore modifiers, composition and repeats for actions and ratings', () => {
  const shortcuts = createShortcuts();
  const viewer = document.createElement('div');
  viewer.setAttribute('role', 'dialog');
  viewer.dataset.shortcutViewer = '';
  viewer.addEventListener('keydown', (event) => shortcuts.dispatch(event, true));
  const handle = vi.fn<ShortcutHandler>(() => true);
  for (const key of ['i', 'Delete', 'Backspace', '3']) {
    shortcuts.register('viewer', key, { handle, available: () => true });
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'isComposing', 'repeat']) {
      fireEvent.keyDown(viewer, { key, [modifier]: true });
    }
    expect(handle).not.toHaveBeenCalled();
    fireEvent.keyDown(viewer, { key });
    expect(handle).toHaveBeenCalledWith(key);
    handle.mockClear();
  }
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
    const result = await api.photoAttributes('photo001', { favorite: true });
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
    await api.photoAttributes('photo001', { rating: null });
    await api.batchPhotoAttributes({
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
    await api.photos(
      { ...filters, orderBy: 'timelineAt', order: 'desc', timeline: 'none', take: 10, skip: 0 },
      'album001',
    );
    await api.photoTimeline({ ...filters, orderBy: 'timelineAt', order: 'desc' }, 'album001');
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

describe('continuous photo timeline', () => {
  it('keeps the month throughout its interval instead of snapping at the midpoint', () => {
    const entries = [
      { month: '2026-09', offset: 0 },
      { month: '2026-10', offset: 100 },
      { month: '2026-12', offset: 120 },
    ];
    expect(timelineEntryAtOffset(entries, 50.25)?.month).toBe('2026-09');
    expect(timelineEntryAtOffset(entries, 99.999)?.month).toBe('2026-09');
    expect(timelineEntryAtOffset(entries, 100)?.month).toBe('2026-10');
    expect(timelineEntryAtOffset(entries, 119.99)?.month).toBe('2026-10');
    expect(timelineEntryAtOffset(entries, 140)?.month).toBe('2026-12');
  });
});

describe('preview selection', () => {
  const thumbnails: ThumbnailDto[] = [320, 640, 1280, 2560].map((size, index) => ({
    type: (['sm', 'md', 'lg', 'xl'] as const)[index],
    width: size * 0.75,
    height: size,
    size: 100,
    format: 'avif',
    version: '0123456789abcdef',
  }));
  it('uses rendered dimensions, DPR and contain/cover cropping for portrait images', () => {
    expect(selectPreview(thumbnails, { width: 220, height: 220, dpr: 2 }, 'contain')?.type).toBe(
      'md',
    );
    expect(selectPreview(thumbnails, { width: 220, height: 220, dpr: 3 }, 'contain')?.type).toBe(
      'lg',
    );
    expect(selectPreview(thumbnails, { width: 300, height: 220, dpr: 2 }, 'cover')?.type).toBe(
      'lg',
    );
  });
  it('uses the maximum available preview for insufficient resolution, including small originals', () => {
    const small = [{ ...thumbnails[0], width: 90, height: 180 }];
    expect(selectPreview(small, { width: 1920, height: 1080, dpr: 2 }, 'contain')).toBe(small[0]);
    expect(selectPreview(thumbnails, { width: 3840, height: 2160, dpr: 2 }, 'contain')?.type).toBe(
      'xl',
    );
    expect(selectPreview([], { width: 100, height: 100, dpr: 1 }, 'cover')).toBeUndefined();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  useAppStore.getState().clearSelection();
  useAppStore.getState().setPreferences({ taskNotifications: [] });
});

describe('task progress and unread results', () => {
  it('coalesces invalidations, falls back on disconnect and resyncs after reconnect', () => {
    vi.useFakeTimers();
    const close = vi.fn<() => void>();
    const stream = {
      close,
      onmessage: vi.fn<(message: { data: string }) => void>(),
      onerror: vi.fn<() => void>(),
    };
    vi.stubGlobal(
      'EventSource',
      class {
        constructor() {
          return stream;
        }
      },
    );
    const online = vi.fn<(connected: boolean) => void>();
    const refresh = vi.fn<() => boolean>().mockReturnValue(true);
    const stop = watchTasks(online, refresh);
    try {
      stream.onmessage({ data: 'changed' });
      stream.onmessage({ data: 'changed' });
      vi.advanceTimersByTime(300);
      expect(refresh).toHaveBeenCalledTimes(1);
      stream.onerror();
      expect(online).toHaveBeenLastCalledWith(false);
      stream.onmessage({ data: 'offline' });
      expect(online).toHaveBeenLastCalledWith(false);
      stream.onmessage({ data: 'changed' });
      expect(online).toHaveBeenLastCalledWith(true);
      refresh.mockReturnValueOnce(false);
      vi.advanceTimersByTime(300);
      expect(refresh).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(300);
      expect(refresh).toHaveBeenCalledTimes(3);
      stream.onmessage({ data: 'changed' });
      stop?.();
      vi.advanceTimersByTime(300);
      expect(refresh).toHaveBeenCalledTimes(3);
      expect(close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('distinguishes unknown progress, successful empty scans and failures from completion', () => {
    expect(taskPercentage({ status: 'completed', total: 0, processed: 0 })).toBe(100);
    expect(taskPercentage({ status: 'pending', total: 10, processed: 0 })).toBeNull();
    expect(taskPercentage({ status: 'running', total: 0, processed: 0 })).toBeNull();
    expect(
      taskPercentage({ status: 'running', phase: 'discovering', total: 12, processed: 12 }),
    ).toBeNull();
    expect(taskPercentage({ status: 'running', total: 1000, processed: 999 })).toBe(99);
    expect(taskPercentage({ status: 'running', phase: 'indexing', total: 50, processed: 17 })).toBe(
      34,
    );
    expect(
      taskPercentage({ status: 'running', phase: 'reconciling', total: 50, processed: 50 }),
    ).toBe(99);
    expect(taskPercentage({ status: 'failed', total: 10, processed: 4 })).toBe(40);
    expect(taskPercentage({ status: 'partial', total: 10, processed: 10 })).toBe(100);
  });

  it('keeps unread results without duplicating polls and acknowledges only viewed tasks', () => {
    const task: TaskDto = {
      phase: null,
      unchanged: 0,
      updated: 0,
      duplicates: 0,
      removed: 0,
      taskId: 'task0001',
      type: 'scan',
      status: 'completed',
      total: 0,
      processed: 0,
      success: 0,
      failed: 0,
      skipped: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const { notifyTasks, acknowledgeTasks } = useAppStore.getState();
    notifyTasks([task, { ...task, taskId: 'task0002', status: 'failed' }]);
    notifyTasks([task]);
    expect(useAppStore.getState().taskNotifications).toHaveLength(2);
    acknowledgeTasks(['task0001']);
    expect(useAppStore.getState().taskNotifications.map((task) => task.taskId)).toEqual([
      'task0002',
    ]);
  });
});

describe('deployment ports and runtime API proxy', () => {
  it('preserves authentication headers and forbids storing session responses', async () => {
    vi.stubEnv('API_ORIGIN', 'http://api.internal:8080');
    const cookie = 'session=example; HttpOnly; Path=/; SameSite=Lax';
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(null, { status: 204, headers: { 'Set-Cookie': cookie } }));
    vi.stubGlobal('fetch', fetch);
    const headers = { Cookie: 'session=old', Origin: 'http://web.local', 'X-DayR-Request': '1' };
    const response = await proxyPost(
      new Request('http://web.local/api/v1/auth/logout', {
        method: 'POST',
        headers,
      }),
    );
    const forwarded = new Headers(fetch.mock.calls[0][1]?.headers);
    for (const [name, value] of Object.entries(headers)) expect(forwarded.get(name)).toBe(value);
    expect(response.headers.get('set-cookie')).toBe(cookie);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('keeps web and API ports independent of the generic PORT variable', () => {
    const env = { WEB_PORT: '22124', API_PORT: '22125', PORT: '9000' };
    expect(getWebPort(env)).toBe(22124);
    expect(getApiOrigin(env)).toBe('http://127.0.0.1:22125');
    expect(getWebPort({})).toBe(1224);
    expect(getApiOrigin({})).toBe('http://127.0.0.1:1225');
  });

  it.each(['', '0', '65536', '1.5', 'invalid'])('rejects invalid deployment ports: %s', (value) => {
    expect(() => getWebPort({ WEB_PORT: value })).toThrow('WEB_PORT');
    expect(() => getApiOrigin({ API_PORT: value })).toThrow('API_PORT');
  });

  it('resolves API_PORT at request time while preserving paths, queries and upstream errors', async () => {
    vi.stubEnv('API_ORIGIN', undefined);
    vi.stubEnv('API_PORT', '22125');
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(
      async () =>
        new Response('{"error":{"code":"CONFLICT","message":"Already exists"}}', {
          status: 409,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetch);
    const request = new Request(
      'http://web.local/api/v1/storage/directories?path=%2Fphotos%2Fschool',
    );
    const first = await proxyGet(request);
    expect(first.status).toBe(409);
    expect(await first.json()).toMatchObject({ error: { code: 'CONFLICT' } });
    expect(fetch).toHaveBeenLastCalledWith(
      'http://127.0.0.1:22125/api/v1/storage/directories?path=%2Fphotos%2Fschool',
      expect.any(Object),
    );
    vi.stubEnv('API_PORT', '22126');
    await proxyGet(request);
    expect(fetch).toHaveBeenLastCalledWith(
      'http://127.0.0.1:22126/api/v1/storage/directories?path=%2Fphotos%2Fschool',
      expect.any(Object),
    );
  });

  it('honors an explicit API origin and forwards multipart uploads without buffering', async () => {
    vi.stubEnv('API_ORIGIN', 'http://api.internal:8080/backend');
    vi.stubEnv('API_PORT', 'invalid-but-overridden');
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response('{"taskId":"task0001","jobId":"job00001"}', { status: 202 }));
    vi.stubGlobal('fetch', fetch);
    const body =
      '--test-upload\r\nContent-Disposition: form-data; name="files"; filename="photo.jpg"\r\n' +
      'Content-Type: image/jpeg\r\n\r\nimage bytes\r\n--test-upload--\r\n';
    const request = new Request('http://web.local/api/v1/photos/upload', {
      method: 'POST',
      body,
      headers: {
        connection: 'keep-alive, x-hop',
        'x-hop': 'private',
        host: 'web.local',
        'content-type': 'multipart/form-data; boundary=test-upload',
      },
    });
    expect((await proxyPost(request)).status).toBe(202);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('http://api.internal:8080/backend/api/v1/photos/upload');
    expect(options?.body).toBe(request.body);
    const headers = new Headers(options?.headers);
    expect(headers.get('content-type')).toBe(request.headers.get('content-type'));
    expect(headers.has('host')).toBe(false);
    expect(headers.has('x-hop')).toBe(false);
    expect(await new Response(request.body).text()).toContain('image bytes');
  });

  it('preserves attachment ranges and lengths for resumable downloads', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response('ab', {
        status: 206,
        headers: {
          'content-range': 'bytes 0-1/10',
          'content-length': '2',
          'content-disposition': "attachment; filename*=UTF-8''a.jpg",
        },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const response = await proxyGet(
      new Request('http://web.local/api/v1/photos/photo001/download', {
        headers: { range: 'bytes=0-1' },
      }),
    );
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('range')).toBe('bytes=0-1');
    expect(response.status).toBe(206);
    expect(response.headers.get('content-length')).toBe('2');
    expect(response.headers.get('content-range')).toBe('bytes 0-1/10');
    expect(await response.text()).toBe('ab');
  });

  it('streams thumbnail bytes without stale wire encoding or length headers', async () => {
    vi.stubEnv('API_ORIGIN', 'http://api.internal:8080');
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>().mockResolvedValue(
        new Response(new Uint8Array([0, 1, 2, 255]), {
          headers: {
            'content-type': 'image/avif',
            'content-length': '100',
            'content-encoding': 'gzip',
            'cache-control': 'public, max-age=60',
          },
        }),
      ),
    );
    const response = await proxyGet(
      new Request('http://web.local/api/v1/photos/photo001/thumbnails?type=md'),
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([0, 1, 2, 255]));
    expect(response.headers.get('content-type')).toBe('image/avif');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.has('content-length')).toBe(false);
    expect(response.headers.has('content-encoding')).toBe(false);
  });

  it.each([
    ['photos/photo001/thumbnails?type=sm&v=0123456789abcdef', 200],
    ['photos/photo001/thumbnails?type=sm&v=0123456789abcdef', 304],
    [`map/tiles/${'a'.repeat(64)}/0/0/0`, 200],
    [`map/tiles/${'a'.repeat(64)}/0/0/0`, 304],
  ])('allows private revalidation of %s for %i without caching in Next', async (path, status) => {
    const etag = '"0123456789abcdef"';
    const cache = 'private, no-cache';
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(status === 304 ? null : 'preview', {
        status,
        headers: { etag, 'cache-control': cache },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const response = await proxyGet(
      new Request(`http://web.local/api/v1/${path}`, {
        headers: { 'if-none-match': etag },
      }),
    );
    const options = fetch.mock.calls[0][1];
    expect(new Headers(options?.headers).get('if-none-match')).toBe(etag);
    expect(options?.cache).toBe('no-store');
    expect(response.status).toBe(status);
    expect(await response.text()).toBe(status === 304 ? '' : 'preview');
    expect(response.headers.get('etag')).toBe(etag);
    expect(response.headers.get('cache-control')).toBe(cache);
  });

  it.each([
    [200, 'private, no-cache', false],
    [200, 'public, max-age=3600', true],
    [403, 'private, no-cache', true],
    [304, 'private, max-age=86400, immutable', true],
  ])('prevents unsafe reuse for %i, %s, validator: %s', async (status, cache, validator) => {
    const headers = new Headers({ 'cache-control': cache });
    if (validator) headers.set('etag', '"preview"');
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(null, { status, headers })),
    );
    const response = await proxyGet(
      new Request('http://web.local/api/v1/photos/photo001/thumbnails'),
    );
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('reports unreachable API servers explicitly instead of returning success', async () => {
    vi.stubEnv('API_ORIGIN', 'http://api.internal:8080');
    const error = new Error('Connection refused');
    vi.stubGlobal('fetch', vi.fn<typeof globalThis.fetch>().mockRejectedValue(error));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await proxyGet(new Request('http://web.local/api/v1/content-sources'));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: { code: 'API_UNAVAILABLE' } });
    expect(log).toHaveBeenCalledWith('API proxy request failed', error);
  });
});

describe('photo pagination', () => {
  it.each([
    { total: 61, skip: 0, take: 60, next: 60 },
    { total: 60, skip: 0, take: 60, next: undefined },
    { total: 61, skip: 60, take: 60, next: undefined },
    { total: 0, skip: 0, take: 60, next: undefined },
  ])('uses the total to determine the next offset: %j', ({ next, ...page }) => {
    expect(nextPageOffset(page)).toBe(next);
  });

  it('merges page boundary groups and deduplicates photos without mutating pages', () => {
    const pages = [
      [{ title: '2026-01', photos: [photo('photo001')] }],
      [
        { title: '2026-01', photos: [photo('photo001'), photo('photo002')] },
        { title: '2025-12', photos: [photo('photo003')] },
      ],
    ];
    const result = mergePhotoPages(pages);
    expect(result.map((group) => [group.title, group.photos.map((item) => item.photoId)])).toEqual([
      ['2026-01', ['photo001', 'photo002']],
      ['2025-12', ['photo003']],
    ]);
    expect(pages[0][0].photos).toHaveLength(1);
  });
});

describe('API contracts', () => {
  it('exposes API error messages and HTTP status', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Photo not found' } }),
            { status: 404 },
          ),
        ),
    );
    await expect(api.photo('photo001')).rejects.toMatchObject({
      status: 404,
      message: 'Photo not found',
    });
  });

  it.each([[], { groups: [] }])(
    'rejects list responses without pagination metadata: %j',
    async (body) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body))));
      await expect(request('/photos', photoListDtoSchema)).rejects.toThrow(/Invalid input/);
    },
  );

  it('signals private 401 responses, not rejected credentials or denied actions', async () => {
    const expired = vi.fn<() => void>();
    window.addEventListener(sessionExpiredEvent, expired);
    try {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(new Response(null, { status: 401 }))
          .mockResolvedValueOnce(new Response(null, { status: 403 }))
          .mockResolvedValueOnce(new Response(null, { status: 401 })),
      );
      await expect(
        api.signIn({ username: 'user', password: 'invalid password' }),
      ).rejects.toBeInstanceOf(ApiError);
      await expect(api.scan()).rejects.toBeInstanceOf(ApiError);
      expect(expired).not.toHaveBeenCalled();
      await expect(api.photo('photo001')).rejects.toBeInstanceOf(ApiError);
      expect(expired).toHaveBeenCalledOnce();
    } finally {
      window.removeEventListener(sessionExpiredEvent, expired);
    }
  });

  it('keeps multipart boundaries browser-managed and does not retry mutations', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ taskId: 'task0001', jobId: 'job00001' })));
    vi.stubGlobal('fetch', fetch);
    const form = new FormData();
    form.append('files', new File(['image'], 'photo.jpg'));
    await api.upload(form);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/photos/upload', {
      method: 'POST',
      body: form,
      headers: { 'X-DayR-Request': '1' },
    });
  });

  it('reports non-JSON upstream failures as errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>bad gateway</html>', { status: 502 })),
    );
    await expect(api.contentSources()).rejects.toBeInstanceOf(ApiError);
  });

  it('preserves structured error codes for localized tag rename feedback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: 'TAG_NAME_CONFLICT', message: 'A tag with this name already exists' },
          }),
          { status: 409 },
        ),
      ),
    );
    await expect(api.renameTag('tag00001', 'Travel')).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'TAG_NAME_CONFLICT',
      message: 'A tag with this name already exists',
    });
  });

  it('encodes absolute paths while browsing storage directories and validates their response', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          path: '/volume1/family & friends',
          parent: '/volume1',
          writable: true,
          directories: [{ name: '2025', path: '/volume1/family & friends/2025' }],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    await api.storageDirectories('/volume1/family & friends');
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/storage/directories?path=%2Fvolume1%2Ffamily+%26+friends',
      expect.any(Object),
    );
    fetch.mockResolvedValue(new Response(JSON.stringify({ directories: [] })));
    await expect(api.storageDirectories('/volume1/photos')).rejects.toThrow(/Invalid input/);
  });

  it.each([undefined, ['/photos/school']])(
    'submits the correct scan scope: %j',
    async (photoDirs) => {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(new Response(JSON.stringify({ taskId: 'task0001', jobId: 'job00001' })));
      vi.stubGlobal('fetch', fetch);
      await api.scan(photoDirs);
      expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/v1/photos/scan', {
        method: 'POST',
        ...(photoDirs ? { body: JSON.stringify({ photoDirs }) } : {}),
        headers: {
          'X-DayR-Request': '1',
          ...(photoDirs && { 'Content-Type': 'application/json' }),
        },
      });
    },
  );
});

describe('selection scope', () => {
  it('does not leak selected photos into another album', () => {
    const state = useAppStore.getState();
    state.togglePhoto('photo001', 'library');
    state.togglePhoto('photo002', 'album001');
    expect(useAppStore.getState().selected).toEqual(['photo002']);
    expect(useAppStore.getState().selectionScope).toBe('album001');
    state.togglePhoto('photo002', 'album001');
    expect(useAppStore.getState().selected).toEqual([]);
  });
});
