'use client';

import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

import { EmptyState } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { useButtonShortcut } from '@/hooks/use-shortcut';

export default function NotFound() {
  const t = useTranslations('errors');
  const back = useButtonShortcut<HTMLAnchorElement>('page', 'b');
  return (
    <div className="empty-page">
      <title>{`${t('pageMissing')} · DayR`}</title>
      <EmptyState
        heading="h1"
        illustration="not-found"
        title={t('pageMissing')}
        description={t('pageMissingHint')}
      >
        <Button asChild className="rounded-full">
          <Link href="/photos" replace {...back}>
            <ArrowLeft data-icon="inline-start" />
            {t('backToLibrary')}
          </Link>
        </Button>
      </EmptyState>
    </div>
  );
}
