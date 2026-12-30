import { createContext } from 'react';

export const SEARCH_SHORTCUT = '/';
export const DOWNLOAD_SHORTCUT = 'Shift+D';
export const DELETE_SHORTCUTS = 'Delete Backspace';
export const SELECT_ALL_SHORTCUTS = 'Control+A Meta+A';

export function isPlainKey(event: KeyboardEvent, allowShift = false) {
  return !(
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    (event.shiftKey && !allowShift) ||
    event.isComposing ||
    event.keyCode === 229
  );
}

export function shortcutLabel(key: string): string {
  if (key.includes(' ')) return key.split(' ').map(shortcutLabel).join(' / ');
  if (key === 'Escape') return 'Esc';
  if (key === 'Plus') return '+';
  if (key === 'Control+A') return 'Ctrl+A';
  if (key === 'Meta+A') return '⌘A';
  return key.length === 1 ? key.toUpperCase() : key;
}

export type ShortcutScope = 'global' | 'page' | 'gallery' | 'selection' | 'viewer';
export type ShortcutHandler = (key: string) => boolean;
type Binding = { handle: ShortcutHandler; available: () => boolean };

export function createShortcuts() {
  const bindings = new Map<string, Set<Binding>>();

  function register(scope: ShortcutScope, key: string, binding: Binding) {
    const id = `${scope}:${key}`;
    const handlers = bindings.get(id) ?? new Set<Binding>();
    bindings.set(id, handlers);
    handlers.add(binding);
    return () => {
      handlers.delete(binding);
      if (!handlers.size) bindings.delete(id);
    };
  }

  function available(scope: ShortcutScope, key: string) {
    const handlers = bindings.get(`${scope}:${key}`);
    return handlers && Array.from(handlers).some((binding) => binding.available());
  }

  function dispatch(event: KeyboardEvent, viewingPhoto: boolean) {
    if (typeof event.key !== 'string') return;
    const target = event.target;
    const shiftedLetter = event.shiftKey && /^[A-Z]$/.test(event.key);
    let key = event.key === '+' ? 'Plus' : shiftedLetter ? `Shift+${event.key}` : event.key;
    if (event.ctrlKey || event.metaKey) {
      if (event.ctrlKey === event.metaKey || event.shiftKey || event.key.toLowerCase() !== 'a')
        return;
      key = event.metaKey ? 'Meta+A' : 'Control+A';
    }
    if (
      (event.key.length !== 1 && !['Escape', 'Delete', 'Backspace'].includes(event.key)) ||
      // Radix tooltips consume Escape before it reaches the gallery selection.
      (event.defaultPrevented && event.key !== 'Escape') ||
      event.repeat ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      (event.shiftKey && event.key !== '?' && event.key !== '+' && !shiftedLetter) ||
      !(target instanceof Element) ||
      (target instanceof HTMLElement && target.isContentEditable) ||
      target.closest(
        'input, textarea, select, [role="textbox"], [role="combobox"], [role="menu"], [role="listbox"], [aria-haspopup][aria-expanded="true"], [inert], [aria-hidden="true"]',
      )
    )
      return;

    const dialog = target.closest('[role="dialog"], [role="alertdialog"]');
    if (viewingPhoto ? !dialog?.hasAttribute('data-shortcut-viewer') : dialog) return;

    const scopes = viewingPhoto ? ['viewer'] : ['selection', 'gallery', 'page', 'global'];
    for (const scope of scopes) {
      const handlers = bindings.get(`${scope}:${key}`);
      if (!handlers) continue;
      for (const binding of handlers) {
        if (binding.available() && binding.handle(key)) {
          event.preventDefault();
          return;
        }
      }
    }
  }

  return { register, dispatch, available };
}

export const ShortcutContext = createContext<ReturnType<typeof createShortcuts> | null>(null);
