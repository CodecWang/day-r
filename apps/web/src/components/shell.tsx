'use client';

import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

import { TaskBar } from './task-bar';
import { TaskProvider } from './tasks';
import { morphTransition, ShellAnchorContext } from './ui/morph-origin';

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const t = useTranslations();
  const layoutId = useId();
  const navigationRef = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();

  const [expanded, setExpanded] = useState(false);
  const anchor = useMemo(() => ({ layoutId, setExpanded }), [layoutId]);

  return (
    <TaskProvider>
      <ShellAnchorContext value={anchor}>
        <main className="min-h-dvh pb-[env(safe-area-inset-bottom)]">{children}</main>
        <m.div
          layout
          layoutRoot
          data-slot="shell-dock"
          className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2"
        >
          <m.nav
            ref={navigationRef}
            tabIndex={-1}
            layout
            layoutRoot
            data-slot="shell-bar"
            data-expanded={expanded}
            aria-label={t('library')}
            className="relative isolate flex w-max items-center rounded-full border border-transparent p-1"
          >
            <m.div
              data-slot="shell-surface"
              layoutId={layoutId}
              className="glass pointer-events-none absolute inset-0 -z-10 shadow-[0_8px_40px_-8px_#0003]"
              style={{ borderRadius: 24 }}
              transition={morphTransition}
            />
            <m.div
              data-slot="shell-content"
              className="flex items-center gap-1"
              inert={expanded}
              aria-hidden={expanded || undefined}
              initial={false}
              animate={{ opacity: expanded ? 0 : 1 }}
              transition={{
                duration: reducedMotion ? 0 : 0.12,
                delay: reducedMotion || expanded ? 0 : 0.08,
              }}
            >
              {(['photos', 'albums', 'settings'] as const).map((key) => (
                <Link
                  key={key}
                  href={`/${key}`}
                  aria-current={pathname.startsWith(`/${key}`) ? 'page' : undefined}
                  className={cn(
                    'flex h-9 items-center justify-center rounded-full px-2 text-sm transition-colors hover:bg-muted focus-visible:outline-offset-0 sm:px-4',
                    pathname.startsWith(`/${key}`) && 'bg-muted font-medium',
                  )}
                >
                  {t(key)}
                </Link>
              ))}
            </m.div>
          </m.nav>
          <TaskBar onIdleClose={() => navigationRef.current?.focus()} />
        </m.div>
      </ShellAnchorContext>
    </TaskProvider>
  );
}
