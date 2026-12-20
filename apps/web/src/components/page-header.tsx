'use client';

import { ArrowLeft } from 'lucide-react';
import { cubicBezier } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useLayoutEffect, useRef } from 'react';

import { useButtonShortcut } from '@/hooks/use-shortcut';
import { navigateBackFromCollection } from '@/lib/photo-search';
import { cn } from '@/lib/utils';

import { IconButton } from './icon-button';

import chrome from './gallery-chrome.module.css';
import styles from './page-header.module.css';

const reveal = cubicBezier(0.3, 0, 0.3, 1);

export function PageHeader({
  title,
  documentTitle = title,
  subtitle,
  overlay,
  backHref,
  backClassName,
  onBackNavigate = navigateBackFromCollection,
  backButton,
  center,
  children,
}: {
  title: string;
  documentTitle?: string;
  subtitle?: React.ReactNode;
  overlay?: boolean;
  backHref?: string;
  backClassName?: string;
  onBackNavigate?: React.ComponentProps<typeof Link>['onNavigate'];
  backButton?: React.ReactNode;
  center?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const t = useTranslations();
  const back = useButtonShortcut<HTMLAnchorElement>('page', 'b');
  const headerRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    if (overlay) {
      header.style.setProperty('--scrim-strength', '1');
      return;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let previous = -1;
    const update = () => {
      const distance = Math.max(0, Math.min(window.scrollY, 36));
      const progress = reduced.matches && distance > 0 ? 36 : distance;
      if (progress === previous) return;
      previous = progress;
      header.style.setProperty('--scrim-strength', String(reveal(progress / 36)));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    reduced.addEventListener('change', update);
    return () => {
      window.removeEventListener('scroll', update);
      reduced.removeEventListener('change', update);
    };
  }, [overlay]);

  // Snapshot the sticky root so child projection cancels document-scroll changes.
  return (
    <m.header
      ref={headerRef}
      data-slot="page-header"
      layout
      layoutRoot
      className={cn(
        '@container/header sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 sm:px-4',
        styles.header,
        chrome.header,
        overlay && 'pointer-events-none [&>div]:pointer-events-auto',
      )}
    >
      <title>{`${documentTitle} · DayR`}</title>
      <div className="flex min-w-0 items-center gap-2">
        {backButton}
        {backHref && (
          <IconButton label={t('back')} className={backClassName} asChild>
            <Link href={backHref} replace onNavigate={onBackNavigate} {...back}>
              <ArrowLeft />
            </Link>
          </IconButton>
        )}
        <div className="max-w-[35cqw] min-w-0">
          <h1 tabIndex={-1} className="truncate text-base font-medium sm:text-xl" title={title}>
            {title}
          </h1>
          {subtitle && <p className="text-xs text-foreground">{subtitle}</p>}
        </div>
      </div>
      {center && (
        <div className="absolute left-1/2 hidden -translate-x-1/2 @min-[46rem]/header:block">
          {center}
        </div>
      )}
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </m.header>
  );
}
