'use client';

import dynamic from 'next/dynamic';

import { InlineLoading } from '@/components/loading';

const MapBrowser = dynamic(() => import('./map-browser').then((module) => module.MapBrowser), {
  ssr: false,
  loading: () => <InlineLoading />,
});

export default function MapPage() {
  return <MapBrowser />;
}
