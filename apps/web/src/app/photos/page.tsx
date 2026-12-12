'use client';

import { Suspense } from 'react';

import { Loading } from '@/components/feedback';
import { PhotoGallery } from '@/components/photo-gallery';

export default function PhotosPage() {
  return (
    <>
      <Suspense fallback={<Loading />}>
        <PhotoGallery />
      </Suspense>
    </>
  );
}
