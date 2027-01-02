import { act, render, renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { toast } from 'sonner';
import { afterEach, expect, it, vi } from 'vitest';

import type { PhotoDto } from '@day-r/dto';

import {
  useGallerySelection,
  usePhotoSelection,
} from '../src/components/gallery/use-photo-selection';
import { messages } from '../src/i18n/config';
import { useAppStore } from '../src/lib/store';

const photos: PhotoDto[] = Array.from({ length: 1001 }, (_, index) => ({
  photoId: `p${String(index).padStart(7, '0')}`,
  blurHash: '',
  ratio: 1,
  timelineAt: '2026-01-01T00:00:00.000Z',
  thumbnails: [],
}));

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={messages.en} timeZone="UTC">
      {children}
    </NextIntlClientProvider>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  act(() => useAppStore.getState().clearSelection());
});

it('isolates gallery scopes even when an earlier deletion finishes after navigation', () => {
  const { result, rerender } = renderHook((scope: string) => useGallerySelection(scope), {
    wrapper,
    initialProps: 'library',
  });
  act(() => result.current.selection.onSelect(photos[0]));
  const completeDeletion = result.current.onTrashed;
  rerender('album001');
  expect(result.current.selected).toEqual([]);
  act(() => result.current.selection.onSelect(photos[1]));
  act(() => result.current.selection.onSelect(photos[0]));
  act(() => completeDeletion(photos[0].photoId));
  expect(result.current.selected).toEqual([photos[1].photoId, photos[0].photoId]);
  expect(useAppStore.getState().selectionScope).toBe('album001');
  act(() => result.current.onTrashed(photos[0].photoId));
  expect(result.current.selected).toEqual([photos[1].photoId]);
  act(() => result.current.selection.onSelect(photos[1]));
  expect(result.current.selecting).toBe(false);
});

it('rejects oversized picks atomically and keeps deselection available at the limit', () => {
  const warning = vi.spyOn(toast, 'warning').mockReturnValue('selection-limit');
  const { result } = renderHook(() => useGallerySelection('library'), { wrapper });
  act(() => result.current.selection.selectAll(photos.slice(0, 999)));
  const previous = result.current.selected;
  act(() => result.current.selection.onSelectGroup(photos.slice(998), false));
  expect(result.current.selected).toBe(previous);
  act(() => result.current.selection.onSelectGroup(photos.slice(998, 1000), false));
  expect(result.current.selected).toHaveLength(1000);
  act(() => result.current.selection.onSelect(photos[1000]));
  act(() => result.current.selection.selectAll(photos));
  expect(result.current.selected).toHaveLength(1000);
  expect(warning).toHaveBeenCalledTimes(3);
  const [notice, options] = warning.mock.calls[0];
  expect(options?.id).toBe('selection-limit');
  const { queryByText } = render(typeof notice === 'function' ? notice() : notice);
  expect(queryByText('Select up to 1,000 photos at a time.')).not.toBeNull();
  act(() => result.current.selection.onSelect(photos[0]));
  act(() => result.current.selection.onSelect(photos[1000]));
  expect(result.current.selected).not.toContain(photos[0].photoId);
  expect(result.current.selected).toContain(photos[1000].photoId);
});

it('keeps the range anchor and offscreen picks when an extension exceeds the limit', () => {
  vi.spyOn(toast, 'warning').mockReturnValue('selection-limit');
  const { result } = renderHook(() => useGallerySelection('library'), { wrapper });
  const groups = [{ title: '2026', photos: photos.slice(997) }];
  act(() => result.current.selection.selectAll(photos.slice(0, 997)));
  act(() => result.current.selection.onSelect(photos[997]));
  act(() => result.current.selection.onRange(groups, photos[999].photoId));
  const atLimit = result.current.selected;
  expect(atLimit).toHaveLength(1000);
  act(() => result.current.selection.onRange(groups, photos[1000].photoId));
  expect(result.current.selected).toBe(atLimit);
  act(() => result.current.selection.onRange(groups, photos[998].photoId));
  expect(result.current.selected).toEqual(photos.slice(0, 999).map((photo) => photo.photoId));
});

it('allows an album draft to contain more than 1,000 existing members', () => {
  const onChange = vi.fn<(ids: Set<string>) => void>();
  const ids = photos.slice(0, 1000).map((photo) => photo.photoId);
  const { result } = renderHook(() => usePhotoSelection(ids, onChange, 'album-draft'), { wrapper });
  act(() => result.current.onSelect(photos[1000]));
  expect(onChange).toHaveBeenCalledWith(new Set(photos.map((photo) => photo.photoId)));
});
