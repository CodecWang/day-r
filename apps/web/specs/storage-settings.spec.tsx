import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';

import LibrariesPage from '../src/app/settings/libraries/page';
import SourcesPage from '../src/app/settings/sources/page';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { messages } from '../src/i18n/config';
import { api } from '../src/lib/api';

const libraryChanged = vi.fn<() => void>();
vi.mock('@/components/session', () => ({
  useSession: () => ({ libraryChanged, user: { systemAdmin: true, role: 'EDITOR' } }),
}));
vi.mock('@/components/tasks/tasks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/components/tasks/tasks')>()),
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

function open(page: React.ReactNode, singleRoot = false) {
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
        roots: singleRoot ? [root] : roots,
      });
    }
    if (url === '/api/v1/storage/roots')
      return Response.json({ roots: [{ path: '/one' }, { path: '/two' }, { path: '/occupied' }] });
    if (url.startsWith('/api/v1/storage/directories?')) {
      return Response.json({
        path: new URL(url, 'https://example.org').searchParams.get('path'),
        sourceInUse: url.includes('occupied'),
        sourceConflict: url.includes('occupied') ? 'inside' : undefined,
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

it('shows the only writable location as the implicit default without prompting to set it', async () => {
  open(<LibrariesPage />, true);
  const section = within(
    await screen.findByRole('region', { name: 'Default storage location for new libraries' }),
  );
  expect(section.getByText('/photos')).toBeTruthy();
  expect(section.getByText('Default')).toBeTruthy();
  expect(section.queryByRole('button')).toBeNull();
});

it('selects the default storage location in Libraries using only writable online locations', async () => {
  const fetch = open(<LibrariesPage />);
  // Locations load after the library list. Wait for the data before querying accessible names.
  await screen.findByText(/Writable · 12 MB free/, {}, { timeout: 3000 });
  screen.getByRole('heading', { name: 'Default storage location for new libraries' });
  expect(
    screen.getByRole('button', { name: 'Set “/archive” as default' }).hasAttribute('disabled'),
  ).toBe(true);
  expect(
    screen.getByRole('button', { name: 'Set “/backup” as default' }).hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Set “/photos” as default' }));
  await within(
    screen.getByRole('region', { name: 'Default storage location for new libraries' }),
  ).findByText('Default');
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/storage/locations',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ path: '/disk' }),
    }),
  );
  expect(libraryChanged).not.toHaveBeenCalled();
});

it('creates dedicated folders at the server default without a second location choice', async () => {
  const fetch = open(<LibrariesPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'New library' }));
  const input = await screen.findByLabelText('New library name');
  fireEvent.change(input, { target: { value: 'Trips' } });
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.getByRole('radio', { name: 'Default source' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Create and switch' }));
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ name: 'Trips' }),
    }),
  );
});

it.each(['new', 'existing'])('blocks an occupied folder in the %s library picker', async (mode) => {
  open(mode === 'new' ? <LibrariesPage /> : <SourcesPage />);
  if (mode === 'new') {
    fireEvent.click(await screen.findByRole('button', { name: 'New library' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Choose sources' }));
  }
  fireEvent.click(await screen.findByRole('button', { name: 'Add source' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Add source' }));
  fireEvent.click(await dialog.findByRole('button', { name: 'occupied' }));
  await dialog.findByText(/A parent folder is already a source/);
  expect(dialog.getByRole('button', { name: 'Add this folder' }).hasAttribute('disabled')).toBe(
    true,
  );
});

it('submits selected existing folders instead of the managed root', async () => {
  const fetch = open(<LibrariesPage />);
  await screen.findByText(/Editor · 2 members/);
  expect(screen.getByText('Home')).toBeTruthy();
  expect(screen.getByText('Disabled')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'New library' }));
  fireEvent.change(screen.getByLabelText('New library name'), { target: { value: 'Trips' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Choose sources' }));
  const submit = screen.getByRole('button', { name: 'Create and switch' });
  expect(submit.hasAttribute('disabled')).toBe(true);
  for (const folder of ['one', 'two']) {
    const trigger = screen.getByRole('button', { name: 'Add source' });
    fireEvent.click(trigger);
    const dialog = within(await screen.findByRole('dialog', { name: 'Add source' }));
    fireEvent.click(await dialog.findByRole('button', { name: folder }));
    const add = dialog.getByRole('button', { name: 'Add this folder' });
    await waitFor(() => expect(add.hasAttribute('disabled')).toBe(false));
    fireEvent.click(add);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add source' })),
    );
    expect(screen.getByRole('textbox', { name: 'New library name' })).toHaveProperty(
      'value',
      'Trips',
    );
  }
  fireEvent.click(screen.getByRole('button', { name: 'Create and switch' }));
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ name: 'Trips', paths: ['/one', '/two'] }),
    }),
  );
});

it('identifies the active library and prevents disabling or removing the managed source', async () => {
  open(<SourcesPage />);
  await screen.findByText('Family');
  expect(screen.queryByRole('button', { name: 'Scan all' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Switch library/ })).toBeNull();
  expect(await screen.findByRole('switch', { checked: true })).toHaveProperty('disabled', true);
  fireEvent.keyDown(await screen.findByRole('button', { name: 'More actions for “Home”' }), {
    key: 'Enter',
  });
  const menu = within(await screen.findByRole('menu'));
  expect(menu.queryByText('Remove source')).toBeNull();
});
