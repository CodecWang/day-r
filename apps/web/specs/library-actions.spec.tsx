import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { Library } from '../src/app/settings/libraries/api';
import { LibraryActions } from '../src/app/settings/libraries/library-actions';
import { Members } from '../src/app/settings/libraries/members';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { messages } from '../src/i18n/config';

const libraryChanged = vi.fn<() => void>();
vi.mock('@/components/session', () => ({ useSession: () => ({ libraryChanged }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const preview = { name: 'Home', photos: 4, albums: 1, members: 2, managed: true, busy: false };

function setup(role: Library['role'], id = 2) {
  const library = { id, role, name: 'Home', memberCount: 2, sources: [] };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const fetch = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(
    async (path, init) => {
      if (path === '/api/v1/libraries/members')
        return Response.json({
          userId: 5,
          members: [
            { userId: 5, username: 'Alex', role },
            { userId: 6, username: 'Sam', role: 'VIEWER' },
          ],
          invitations: [],
        });
      if (path === '/api/v1/libraries/deletion-preview') return Response.json(preview);
      return Response.json({ ok: !!init.method });
    },
  );
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="en" messages={messages.en} timeZone="UTC">
        <TooltipProvider>
          <LibraryActions library={library} />
        </TooltipProvider>
        {role === 'OWNER' && <Members library={library} disabled={false} />}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { fetch, client };
}

async function open(name: string) {
  if (name === 'Transfer ownership') {
    fireEvent.keyDown(await screen.findByRole('button', { name: /Role for “Sam”/ }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name }));
  } else {
    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name }));
  }
  return within(await screen.findByRole('dialog'));
}

it('only allows renaming the default library and refreshes both library and member data', async () => {
  const { fetch, client } = setup('OWNER', 1);
  await screen.findByText('Sam');
  expect(
    screen.queryByRole('button', { name: /Transfer ownership|Delete library|Leave library/ }),
  ).toBeNull();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const dialog = await open('Rename library');
  const submit = dialog.getByRole('button', { name: 'Rename library' });
  expect(submit.hasAttribute('disabled')).toBe(true);
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: '  Trips  ' } });
  fireEvent.click(submit);
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['libraries'] }));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['library-members', 1] });
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries/current',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ name: 'Trips' }),
    }),
  );
  expect(libraryChanged).not.toHaveBeenCalled();
});

it('only transfers to another member after confirming the editor downgrade', async () => {
  const { fetch } = setup('OWNER');
  const dialog = await open('Transfer ownership');
  expect(dialog.getByText(/Sam.*become an editor/)).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(dialog.getByRole('button', { name: 'Transfer ownership' }));
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries/transfer',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ userId: 6 }),
    }),
  );
});

it('allows a non-owner to leave only after confirmation', async () => {
  const { fetch } = setup('VIEWER');
  expect(screen.queryByRole('button', { name: /Rename library|Delete library/ })).toBeNull();
  const dialog = await open('Leave library');
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Leave library' }));
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries/leave',
    expect.objectContaining({
      method: 'POST',
      body: '{}',
    }),
  );
});

it('blocks deletion during jobs and never offers to move external files', async () => {
  const { fetch } = setup('OWNER');
  await screen.findByText('Sam');
  fetch
    .mockResolvedValueOnce(Response.json({ ...preview, busy: true }))
    .mockResolvedValueOnce(Response.json({ ...preview, managed: false }));
  const dialog = await open('Delete library');
  await dialog.findByText(/active jobs/);
  expect(dialog.getByRole('button', { name: 'Delete library' }).hasAttribute('disabled')).toBe(
    true,
  );
  fireEvent.click(dialog.getByRole('button', { name: 'Retry' }));
  await dialog.findByRole('textbox');
  expect(dialog.queryByRole('switch')).toBeNull();
});

it('requires an exact name and explains the irreversible directory move', async () => {
  const { fetch } = setup('OWNER');
  const dialog = await open('Delete library');
  await dialog.findByText('4 photos · 1 album · 2 members');
  expect(dialog.queryByRole('switch')).toBeNull();
  expect(
    dialog.getByText(/cannot be undone.*including unindexed files.*\.dayr-trash/),
  ).toBeTruthy();
  const submit = dialog.getByRole('button', { name: 'Delete library' });
  const input = dialog.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'Home ' } });
  expect(submit.hasAttribute('disabled')).toBe(true);
  fireEvent.change(input, { target: { value: 'Home' } });
  fireEvent.click(submit);
  await waitFor(() => expect(libraryChanged).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/libraries/current',
    expect.objectContaining({
      method: 'DELETE',
      body: JSON.stringify({ name: 'Home' }),
    }),
  );
});

it('keeps a cleanup warning open until acknowledged after successful deletion', async () => {
  const { fetch } = setup('OWNER');
  const dialog = await open('Delete library');
  fireEvent.change(await dialog.findByRole('textbox'), { target: { value: 'Home' } });
  fetch.mockResolvedValueOnce(Response.json({ ok: true, cleanupPending: true }));
  fireEvent.click(dialog.getByRole('button', { name: 'Delete library' }));
  await dialog.findByText(/still need cleanup/);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(libraryChanged).not.toHaveBeenCalled();
  expect(dialog.queryByRole('button', { name: 'Delete library' })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
  expect(libraryChanged).toHaveBeenCalledOnce();
});
