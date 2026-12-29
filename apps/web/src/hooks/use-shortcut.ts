'use client';

import { useContext, useEffectEvent, useLayoutEffect, useRef } from 'react';

import {
  SELECT_ALL_SHORTCUTS,
  ShortcutContext,
  type ShortcutHandler,
  type ShortcutScope,
} from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';

export function useShortcut(
  scope: ShortcutScope,
  keys: string,
  handler: ShortcutHandler,
  available: () => boolean = () => true,
) {
  const shortcuts = useContext(ShortcutContext);
  const enabled = useAppStore((state) => state.keyboardShortcuts) || keys === 'Escape';
  const handle = useEffectEvent(handler);
  const isAvailable = useEffectEvent(available);
  useLayoutEffect(() => {
    if (!shortcuts || !enabled) return;
    const unregister = keys.split(' ').map((key) =>
      shortcuts.register(scope, key, {
        handle: (pressed) => handle(pressed),
        available: () => isAvailable(),
      }),
    );
    return () => unregister.forEach((remove) => remove());
  }, [shortcuts, scope, keys, enabled]);
  return { 'aria-keyshortcuts': enabled ? keys : undefined };
}

export function useSelectAllShortcut(selectAll: () => void, disabled: boolean) {
  return useShortcut(
    'selection',
    SELECT_ALL_SHORTCUTS,
    () => {
      selectAll();
      return true;
    },
    () => !disabled,
  );
}

export function useButtonShortcut<T extends HTMLElement = HTMLButtonElement>(
  scope: ShortcutScope,
  key: string,
  beforeClick?: () => void,
) {
  const ref = useRef<T>(null);
  const shortcut = useShortcut(
    scope,
    key,
    () => {
      const button = ref.current;
      if (!button) return false;
      beforeClick?.();
      button.click();
      return true;
    },
    () => {
      const button = ref.current;
      return (
        !!button &&
        !button.closest('[inert], [aria-hidden="true"], :disabled, [aria-disabled="true"]') &&
        button.getClientRects().length > 0
      );
    },
  );
  return { ref, ...shortcut };
}
