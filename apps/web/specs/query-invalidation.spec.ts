import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';

import { photoDependencies } from '../src/lib/queries';
import {
  invalidateAlbum,
  invalidatePhotoAttributes,
  invalidateTag,
} from '../src/lib/query-invalidation';

it('refreshes only changed details, rating filters and map rankings when clearing a rating', async () => {
  const client = new QueryClient();
  const rated = photoDependencies({ rating: ['unrated'] });
  const queries = [
    { queryKey: ['photo', 'first'] },
    { queryKey: ['photo', 'second'] },
    { queryKey: ['photos', 'map', {}] },
    { queryKey: ['photos', 'timeline', null, {}], meta: rated },
    { queryKey: ['photos', 'semantic', {}], meta: rated },
    { queryKey: ['photos', null, {}], meta: { photoList: true } },
    { queryKey: ['photos', 'library-stats'] },
    { queryKey: ['tags'] },
    { queryKey: ['albums'] },
    { queryKey: ['trash'] },
  ];
  for (const options of queries) await client.fetchQuery({ ...options, queryFn: () => [] });
  await invalidatePhotoAttributes(client, ['first'], { rating: null });
  expect(
    client
      .getQueryCache()
      .findAll({ stale: true })
      .map((q) => q.queryKey),
  ).toEqual([
    ['photo', 'first'],
    ['photos', 'map', {}],
    ['photos', 'timeline', null, {}],
    ['photos', 'semantic', {}],
  ]);
});

it('patches favorites across pages without refreshing unrelated data or extending its lifetime', async () => {
  const client = new QueryClient();
  const queryKey = ['photos', null, {}];
  const photos = ['first', 'second', 'third'].map((photoId) => ({ photoId, favorite: true }));
  const data = {
    pages: photos.map((photo) => ({ groups: [{ title: '', photos: [photo] }] })),
    pageParams: [0, 1, 2],
  };
  await client.fetchQuery({ queryKey, meta: { photoList: true }, queryFn: () => data });
  client.setQueryData(queryKey, data, { updatedAt: 123 });
  const filtered = ['photos', 'album001', { filters: { favorite: 'false' } }];
  await client.fetchQuery({
    queryKey: filtered,
    meta: { ...photoDependencies({ favorite: 'false' }), photoList: true },
    queryFn: () => data,
  });
  client.setQueryData(['photos', 'library-stats'], { favorites: 3 });
  await invalidatePhotoAttributes(client, ['first', 'third'], { favorite: false });
  const updated = client.getQueryData<typeof data>(queryKey);
  expect(updated?.pages.map((p) => p.groups[0].photos[0].favorite)).toEqual([false, true, false]);
  expect(updated?.pages[1]).toBe(data.pages[1]);
  expect(updated?.pageParams).toEqual([0, 1, 2]);
  expect(client.getQueryState(queryKey)?.dataUpdatedAt).toBe(123);
  expect(client.getQueryState(filtered)?.isInvalidated).toBe(true);
  expect(client.getQueryState(['photos', 'library-stats'])?.isInvalidated).toBe(true);
});

it('refreshes tag searches, suggestions and affected details without touching other photos', async () => {
  const client = new QueryClient();
  client.setQueryData(['photo', 'first'], { tags: [{ tagId: 'trip' }] });
  client.setQueryData(['photo', 'second'], { tags: [] });
  client.setQueryData(['tags', 'names', ['Trip']], []);
  client.setQueryData(['photos', 'search-suggestions', 'trip'], []);
  for (const filters of [{ q: 'trip' }, { scopeTagId: 'trip' }, { untagged: 'true' as const }]) {
    await client.fetchQuery({
      queryKey: ['photos', null, { filters }],
      meta: photoDependencies(filters),
      queryFn: () => [],
    });
  }
  await invalidateTag(client, 'trip');
  expect(
    client
      .getQueryCache()
      .findAll({ stale: false })
      .map((q) => q.queryKey),
  ).toEqual([['photo', 'second']]);
});

it('scopes membership refreshes to the edited album and shared album statistics', async () => {
  const client = new QueryClient();
  const affected = [
    ['albums', 'pinned', 'none'],
    ['album', 'first'],
    ['photos', 'first', {}],
    ['photos', 'timeline', 'first', {}],
    ['photos', 'filter-options', 'first'],
    ['photos', 'map', { albumId: 'first', region: 'city' }],
    ['tags', 'list', 'first', ''],
    ['photos', 'library-stats'],
  ];
  for (const key of [...affected, ['photos', null], ['album', 'second'], ['photos', 'map', {}]]) {
    client.setQueryData(key, []);
  }
  await invalidateAlbum(client, 'first', 'membership');
  expect(
    client
      .getQueryCache()
      .findAll({ stale: true })
      .map((q) => q.queryKey),
  ).toEqual(affected);
});
