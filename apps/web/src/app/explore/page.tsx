'use client';

import { useTranslations } from 'next-intl';

import { PageHeader } from '@/components/page-header';

export default function ExplorePage() {
  const t = useTranslations();
  return <PageHeader title={t('explore')} />;
}
