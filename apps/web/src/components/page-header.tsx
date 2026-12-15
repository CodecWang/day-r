'use client';

import { ArrowLeft } from 'lucide-react';
import { cubicBezier } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useLayoutEffect, useRef } from 'react';

import { useButtonShortcut } from '@/hooks/use-shortcut';
import { cn } from '@/lib/utils';

import { IconButton } from './icon-button';

import styles from './page-header.module.css';

const reveal = cubicBezier(0.3, 0, 0.3, 1);

export function PageHeader({
  title,
  photoScrim,
  subtitle,
  backHref,
  onBackNavigate,
  backButton,
  center,
  children,
}: {
  title: string;
  photoScrim?: boolean;
  subtitle?: React.ReactNode;
  backHref?: string;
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
    if (!photoScrim || !header) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let previous = -1;
    const update = () => {
      const distance = Math.max(0, Math.min(window.scrollY, 36));
      const progress = reduced.matches && distance > 0 ? 36 : distance;
      if (progress === previous) return;
      previous = progress;
      header.style.setProperty('--header-opacity', String(reveal(Math.min(progress / 30, 1))));
      header.style.setProperty('--title-opacity', String(reveal(progress / 36)));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    reduced.addEventListener('change', update);
    return () => {
      window.removeEventListener('scroll', update);
      reduced.removeEventListener('change', update);
    };
  }, [photoScrim]);

  // Snapshot the sticky root so child projection cancels document-scroll changes.
  return (
    <m.header
      ref={headerRef}
      layout
      layoutRoot
      className={cn(
        'sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 px-3 py-2 sm:px-4',
        photoScrim && styles.galleryHeader,
      )}
    >
      <div className={cn('flex min-w-0 items-center gap-2', photoScrim && 'relative')}>
        {photoScrim && <div aria-hidden="true" data-slot="title-scrim" className={styles.scrim} />}
        {backButton}
        {backHref && (
          <IconButton label={t('back')} asChild>
            <Link href={backHref} onNavigate={onBackNavigate} {...back}>
              <ArrowLeft />
            </Link>
          </IconButton>
        )}
        <div className="max-w-[35vw] min-w-0">
          <h1 className="truncate text-base font-medium sm:text-xl" title={title}>
            {title}
          </h1>
          {subtitle && (
            <p className={cn('text-xs', photoScrim ? 'text-foreground' : 'text-muted-foreground')}>
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {center && <div className="absolute left-1/2 hidden -translate-x-1/2 md:block">{center}</div>}
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </m.header>
  );
}
