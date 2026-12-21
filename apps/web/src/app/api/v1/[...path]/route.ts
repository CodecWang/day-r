import { getApiOrigin } from '@/lib/server-config.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function proxyHeaders(source: Headers) {
  const headers = new Headers(source);
  const connectionHeaders =
    source
      .get('connection')
      ?.split(',')
      .map((name) => name.trim()) ?? [];
  for (const name of [
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
    'host',
    'content-length',
    ...connectionHeaders.filter(Boolean),
  ])
    headers.delete(name);
  return headers;
}

async function proxy(request: Request) {
  try {
    const url = new URL(request.url);
    const headers = proxyHeaders(request.headers);
    headers.set('accept-encoding', 'identity');
    const options: RequestInit & { duplex: 'half' } = {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      duplex: 'half',
      signal: request.signal,
      cache: 'no-store',
      redirect: 'manual',
    };
    const upstream = await fetch(`${getApiOrigin()}${url.pathname}${url.search}`, options);
    const responseHeaders = proxyHeaders(upstream.headers);
    const policy = responseHeaders.get('cache-control');
    const canRevalidate =
      request.method === 'GET' &&
      (upstream.status === 200 || upstream.status === 304) &&
      policy === 'private, no-cache' &&
      responseHeaders.has('etag');
    if (!canRevalidate && policy !== 'private, no-store, no-transform') {
      responseHeaders.set('cache-control', 'private, no-store');
    }
    // Only unencoded attachments retain their wire length after fetch.
    const length = upstream.headers.get('content-length');
    if (
      length &&
      !upstream.headers.has('content-encoding') &&
      responseHeaders.get('content-disposition')?.startsWith('attachment;')
    ) {
      responseHeaders.set('content-length', length);
    }
    responseHeaders.delete('content-encoding');
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error('API proxy request failed', error);
    return Response.json(
      {
        error: { code: 'API_UNAVAILABLE', message: 'API service is unavailable' },
      },
      { status: 502, headers: { 'cache-control': 'private, no-store' } },
    );
  }
}

export {
  proxy as GET,
  proxy as HEAD,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
  proxy as OPTIONS,
};
