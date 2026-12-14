'use client';

import { useTranslations } from 'next-intl';

import { useLoadingDelay } from '../loading';
import { Spinner } from '../ui/spinner';

export function PhotoViewerLoading() {
  const t = useTranslations();
  const visible = useLoadingDelay();

  if (!visible) return null;

  return (
    <output
      data-slot="viewer-loading"
      className="glass grid place-items-center p-1.5 text-foreground"
    >
      <Spinner />
      <span className="sr-only">{t('loading')}</span>
    </output>
  );
}
