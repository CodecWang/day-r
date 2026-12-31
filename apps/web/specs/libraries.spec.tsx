import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';

import AccountPage from '../src/app/settings/account/page';
import LibrariesPage from '../src/app/settings/libraries/page';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { messages } from '../src/i18n/config';

const libraryChanged = vi.fn<() => void>();
vi.mock('@/components/tasks/tasks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/components/tasks/tasks')>()),
  useScanAvailability: () => ({ activity: {}, sources: {}, canScan: false, scanning: false }),
}));
vi.mock('@/components/session', () => ({
  useSession: () => ({
    libraryChanged,
    user: { username: 'Alice', role: 'VIEWER', systemAdmin: false },
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function open(role: 'OWNER' | 'EDITOR' | 'VIEWER', page = <LibrariesPage />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const expiresAt = '2030-03-08T06:59:59Z';
  const fetch = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async (path, init) => {
      if (path === '/api/v1/libraries/members')
        return Response.json({
          userId: 3,
          members: [
            { userId: 3, username: 'Alice', role },
            { userId: 4, username: 'Bob', role: 'OWNER' },
            { userId: 5, username: 'Cam', role: 'VIEWER' },
          ],
          invitations: [{ id: 'abc', role: 'EDITOR', expiresAt }],
        });
      if (path === '/api/v1/libraries/invitations')
        return Response.json({ token: 'a'.repeat(64), expiresAt });
      if (init.method === 'POST') return Response.json({ libraryId: 2 });
      if (init.method) return Response.json({ ok: true });
      return Response.json({
        currentId: 1,
        libraries: [
          { id: 1, name: 'Home', role },
          { id: 2, name: 'Work', role: 'OWNER' },
        ],
      });
    },
  );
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

it('links to library settings from the account and keeps the existing account details', async () => {
  open('VIEWER', <AccountPage />);
  await screen.findByText('Home');
  expect(screen.getByRole('link', { name: 'Manage libraries' }).getAttribute('href')).toBe(
    '/settings/libraries',
  );
  expect(screen.getAllByRole('definition').map((node) => node.textContent)).toEqual([
    'Alice',
    'Viewer',
    'No',
  ]);
});

it('lets viewers switch without loading owner-only details', async () => {
  const fetch = open('VIEWER');
  fireEvent.click(await screen.findByRole('button', { name: 'Switch to “Work”' }));
  expect(screen.queryByRole('button', { name: 'Start scan' })).toBeNull();
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries/switch',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ libraryId: 2 }),
    }),
  );
});

it('trims new names and only resets the session after a successful creation', async () => {
  const fetch = open('EDITOR');
  fireEvent.click(await screen.findByRole('button', { name: 'New library' }));
  const input = await screen.findByLabelText('New library name');
  const submit = screen.getByRole('button', { name: 'Create and switch' });
  fireEvent.change(input, { target: { value: '   ' } });
  expect(submit.hasAttribute('disabled')).toBe(true);
  fireEvent.change(input, { target: { value: '  Travel  ' } });
  fetch.mockResolvedValueOnce(Response.json({}, { status: 400 }));
  fireEvent.click(submit);
  await screen.findByRole('alert');
  expect(libraryChanged).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ name: 'Travel' }),
    }),
  );
});

it('only offers changes for non-owners and requires confirmation to remove', async () => {
  const fetch = open('OWNER');
  fireEvent.click(await screen.findByRole('button', { name: 'Members and invitations' }));
  await screen.findByText('Cam');
  const role = screen.getByRole('button', { name: /Role for “Cam”/ });
  expect(screen.getAllByRole('button', { name: /Role for/ })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  fireEvent.keyDown(role, { key: 'Enter' });
  expect(screen.queryByRole('menuitem', { name: 'Transfer ownership' })).toBeNull();
  fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Editor' }));
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/libraries/members/5',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ role: 'EDITOR' }),
      }),
    ),
  );
  await waitFor(() => expect(role.hasAttribute('disabled')).toBe(false));
  fireEvent.keyDown(role, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText(/Cam.*lose access/)).toBeTruthy();
  fireEvent.click(dialog.getByRole('button', { name: 'Remove' }));
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/libraries/members/5',
      expect.objectContaining({ method: 'DELETE' }),
    ),
  );
});

it('shows a fragment link only once and revokes by invitation ID', async () => {
  const fetch = open('OWNER');
  fireEvent.click(await screen.findByRole('button', { name: 'Members and invitations' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Create link' }));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Create link' }));
  const url = `${window.location.origin}/invite#${'a'.repeat(64)}`;
  await dialog.findByDisplayValue(url);
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries/invitations',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ role: 'VIEWER' }),
    }),
  );
  const writeText = vi
    .fn<(text: string) => Promise<void>>()
    .mockRejectedValueOnce(new Error('Clipboard unavailable'))
    .mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  const copy = dialog.getByRole('button', { name: 'Copy and close' });
  fireEvent.click(copy);
  await dialog.findByText(/Could not copy the link/);
  expect(dialog.getByDisplayValue(url)).toBeTruthy();
  fireEvent.click(copy);
  await waitFor(() => expect(screen.queryByDisplayValue(url)).toBeNull());
  expect(writeText).toHaveBeenCalledWith(url);
  fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
  fireEvent.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Revoke' }),
  );
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/libraries/invitations/abc',
      expect.objectContaining({ method: 'DELETE' }),
    ),
  );
});
