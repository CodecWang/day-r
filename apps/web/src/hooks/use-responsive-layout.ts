import { useCallback, useSyncExternalStore } from 'react';

function useLayoutQuery(query: string) {
  const subscribe = useCallback(
    (update: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', update);
      return () => media.removeEventListener('change', update);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function useCompactLayout() {
  return useLayoutQuery('(width < 40rem)');
}

export function useCoarsePointer() {
  return useLayoutQuery('(pointer: coarse)');
}

export function useExpandedLayout() {
  return useLayoutQuery('(width >= 64rem)');
}
