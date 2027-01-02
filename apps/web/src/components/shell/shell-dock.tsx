import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useContext, useEffect, useId, useLayoutEffect, useRef } from 'react';

import { BrowseHistoryContext, useRestoreOrigin } from '@/hooks/use-browse-history';
import { useExpandedLayout } from '@/hooks/use-responsive-layout';
import { useShortcut } from '@/hooks/use-shortcut';
import {
  SEARCH_PATH,
  searchHref,
  updateGalleryHistory,
  withSearchQuery,
  type SearchSubmission,
} from '@/lib/photo-search';
import { SEARCH_SHORTCUT, ShortcutContext } from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import { SIDE_PANEL_WIDTH } from '../responsive-side-panel';
import { ShellSearch } from '../search/shell-search';
import { TaskBar } from '../tasks/task-bar';
import { morphTransition } from '../ui/morph-origin';
import { ShellNavigation, useNavigationKeys } from './shell-navigation';
import { ShortcutHelp } from './shortcut-help';

import chrome from '../gallery-chrome.module.css';

export type SearchMode = 'closed' | 'idle' | 'focused';

export function ShellDock({
  navigationRef,
  pendingCollectionRef,
  pendingSearchEntryRef,
  layoutId,
  expanded,
  filterOpen,
  searchMode,
  setSearchMode,
  showFilter,
  closeFilter,
}: {
  navigationRef: React.RefObject<HTMLDivElement | null>;
  layoutId: string;
  expanded: boolean;
  filterOpen: boolean;
  pendingSearchEntryRef: React.RefObject<{ text?: string } | null>;
  pendingCollectionRef: React.RefObject<string | null>;
  searchMode: SearchMode;
  setSearchMode: (mode: SearchMode) => void;
  showFilter: (fromShell: boolean) => void;
  closeFilter: () => void;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const history = useContext(BrowseHistoryContext);
  const router = useRouter();
  const onSearchPage = pathname === SEARCH_PATH;
  const desktop = useExpandedLayout();
  const reducedMotion = useReducedMotion();
  const iconId = useId();
  const dockRef = useRef<HTMLDivElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  useRestoreOrigin(searchButtonRef);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef(false);
  const previousPathRef = useRef(pathname);
  const pendingSettingsRef = useRef(false);
  const viewerActive = useAppStore((state) => state.viewerActive);
  const viewingPhoto = params.has('photo') || viewerActive;
  const searching = searchMode !== 'closed' && !expanded && !viewingPhoto;
  const modalSearch = searching && !onSearchPage;
  const closeSearch = () => {
    restoreFocusRef.current = true;
    setSearchMode('closed');
  };

  const shortcuts = useContext(ShortcutContext);
  const keys = useNavigationKeys();
  useShortcut('global', Object.values(keys).filter(Boolean).join(' '), (key) => {
    const destination = Object.entries(keys).find(([, shortcut]) => shortcut === key);
    if (!destination) return false;
    setSearchMode('closed');
    pendingSettingsRef.current = destination[0] === 'settings' && pathname !== '/settings';
    router.push(`/${destination[0]}`);
    return true;
  });
  useShortcut('global', SEARCH_SHORTCUT, () => {
    if (searching) searchInputRef.current?.focus({ preventScroll: true });
    else setSearchMode('focused');
    return true;
  });
  useEffect(() => {
    if ((expanded && !viewingPhoto) || !shortcuts) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!viewingPhoto && navigationRef.current?.closest('[inert], [aria-hidden="true"]')) return;
      shortcuts.dispatch(event, viewingPhoto);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded, viewingPhoto, shortcuts, navigationRef]);

  useLayoutEffect(() => {
    if (previousPathRef.current !== pathname) {
      // The mobile index is in the layout; Next's page scroll target is hidden.
      if (pendingSettingsRef.current && pathname === '/settings') {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      pendingSettingsRef.current = false;
      if (pendingCollectionRef.current === pathname) {
        window.history.replaceState({ ...window.history.state, collectionDepth: 1 }, '');
      }
      pendingCollectionRef.current = null;
    }
    if (onSearchPage && pendingSearchEntryRef.current) {
      window.history.replaceState(
        {
          ...window.history.state,
          photoSearchDepth: 1,
          photoSearchText: pendingSearchEntryRef.current.text,
        },
        '',
      );
      pendingSearchEntryRef.current = null;
    }
    const leavingGallery = previousPathRef.current !== pathname && !onSearchPage;
    if (leavingGallery) closeFilter();
    if (viewingPhoto || leavingGallery) {
      setSearchMode('closed');
    } else if (onSearchPage) {
      setSearchMode('idle');
    }
    previousPathRef.current = pathname;
  }, [
    pathname,
    onSearchPage,
    closeFilter,
    setSearchMode,
    viewingPhoto,
    pendingSearchEntryRef,
    pendingCollectionRef,
  ]);

  useEffect(() => {
    if (!searching && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      searchButtonRef.current?.focus();
    }
  }, [searching]);

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const dock = dockRef.current;
    if (!searching || !viewport || !dock) return;
    const positionDock = () => {
      const bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      dock.style.setProperty('--shell-keyboard', `${bottom}px`);
      dock.style.setProperty('--shell-viewport-height', `${viewport.height}px`);
    };
    positionDock();
    viewport.addEventListener('resize', positionDock);
    viewport.addEventListener('scroll', positionDock);
    return () => {
      viewport.removeEventListener('resize', positionDock);
      viewport.removeEventListener('scroll', positionDock);
      dock.style.removeProperty('--shell-keyboard');
      dock.style.removeProperty('--shell-viewport-height');
    };
  }, [searching]);

  const submit = (query: SearchSubmission, original?: string) => {
    if (!onSearchPage && !query.q && !query.mode) return;
    const current = new URLSearchParams(onSearchPage ? window.location.search : '');
    const href = searchHref(withSearchQuery(current, query));
    if (onSearchPage) {
      if (href !== window.location.pathname + window.location.search) {
        updateGalleryHistory('photoSearchDepth', href);
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      window.history.replaceState({ ...window.history.state, photoSearchText: original }, '');
    } else {
      history?.markOrigin('shell-search');
      pendingSearchEntryRef.current = { text: original };
      router.push(href);
    }
  };

  return (
    <m.div
      layout
      layoutRoot
      layoutScroll
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-lvh"
    >
      <ShortcutHelp />
      {modalSearch && (
        <div
          aria-hidden="true"
          className="pointer-events-auto absolute inset-0"
          onClick={closeSearch}
        />
      )}
      <m.div
        ref={dockRef}
        layout={!reducedMotion}
        transition={reducedMotion ? { duration: 0 } : morphTransition}
        data-slot="shell-dock"
        data-searching={searching}
        style={{ left: filterOpen && desktop ? `calc(50% - ${SIDE_PANEL_WIDTH / 2}px)` : '50%' }}
        className={cn(
          'absolute bottom-[calc(var(--shell-keyboard,0px)+var(--shell-bottom))] flex max-w-[calc(100%-2*var(--shell-gutter))] -translate-x-1/2 items-end gap-2 [anchor-name:--toast-anchor]',
          !modalSearch && 'pointer-events-auto',
          chrome.dock,
          searching && 'w-[min(34rem,calc(100%-2rem))]',
        )}
      >
        <m.div
          ref={navigationRef}
          tabIndex={-1}
          layout={!reducedMotion}
          layoutAnchor={{ x: 0, y: 1 }}
          transition={reducedMotion ? { duration: 0 } : morphTransition}
          data-slot="shell-bar"
          data-expanded={expanded}
          className={cn(
            'group/shell relative isolate flex min-w-0 items-center rounded-full border border-transparent p-1',
            modalSearch && 'pointer-events-auto',
            searching ? 'flex-1' : 'w-max',
          )}
        >
          <m.div
            data-slot="shell-surface"
            layoutId={reducedMotion ? undefined : layoutId}
            className="glass pointer-events-none absolute inset-0 -z-10 group-has-[[data-slot=input-group-control]:focus-visible]/shell:ring-2 group-has-[[data-slot=input-group-control]:focus-visible]/shell:ring-ring/50"
            style={{ borderRadius: 24, opacity: reducedMotion && expanded ? 0 : undefined }}
            transition={morphTransition}
          />
          <AnimatePresence initial={false} mode="popLayout">
            {searching ? (
              <ShellSearch
                key="search"
                inputRef={searchInputRef}
                iconId={iconId}
                focusOnOpen={searchMode === 'focused'}
                filterOpen={onSearchPage && filterOpen}
                committed={
                  onSearchPage
                    ? {
                        q: params.get('q') ?? undefined,
                        place: params.get('place') ?? undefined,
                      }
                    : {}
                }
                onSubmit={submit}
                modal={modalSearch}
                onCollection={(href) => {
                  setSearchMode('closed');
                  if (href !== pathname) {
                    if (!onSearchPage) history?.markOrigin('shell-search');
                    pendingCollectionRef.current = href;
                  }
                  router.push(href);
                }}
                onFilter={() => {
                  showFilter(true);
                  if (!onSearchPage) {
                    history?.markOrigin('shell-search');
                    pendingSearchEntryRef.current = {};
                    router.push(SEARCH_PATH);
                  }
                }}
                onClose={closeSearch}
              />
            ) : (
              <ShellNavigation
                key="navigation"
                iconId={iconId}
                pathname={pathname}
                expanded={expanded}
                onSettingsNavigate={() => {
                  pendingSettingsRef.current = pathname !== '/settings';
                }}
                onSearch={() => setSearchMode('focused')}
                searchButtonRef={searchButtonRef}
              />
            )}
          </AnimatePresence>
        </m.div>
        <TaskBar
          onOpen={() => setSearchMode('closed')}
          onIdleClose={() => navigationRef.current?.focus()}
        />
      </m.div>
    </m.div>
  );
}
