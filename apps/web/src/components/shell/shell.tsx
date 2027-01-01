'use client';

import { LayoutGroup } from 'motion/react';
import { usePathname } from 'next/navigation';
import { Suspense, useCallback, useId, useMemo, useRef, useState } from 'react';

import { BrowseHistoryContext, createBrowseHistory } from '@/hooks/use-browse-history';
import { SEARCH_PATH, SearchFilterContext } from '@/lib/photo-search';
import { createShortcuts, ShortcutContext } from '@/lib/shortcuts';

import { TaskProvider } from '../tasks/tasks';
import { ShellAnchorContext } from '../ui/morph-origin';
import { ShellDock, type SearchMode } from './shell-dock';

export function Shell({ children }: { children: React.ReactNode }) {
  const [shortcuts] = useState(createShortcuts);
  const [history] = useState(createBrowseHistory);
  const layoutId = useId();
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  const [searchMode, setSearchMode] = useState<SearchMode>('closed');
  const [filter, setFilter] = useState({ path: '', fromShell: false });
  const filterOpen = filter.path === pathname;
  const navigationRef = useRef<HTMLDivElement>(null);
  const shellTriggerRef = useRef<HTMLButtonElement>(null);
  const pendingSearchEntryRef = useRef<{ text?: string } | null>(null);
  const pendingCollectionRef = useRef<string | null>(null);
  const anchor = useMemo(
    () => ({
      layoutId,
      getElement: () => navigationRef.current,
      setExpanded: (open: boolean) => {
        setExpanded(open);
        if (open) setSearchMode('closed');
      },
    }),
    [layoutId],
  );
  const showFilter = useCallback(
    (fromShell: boolean) => setFilter({ path: fromShell ? SEARCH_PATH : pathname, fromShell }),
    [pathname],
  );
  const closeFilter = useCallback(
    () => setFilter((previous) => (previous.path ? { ...previous, path: '' } : previous)),
    [],
  );

  if (pathname === '/shared' || pathname === '/invite') return <main>{children}</main>;

  if (
    process.env.NODE_ENV === 'development' &&
    (pathname === '/dev/feedback' || pathname === '/dev/tasks' || pathname === '/dev/navigation')
  ) {
    return <main>{children}</main>;
  }

  return (
    <ShortcutContext value={shortcuts}>
      <TaskProvider>
        <ShellAnchorContext value={anchor}>
          <BrowseHistoryContext value={history}>
            <SearchFilterContext
              value={{
                open: filterOpen,
                fromShell: filter.fromShell && searchMode !== 'closed',
                shellTriggerRef,
                markSearchEntry: () => {
                  pendingSearchEntryRef.current = {};
                },
                markCollectionEntry: (href, source) => {
                  if (href !== pathname) {
                    if (source && !new URLSearchParams(window.location.search).has('photo')) {
                      history.markOrigin(source);
                    }
                    pendingCollectionRef.current = href;
                  }
                },
                show: showFilter,
                close: closeFilter,
              }}
            >
              <main
                className="shell-main min-h-dvh"
                inert={searchMode !== 'closed' && pathname !== SEARCH_PATH}
              >
                {children}
              </main>
              <LayoutGroup>
                <Suspense>
                  <ShellDock
                    navigationRef={navigationRef}
                    pendingCollectionRef={pendingCollectionRef}
                    pendingSearchEntryRef={pendingSearchEntryRef}
                    layoutId={layoutId}
                    expanded={expanded}
                    filterOpen={filterOpen}
                    searchMode={searchMode}
                    setSearchMode={setSearchMode}
                    showFilter={showFilter}
                    closeFilter={closeFilter}
                  />
                </Suspense>
              </LayoutGroup>
            </SearchFilterContext>
          </BrowseHistoryContext>
        </ShellAnchorContext>
      </TaskProvider>
    </ShortcutContext>
  );
}
