'use client';

import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

import { EmptyState } from '@/components/feedback';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  const t = useTranslations('errors');
  return (
    <div className="empty-page">
      <EmptyState
        heading="h1"
        illustration="not-found"
        title={t('pageMissing')}
        description={t('pageMissingHint')}
      >
        <Button asChild className="rounded-full">
          <Link href="/photos" replace>
            <ArrowLeft data-icon="inline-start" />
            {t('backToLibrary')}
          </Link>
        </Button>
      </EmptyState>
    </div>
  );
}
