'use client';

import { ArrowLeft } from 'lucide-react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

import { IconButton } from './icon-button';

export function PageHeader({
  title,
  subtitle,
  backHref,
  onBackNavigate,
  backButton,
  center,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  backHref?: string;
  onBackNavigate?: React.ComponentProps<typeof Link>['onNavigate'];
  backButton?: React.ReactNode;
  center?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const t = useTranslations();
  // Snapshot the sticky root so child projection cancels document-scroll changes.
  return (
    <m.header
      layout
      layoutRoot
      className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-2 px-3 py-2 sm:px-4"
    >
      <div className="flex min-w-0 items-center gap-2">
        {backButton}
        {backHref && (
          <IconButton label={t('back')} asChild>
            <Link href={backHref} onNavigate={onBackNavigate}>
              <ArrowLeft />
            </Link>
          </IconButton>
        )}
        <div className="max-w-[35vw] min-w-0">
          <h1 className="truncate text-base font-medium sm:text-xl" title={title}>
            {title}
          </h1>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {center && <div className="absolute left-1/2 hidden -translate-x-1/2 md:block">{center}</div>}
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </m.header>
  );
}
