'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { TaskPanel } from './tasks';
import { useId, useMemo, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { morphTransition, ShellAnchorContext } from './ui/morph-origin';

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const t = useTranslations();
  const layoutId = useId();
  const [expanded, setExpanded] = useState(false);
  const reducedMotion = useReducedMotion();
  const anchor = useMemo(() => ({ layoutId, setExpanded }), [layoutId]);
  return (
    <ShellAnchorContext value={anchor}>
      <main className="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {children}
        <TaskPanel />
      </main>
      <m.nav
        layout
        layoutRoot
        data-slot="shell-bar"
        data-expanded={expanded}
        aria-label={t('library')}
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-40 isolate flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center rounded-full border border-transparent p-1"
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
                'flex h-9 items-center justify-center rounded-full px-4 text-sm transition-colors hover:bg-muted focus-visible:outline-offset-0',
                pathname.startsWith(`/${key}`) && 'bg-muted font-medium',
              )}
            >
              {t(key)}
            </Link>
          ))}
        </m.div>
      </m.nav>
    </ShellAnchorContext>
  );
}
