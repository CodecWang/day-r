import { createContext } from 'react';

export const SEARCH_SHORTCUT = '/';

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
    const target = event.target;
    if (
      (event.key.length !== 1 && event.key !== 'Escape') ||
      // Radix tooltips consume Escape before it reaches the gallery selection.
      (event.defaultPrevented && event.key !== 'Escape') ||
      event.repeat ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (event.shiftKey && event.key !== '?') ||
      !(target instanceof Element) ||
      (target instanceof HTMLElement && target.isContentEditable) ||
      target.closest(
        'input, textarea, select, [role="textbox"], [role="combobox"], [role="menu"], [role="listbox"], [aria-haspopup][aria-expanded="true"], [data-slot="popover-content"], [inert], [aria-hidden="true"]',
      )
    )
      return;

    const dialog = target.closest('[role="dialog"], [role="alertdialog"]');
    if (viewingPhoto ? !dialog?.hasAttribute('data-shortcut-viewer') : dialog) return;

    const scopes = viewingPhoto ? ['viewer'] : ['selection', 'gallery', 'page', 'global'];
    for (const scope of scopes) {
      const handlers = bindings.get(`${scope}:${event.key}`);
      if (!handlers) continue;
      for (const binding of handlers) {
        if (binding.available() && binding.handle(event.key)) {
          event.preventDefault();
          return;
        }
      }
    }
  }

  return { register, dispatch, available };
}

export const ShortcutContext = createContext<ReturnType<typeof createShortcuts> | null>(null);
