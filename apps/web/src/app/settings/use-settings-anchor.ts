import { useEffect } from 'react';

// Next can resolve the fragment before asynchronously loaded settings have their final height.
export function useSettingsAnchor(id: string, ready: boolean) {
  useEffect(() => {
    if (ready && window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id, ready]);
}
