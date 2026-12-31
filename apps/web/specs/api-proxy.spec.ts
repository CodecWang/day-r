import { afterEach, describe, expect, it, vi } from 'vitest';

import { GET as proxyGet, POST as proxyPost } from '../src/app/api/v1/[...path]/route';
import { getApiOrigin, getWebPort } from '../src/lib/server-config.mjs';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('deployment ports and runtime API proxy', () => {
  const defaults: NodeJS.ProcessEnv = { NODE_ENV: 'test' };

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
    const env = { ...defaults, WEB_PORT: '22124', API_PORT: '22125', PORT: '9000' };
    expect(getWebPort(env)).toBe(22124);
    expect(getApiOrigin(env)).toBe('http://127.0.0.1:22125');
    expect(getWebPort(defaults)).toBe(1224);
    expect(getApiOrigin(defaults)).toBe('http://127.0.0.1:1225');
  });

  it.each(['', '0', '65536', '1.5', 'invalid'])('rejects invalid deployment ports: %s', (value) => {
    expect(() => getWebPort({ ...defaults, WEB_PORT: value })).toThrow('WEB_PORT');
    expect(() => getApiOrigin({ ...defaults, API_PORT: value })).toThrow('API_PORT');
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
