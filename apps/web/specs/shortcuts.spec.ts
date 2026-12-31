import { fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { createShortcuts, type ShortcutHandler } from '../src/lib/shortcuts';

it('ignores keydown events without a key, including modified events', () => {
  const shortcuts = createShortcuts();
  for (const ctrlKey of [false, true]) {
    const event = new KeyboardEvent('keydown', { ctrlKey, cancelable: true });
    Object.defineProperty(event, 'key', { value: undefined });
    shortcuts.dispatch(event, false);
    expect(event.defaultPrevented).toBe(false);
  }
});

it('accepts shifted plus but leaves browser zoom and text entry alone', () => {
  const shortcuts = createShortcuts();
  const viewer = document.createElement('div');
  viewer.setAttribute('role', 'dialog');
  viewer.dataset.shortcutViewer = '';
  const input = document.createElement('input');
  viewer.append(input);
  viewer.addEventListener('keydown', (event) => shortcuts.dispatch(event, true));
  const handle = vi.fn<ShortcutHandler>(() => true);
  for (const key of ['Plus', '-']) {
    shortcuts.register('viewer', key, { handle, available: () => true });
  }
  for (const key of ['+', '-']) {
    for (const modifier of ['ctrlKey', 'metaKey']) {
      expect(fireEvent.keyDown(viewer, { key, [modifier]: true })).toBe(true);
    }
    expect(fireEvent.keyDown(input, { key })).toBe(true);
  }
  expect(handle).not.toHaveBeenCalled();
  expect(fireEvent.keyDown(viewer, { key: '+', shiftKey: true })).toBe(false);
  expect(handle).toHaveBeenCalledWith('Plus');
});

it('viewer shortcuts ignore modifiers, composition and repeats for actions and ratings', () => {
  const shortcuts = createShortcuts();
  const viewer = document.createElement('div');
  viewer.setAttribute('role', 'dialog');
  viewer.dataset.shortcutViewer = '';
  viewer.addEventListener('keydown', (event) => shortcuts.dispatch(event, true));
  const handle = vi.fn<ShortcutHandler>(() => true);
  for (const key of ['i', 'Delete', 'Backspace', '3']) {
    shortcuts.register('viewer', key, { handle, available: () => true });
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'isComposing', 'repeat']) {
      fireEvent.keyDown(viewer, { key, [modifier]: true });
    }
    expect(handle).not.toHaveBeenCalled();
    fireEvent.keyDown(viewer, { key });
    expect(handle).toHaveBeenCalledWith(key);
    handle.mockClear();
  }
});
