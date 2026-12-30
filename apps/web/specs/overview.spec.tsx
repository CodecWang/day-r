import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';

import OverviewPage from '../src/app/settings/overview/page';
import { messages, type AppLocale } from '../src/i18n/config';

const user = { role: 'OWNER', systemAdmin: true };
vi.mock('@/components/session', () => ({ useSession: () => ({ user }) }));
afterEach(() => vi.unstubAllGlobals());

function open(locale: AppLocale, systemAdmin: boolean) {
  user.systemAdmin = systemAdmin;
  const fetch = vi.fn<(url: string) => Promise<Response>>(async (url) => {
    if (url.startsWith('/api/v1/photos/activity?')) return Response.json([]);
    if (url.startsWith('/api/v1/photos/library-stats?'))
      return Response.json({
        photos: 1,
        addedThisMonth: 1,
        albums: 0,
        inAlbums: 0,
        favorites: 1,
        people: 0,
        namedPeople: 0,
        cameras: [],
      });
    if (url === '/api/v1/storage/summary')
      return Response.json({
        files: 1,
        bytes: 12000000,
        duplicateFiles: 0,
        duplicateBytes: 0,
        movableBytes: 0,
        previews: {
          libraryLogicalBytes: 1000,
          installationLogicalBytes: 5000,
          installationIndexedBytes: 3000,
          installationSavedBytes: 2000,
        },
      });
    if (url === '/api/v1/storage/resources')
      return Response.json({
        models: { detector: 0, standard: 0, light: 0, semantic: 0 },
        maps: { tiles: 0, boundaries: 0, freeBytes: 0 },
      });
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="UTC">
        <OverviewPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return fetch;
}

it.each(['en', 'zh'] as const)(
  'separates original and shared preview sizes in %s',
  async (locale) => {
    const fetch = open(locale, true);
    const { storageUsage } = messages[locale];
    await screen.findByText(messages[locale].duplicateFiles.empty);
    expect(fetch.mock.calls.some(([url]) => url.includes('/storage/resources'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: storageUsage.title }));
    await screen.findByText(storageUsage.previews);
    expect(screen.queryByText('5 KB')).toBeNull();
    for (const [label, size] of [
      [storageUsage.originals, '12 MB'],
      [storageUsage.libraryLogicalBytes, '1 KB'],
      [storageUsage.installationIndexedBytes, '3 KB'],
      [storageUsage.installationSavedBytes, '2 KB'],
    ]) {
      expect(screen.getByText(label).nextElementSibling?.textContent).toBe(size);
    }
  },
);

it('does not request server storage for a non-administrator owner', async () => {
  const fetch = open('en', false);
  await screen.findAllByText('1');
  expect(fetch.mock.calls.some(([url]) => url.includes('/storage/'))).toBe(false);
  expect(screen.queryByText(messages.en.storageUsage.title)).toBeNull();
  expect(screen.queryByText(messages.en.libraryHealth.title)).toBeNull();
});
