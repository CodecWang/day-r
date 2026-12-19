import { Suspense } from 'react';

import { InlineLoading } from '@/components/loading';

import { MapBrowser } from './map-browser';

export default function MapPage() {
  return (
    <Suspense fallback={<InlineLoading />}>
      <MapBrowser />
    </Suspense>
  );
}
