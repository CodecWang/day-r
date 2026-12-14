'use client';

import { ArrowLeft } from 'lucide-react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

import { IconButton } from './icon-button';

export function PageHeader({
  title,
  backHref,
  onBackNavigate,
  backButton,
  center,
  children,
}: {
  title: string;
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
        <h1 className="max-w-[35vw] truncate text-base font-medium sm:text-xl" title={title}>
          {title}
        </h1>
      </div>
      {center && <div className="absolute left-1/2 hidden -translate-x-1/2 md:block">{center}</div>}
      <div className="flex shrink-0 items-center gap-1">{children}</div>
    </m.header>
  );
}
