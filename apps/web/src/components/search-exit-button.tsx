'use client';

import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';

import { galleryHistoryDepth } from '@/lib/photo-search';

import { IconButton } from './icon-button';
import { Button } from './ui/button';

export function SearchExitButton({ iconOnly = false }: { iconOnly?: boolean }) {
  const t = useTranslations('photoSearch');
  const router = useRouter();
  const exit = () => {
    const depth = galleryHistoryDepth('photoSearchDepth');
    if (depth) window.history.go(-depth);
    else router.replace('/photos');
  };
  return iconOnly ? (
    <IconButton label={t('exit')} onClick={exit}>
      <ArrowLeft />
    </IconButton>
  ) : (
    <Button variant="ghost" className="rounded-full" onClick={exit}>
      <ArrowLeft data-icon="inline-start" />
      {t('exit')}
    </Button>
  );
}
