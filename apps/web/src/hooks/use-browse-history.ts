'use client';

import { usePathname } from 'next/navigation';
import { createContext, useContext, useLayoutEffect, useState } from 'react';

import type { FilterDraft } from './use-photo-filters';

type Visit = {
  path: string;
  filters?: FilterDraft;
  people?: string;
  tags?: string;
  city?: string;
  cityLimit?: number;
  origin?: { key: string; scrollY: number; scrollLeft: number; scrollTop: number };
};

// Store only an opaque key in browser history. Drafts live for this Shell's lifetime.
export function createBrowseHistory() {
  const visits = new Map<string, Visit>();
  function read(path: string) {
    const visit = visits.get(window.history.state?.browseId);
    return visit?.path === path ? visit : undefined;
  }
  function remember(changes: Partial<Omit<Visit, 'path'>>) {
    const path = window.location.pathname;
    const state = window.history.state;
    let id = state?.browseId;
    if (!visits.has(id)) {
      id = crypto.getRandomValues(new Uint32Array(3)).join('-');
      window.history.replaceState({ ...state, browseId: id }, '');
    }
    const visit = { ...read(path), path, ...changes };
    visits.delete(id);
    visits.set(id, visit);
    if (visits.size > 100) visits.delete(visits.keys().next().value!);
  }
  function markOrigin(key: string) {
    const link = findOrigin(key);
    const scroller = link?.closest('[data-return-scroll]');
    remember({
      origin: {
        key,
        scrollY: window.scrollY,
        scrollLeft: scroller?.scrollLeft ?? 0,
        scrollTop: scroller?.scrollTop ?? 0,
      },
    });
  }
  return { read, remember, markOrigin };
}

export function findOrigin(key: string) {
  return document.querySelector<HTMLElement>(`main [data-return-key="${CSS.escape(key)}"]`);
}

export const BrowseHistoryContext = createContext<ReturnType<typeof createBrowseHistory> | null>(
  null,
);

export function useBrowseHistory() {
  const store = useContext(BrowseHistoryContext);
  if (!store) throw new Error('BrowseHistoryContext is required');
  const pathname = usePathname();
  const [visit] = useState(() => store.read(pathname));
  return { visit, remember: store.remember };
}

export function useRestoreOrigin(searchButtonRef: React.RefObject<HTMLButtonElement | null>) {
  const store = useContext(BrowseHistoryContext);
  const pathname = usePathname();
  useLayoutEffect(() => {
    const origin = store?.read(pathname)?.origin;
    if (!origin || new URLSearchParams(window.location.search).has('photo')) return;
    const main = document.querySelector('main');
    if (!main) return;
    let frame = 0;
    const stop = () => {
      clearTimeout(timeout);
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', stop, true);
      window.removeEventListener('pointerdown', stop, true);
      window.removeEventListener('wheel', stop, true);
    };
    let restored: HTMLElement | undefined;
    const restore = () => {
      if (restored?.isConnected) return;
      const link = origin.key === 'shell-search' ? searchButtonRef.current : findOrigin(origin.key);
      if (!link?.getClientRects().length) {
        if (document.activeElement === document.body) {
          main.querySelector('h1')?.focus({ preventScroll: true });
        }
        return;
      }
      restored = link;
      window.scrollTo({ top: origin.scrollY, behavior: 'instant' });
      link.closest('[data-return-scroll]')?.scrollTo({
        left: origin.scrollLeft,
        top: origin.scrollTop,
        behavior: 'instant',
      });
      link.focus({ preventScroll: true });
    };
    // The originating list may be behind Suspense or waiting for its query.
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(restore);
    });
    const timeout = window.setTimeout(stop, 5000);
    observer.observe(origin.key === 'shell-search' ? document.body : main, {
      childList: true,
      subtree: true,
    });
    window.addEventListener('keydown', stop, true);
    window.addEventListener('pointerdown', stop, true);
    window.addEventListener('wheel', stop, true);
    frame = requestAnimationFrame(restore);
    return stop;
  }, [pathname, store, searchButtonRef]);
}
