import { afterEach, describe, expect, it, vi } from 'vitest';
import { photoListDtoSchema, type PhotoDto } from '@day-r/dto';
import { ApiError, api, mergePhotoPages, nextPageOffset, request } from '../src/lib/api';
import { useAppStore } from '../src/lib/store';

const photo = (photoId: string): PhotoDto => ({
  photoId,
  blurHash: '',
  ratio: 1.5,
  birthTime: '2026-01-01T00:00:00.000Z',
});

afterEach(() => {
  vi.unstubAllGlobals();
  useAppStore.getState().clearSelection();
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
      headers: {},
    });
  });

  it('reports non-JSON upstream failures as errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>bad gateway</html>', { status: 502 })),
    );
    await expect(api.settings()).rejects.toBeInstanceOf(ApiError);
  });

  it('encodes host paths while browsing storage directories and validates their response', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          path: '/volume1/family & friends',
          parent: '/volume1',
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
        headers: photoDirs ? { 'Content-Type': 'application/json' } : {},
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
