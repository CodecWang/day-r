import { afterEach, describe, expect, it, vi } from 'vitest';

import { photoListDtoSchema } from '@day-r/dto';

import { ApiError, api, request, sessionExpiredEvent } from '../src/lib/api';

afterEach(() => {
  vi.unstubAllGlobals();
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
