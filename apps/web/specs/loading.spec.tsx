import { act, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';

import { ActionButton, InlineLoading, SectionSkeleton } from '../src/components/loading';
import { PhotoViewerLoading } from '../src/components/photo-viewer/photo-viewer-loading';

it('blocks repeat actions immediately, then reveals action and content feedback separately', () => {
  vi.useFakeTimers();
  const feedback = (busy: boolean) => (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ loading: 'Loading' }}>
      <ActionButton busy={busy}>Save</ActionButton>
      {busy && <SectionSkeleton />}
      {busy && <InlineLoading />}
    </NextIntlClientProvider>
  );
  const view = render(feedback(true));
  try {
    const button = view.getByRole('button', { name: 'Save' });
    expect(button.hasAttribute('disabled')).toBe(true);
    act(() => vi.advanceTimersByTime(149));
    expect(view.container.querySelector('[data-slot="spinner"]')).toBeNull();
    view.rerender(feedback(true));
    act(() => vi.advanceTimersByTime(1));
    expect(button.querySelector('[data-slot="spinner"]')).not.toBeNull();
    expect(view.getByRole('button', { name: 'Save' })).toBe(button);
    act(() => vi.advanceTimersByTime(49));
    expect(view.queryAllByText('Loading')).toHaveLength(0);
    act(() => vi.advanceTimersByTime(1));
    expect(view.getAllByText('Loading')).toHaveLength(2);
    view.rerender(feedback(false));
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(view.container.querySelector('[data-slot="spinner"]')).toBeNull();
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

describe('viewer loading feedback', () => {
  const feedback = (pending: boolean) => (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ loading: 'Loading' }}>
      {pending && <PhotoViewerLoading />}
    </NextIntlClientProvider>
  );

  it('waits 200ms without restarting the delay on a pending rerender', () => {
    vi.useFakeTimers();
    const view = render(feedback(true));
    try {
      act(() => vi.advanceTimersByTime(199));
      expect(view.queryByRole('status')).toBeNull();
      view.rerender(feedback(true));
      act(() => vi.advanceTimersByTime(1));
      expect(view.getByRole('status').textContent).toBe('Loading');
      expect(view.getByText('Loading').classList.contains('sr-only')).toBe(true);
      view.rerender(feedback(false));
      expect(view.queryByRole('status')).toBeNull();
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });

  it('cancels fast waits and gives the next wait its own full delay', () => {
    vi.useFakeTimers();
    const view = render(feedback(true));
    try {
      act(() => vi.advanceTimersByTime(150));
      view.rerender(feedback(false));
      act(() => vi.advanceTimersByTime(100));
      expect(view.queryByRole('status')).toBeNull();
      view.rerender(feedback(true));
      act(() => vi.advanceTimersByTime(199));
      expect(view.queryByRole('status')).toBeNull();
      act(() => vi.advanceTimersByTime(1));
      expect(view.getByRole('status').textContent).toBe('Loading');
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
});
