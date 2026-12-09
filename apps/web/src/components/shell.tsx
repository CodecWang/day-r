'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { TaskPanel } from './tasks';

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const t = useTranslations();
  return (
    <>
      <main className="min-h-dvh pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {children}
        <TaskPanel />
      </main>
      <nav
        aria-label={t('library')}
        className="glass fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-40 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-1 shadow-[0_8px_40px_-8px_#0003]"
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
      </nav>
    </>
  );
}
