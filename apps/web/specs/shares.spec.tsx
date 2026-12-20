import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { SharedPage } from '../src/components/shared-page';
import { messages } from '../src/i18n/config';

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState({}, '', '/');
});

function view(url: string) {
  history.replaceState({}, '', url);
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValue(Response.json({ error: { message: 'Unavailable' } }, { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  render(
    <NextIntlClientProvider locale="en" messages={messages.en} timeZone="UTC">
      <SharedPage />
    </NextIntlClientProvider>,
  );
  return fetch;
}

it('sends the public fragment only in the request body without cookies or session lookups', async () => {
  const token = 'x'.repeat(43);
  const fetch = view(`/shared#${token}`);
  await screen.findByText('Shared album unavailable');
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    '/api/v1/public/shared',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ token }),
      credentials: 'omit',
      cache: 'no-store',
    }),
  );
  expect(document.body.innerHTML).not.toContain(token);
});

it('opens account grants through the signed-in endpoint', async () => {
  const id = '859a098d-f993-46ac-a751-42cd6ee36162';
  const fetch = view(`/shared?id=${id}`);
  await screen.findByText('Shared album unavailable');
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `/api/v1/shared/${id}`,
    expect.objectContaining({
      cache: 'no-store',
    }),
  );
});
