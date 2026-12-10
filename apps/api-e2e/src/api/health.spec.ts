import { describe, expect, it } from 'vitest';

const baseUrl =
  process.env.API_E2E_BASE_URL ?? `http://127.0.0.1:${process.env.API_PORT ?? '1225'}`;

describe('API health', () => {
  it('responds to a real HTTP request', async () => {
    const response = await fetch(new URL('/health', baseUrl), {
      signal: AbortSignal.timeout(5000),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});
