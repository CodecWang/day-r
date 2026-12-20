import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { DeletionDialog, PurgeDialog } from '../src/components/deletion-dialog';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { messages } from '../src/i18n/config';

const user = { role: 'OWNER', systemAdmin: false, managed: true };
vi.mock('@/components/session', () => ({ useSession: () => ({ user }) }));

afterEach(() => vi.unstubAllGlobals());

function view(dialog: React.ReactNode, response: object) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json(response));
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={messages.en} timeZone="UTC">
        <TooltipProvider>{dialog}</TooltipProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return fetch;
}

it('allows a managed copy to be selected when another copy is retained without requesting source paths', async () => {
  const photoId = 'photo001';
  const fetch = view(<DeletionDialog photoIds={[photoId]} />, {
    retainedCopy: true,
    files: [{ id: 1, photoId, sourceId: 1, revision: 1, path: '/one.jpg', reason: null }],
  });
  fireEvent.click(screen.getByRole('button', { name: messages.en.trash.copies }));
  fireEvent.click(await screen.findByRole('checkbox'));
  expect(
    screen.getByRole('button', { name: messages.en.trash.deleteFiles }).hasAttribute('disabled'),
  ).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('explains why an external-only purge cannot be confirmed', async () => {
  view(<PurgeDialog photoIds={['photo001']} disabled={false} />, {
    eligible: 0,
    skipped: 1,
    count: 1,
    orphaned: 0,
    restricted: true,
    snapshot: 'a'.repeat(64),
  });
  await screen.findByText(messages.en.trash.restricted);
  expect(
    screen.getByRole('button', { name: messages.en.trash.purge }).hasAttribute('disabled'),
  ).toBe(true);
});
