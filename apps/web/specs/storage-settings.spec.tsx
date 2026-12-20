import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';

import LibrariesPage from '../src/app/settings/libraries/page';
import SourcesPage from '../src/app/settings/sources/page';
import StoragePage from '../src/app/settings/storage/page';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { messages } from '../src/i18n/config';
import { api } from '../src/lib/api';

const libraryChanged = vi.fn<() => void>();
vi.mock('@/components/session', () => ({
  useSession: () => ({ libraryChanged, user: { systemAdmin: true, role: 'EDITOR' } }),
}));
vi.mock('@/components/tasks/tasks', () => ({
  useScanAvailability: () => ({
    activity: {},
    canScan: true,
    sources: useQuery({ queryKey: ['content-sources'], queryFn: api.contentSources }),
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function open(page: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = {
    path: '/disk',
    displayPath: '/photos',
    writable: true,
    available: true,
    freeBytes: 12000000,
  };
  const roots = [
    root,
    { ...root, path: '/ro', displayPath: '/archive', writable: false },
    { ...root, path: '/offline', displayPath: '/backup', available: false, freeBytes: null },
  ];
  let defaultRoot: string | null = null;
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async (url, init) => {
    if (url === '/api/v1/storage/locations') {
      if (init.method === 'PUT') {
        defaultRoot = JSON.parse(String(init.body)).path;
        return Response.json({ ok: true });
      }
      return Response.json({
        defaultRoot,
        roots,
        retained: [{ id: 9, name: 'Trips', path: '/disk/trips' }],
      });
    }
    if (url === '/api/v1/storage/roots')
      return Response.json({ roots: [{ path: '/one' }, { path: '/two' }] });
    if (url.startsWith('/api/v1/storage/directories?')) {
      return Response.json({
        path: new URL(url, 'https://example.org').searchParams.get('path'),
        parent: null,
        directories: [],
      });
    }
    if (url === '/api/v1/content-sources')
      return Response.json({
        sources: [
          {
            id: 1,
            revision: 1,
            path: '/disk/Home',
            managed: true,
            enabled: true,
            exclusions: [],
            lastScannedAt: null,
          },
        ],
      });
    if (init.method === 'POST') return Response.json({ libraryId: 2 });
    return Response.json({
      currentId: 1,
      libraries: [
        {
          id: 1,
          name: 'Family',
          role: 'EDITOR',
          memberCount: 2,
          sources: [{ label: 'Home', managed: true, enabled: false }],
        },
      ],
    });
  });
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={messages.en} timeZone="UTC">
        <TooltipProvider>{page}</TooltipProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return fetch;
}

it('only allows writable online locations, persists the API path and switches after recovery', async () => {
  const fetch = open(<StoragePage />);
  await screen.findByText(/Writable · 12 MB free/);
  expect(
    screen.getByRole('button', { name: 'Set /archive as default' }).hasAttribute('disabled'),
  ).toBe(true);
  expect(
    screen.getByRole('button', { name: 'Set /backup as default' }).hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Set /photos as default' }));
  await screen.findByText('Default');
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/storage/locations',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ path: '/disk' }),
    }),
  );
  expect(libraryChanged).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Restore “Trips” and switch' }));
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/storage/locations/restore',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ id: 9 }),
    }),
  );
});

it('allows administrators to override the managed root with a writable location only', async ({
  onTestFinished,
}) => {
  HTMLElement.prototype.scrollIntoView = vi.fn<HTMLElement['scrollIntoView']>();
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  });
  const fetch = open(<LibrariesPage />);
  const input = await screen.findByLabelText('New library name');
  fireEvent.change(input, { target: { value: 'Trips' } });
  const select = screen.getByRole('combobox', { name: 'Storage location' });
  await waitFor(() => expect(select.hasAttribute('disabled')).toBe(false));
  fireEvent.keyDown(select, { key: 'Enter' });
  const menu = within(await screen.findByRole('listbox'));
  expect(menu.queryByText('/archive')).toBeNull();
  expect(menu.queryByText('/backup')).toBeNull();
  fireEvent.keyDown(menu.getByRole('option', { name: '/photos' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('button', { name: 'Create and switch' }));
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ name: 'Trips', root: '/disk' }),
    }),
  );
});

it('submits selected existing folders instead of the managed root', async () => {
  const fetch = open(<LibrariesPage />);
  await screen.findByText(/Editor · 2 members/);
  expect(screen.getByText('Home')).toBeTruthy();
  expect(screen.getByText('Disabled')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('New library name'), { target: { value: 'Trips' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Existing folders' }));
  const submit = screen.getByRole('button', { name: 'Create and switch' });
  expect(submit.hasAttribute('disabled')).toBe(true);
  for (const folder of ['one', 'two']) {
    const trigger = screen.getByRole('button', { name: 'Add source' });
    fireEvent.click(trigger);
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.click(await dialog.findByRole('button', { name: folder }));
    const add = dialog.getByRole('button', { name: 'Add this folder' });
    await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
    fireEvent.click(add);
    await waitFor(() => expect(trigger.getAttribute('aria-expanded')).toBe('false'));
  }
  fireEvent.click(submit);
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ name: 'Trips', paths: ['/one', '/two'] }),
    }),
  );
});

it('identifies the active library and protects the managed source from removal', async () => {
  open(<SourcesPage />);
  await screen.findByText('Family');
  expect(screen.queryByRole('button', { name: 'Scan all' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Switch' }).getAttribute('href')).toBe(
    '/settings/libraries',
  );
  fireEvent.keyDown(await screen.findByRole('button', { name: 'More actions for “Home”' }), {
    key: 'Enter',
  });
  const menu = within(await screen.findByRole('menu'));
  expect(menu.queryByText('Remove source')).toBeNull();
});
