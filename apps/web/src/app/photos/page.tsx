'use client';

import { Suspense } from 'react';
import { PhotoGallery } from '@/components/photo-gallery';
import { Loading } from '@/components/feedback';

export default function PhotosPage() {
  return (
    <>
      <Suspense fallback={<Loading />}>
        <PhotoGallery />
      </Suspense>
    </>
  );
}
