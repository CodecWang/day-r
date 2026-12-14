'use client';

import { Suspense } from 'react';

import { PhotoGridSkeleton } from '@/components/loading';
import { PhotoGallery } from '@/components/photo-gallery';

export default function PhotosPage() {
  return (
    <>
      <Suspense fallback={<PhotoGridSkeleton />}>
        <PhotoGallery />
      </Suspense>
    </>
  );
}
