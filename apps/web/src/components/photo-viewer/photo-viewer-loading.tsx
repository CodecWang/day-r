'use client';

import { LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

export function PhotoViewerLoading() {
  const t = useTranslations();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timeout = setTimeout(() => setVisible(true), 200);
    return () => clearTimeout(timeout);
  }, []);

  if (!visible) return null;

  return (
    <output
      data-slot="viewer-loading"
      className="glass grid place-items-center p-1.5 text-foreground"
    >
      <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
      <span className="sr-only">{t('loading')}</span>
    </output>
  );
}
