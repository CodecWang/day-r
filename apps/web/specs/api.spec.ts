import { afterEach, describe, expect, it, vi } from 'vitest';

import { photoListDtoSchema } from '@day-r/dto';

import { listAlbums } from '../src/lib/api/albums';
import { signIn } from '../src/lib/api/auth';
import { ApiError, request, sessionExpiredEvent } from '../src/lib/api/client';
import { getPhoto, uploadPhotos } from '../src/lib/api/photos';
import { getContentSources, listStorageDirectories } from '../src/lib/api/storage';
import { renameTag } from '../src/lib/api/tags';
import { listTasks } from '../src/lib/api/tasks';
import { scanPhotos } from '../src/lib/api/tasks';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('API contracts', () => {
  it('omits unset filters from album and task page requests', async () => {
    const page = { total: 0, skip: 0, take: 10 };
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ ...page, groups: [] }))
      .mockResolvedValueOnce(Response.json({ ...page, tasks: [] }));
    vi.stubGlobal('fetch', fetch);
    await listAlbums({ groupBy: 'year', scope: undefined, skip: 0, take: 10 });
    await listTasks({ type: undefined, skip: 0, take: 10 });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/albums?groupBy=year&skip=0&take=10',
      '/api/v1/photos/tasks?skip=0&take=10',
    ]);
  });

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
    await expect(getPhoto('photo001')).rejects.toMatchObject({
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
        signIn({ username: 'user', password: 'invalid password' }),
      ).rejects.toBeInstanceOf(ApiError);
      await expect(scanPhotos()).rejects.toBeInstanceOf(ApiError);
      expect(expired).not.toHaveBeenCalled();
      await expect(getPhoto('photo001')).rejects.toBeInstanceOf(ApiError);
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
    await uploadPhotos(form);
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
    await expect(getContentSources()).rejects.toBeInstanceOf(ApiError);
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
    await expect(renameTag('tag00001', 'Travel')).rejects.toMatchObject({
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
    await listStorageDirectories('/volume1/family & friends');
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/storage/directories?path=%2Fvolume1%2Ffamily+%26+friends',
      expect.any(Object),
    );
    fetch.mockResolvedValue(new Response(JSON.stringify({ directories: [] })));
    await expect(listStorageDirectories('/volume1/photos')).rejects.toThrow(/Invalid input/);
  });

  it.each([undefined, ['/photos/school']])(
    'submits the correct scan scope: %j',
    async (photoDirs) => {
      const fetch = vi
        .fn<typeof globalThis.fetch>()
        .mockResolvedValue(new Response(JSON.stringify({ taskId: 'task0001', jobId: 'job00001' })));
      vi.stubGlobal('fetch', fetch);
      await scanPhotos(photoDirs);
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
