'use client';

import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';

import { useButtonShortcut } from '@/hooks/use-shortcut';
import { galleryHistoryDepth } from '@/lib/photo-search';

import { IconButton } from '../icon-button';
import { Button } from '../ui/button';

export function SearchExitButton({ iconOnly = false }: { iconOnly?: boolean }) {
  const t = useTranslations('photoSearch');
  const router = useRouter();
  const back = useButtonShortcut('page', 'b');
  const exit = () => {
    const depth = galleryHistoryDepth('photoSearchDepth');
    if (depth) window.history.go(-depth);
    else router.replace('/photos');
  };
  return iconOnly ? (
    <IconButton label={t('exit')} onClick={exit} {...back}>
      <ArrowLeft />
    </IconButton>
  ) : (
    <Button className="rounded-full" onClick={exit} {...back}>
      <ArrowLeft data-icon="inline-start" />
      {t('exit')}
    </Button>
  );
}
