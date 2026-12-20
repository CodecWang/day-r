'use client';

import { useTranslations } from 'next-intl';
import { Suspense } from 'react';

import { PhotoGallery } from '@/components/gallery/photo-gallery';
import { PhotoGridSkeleton } from '@/components/loading';

export default function FavoritesPage() {
  const t = useTranslations();
  return (
    <Suspense fallback={<PhotoGridSkeleton />}>
      <PhotoGallery collection={{ favorite: 'true' }} title={t('favorites.title')} />
    </Suspense>
  );
}
