import { useEffect, useSyncExternalStore } from 'react';

function subscribeToHashChange(update: () => void) {
  window.addEventListener('hashchange', update);
  return () => window.removeEventListener('hashchange', update);
}

export function useSettingsHash(id: string) {
  return useSyncExternalStore(
    subscribeToHashChange,
    () => window.location.hash === `#${id}`,
    () => false,
  );
}

// Next can resolve the fragment before asynchronously loaded settings have their final height.
export function useSettingsAnchor(id: string, ready: boolean) {
  useEffect(() => {
    if (ready && window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id, ready]);
}
