import { afterEach, describe, expect, it } from 'vitest';

import type { AlbumSummaryDto, PhotoDto } from '@day-r/dto';

import { mergeAlbumPages, mergePhotoPages, nextPageOffset } from '../src/lib/api/pagination';
import { timelineEntryAtOffset } from '../src/lib/photo-timeline';
import { useAppStore } from '../src/lib/store';

afterEach(() => {
  useAppStore.getState().clearSelection();
});

const photo = (photoId: string): PhotoDto => ({
  photoId,
  blurHash: '',
  ratio: 1.5,
  timelineAt: '2026-01-01T00:00:00.000Z',
  thumbnails: [],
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

describe('gallery pagination', () => {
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

  it('preserves featured order and the first album across non-adjacent year groups', () => {
    const first: AlbumSummaryDto = {
      albumId: 'album001',
      title: 'First',
      featured: true,
      pinned: false,
      cover: null,
      coverId: null,
      photosCount: 0,
      startDate: null,
      endDate: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const second = { ...first, albumId: 'album002' };
    const third = { ...first, albumId: 'album003' };
    const pages = [
      [{ title: '2026', albums: [first] }],
      [{ title: '2025', albums: [second, { ...first, title: 'Duplicate' }] }],
      [{ title: '2026', albums: [third] }],
    ];
    expect(mergeAlbumPages(pages)).toEqual([
      { title: '2026', albums: [first, third] },
      { title: '2025', albums: [second] },
    ]);
    expect(pages[0][0].albums).toEqual([first]);
  });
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
