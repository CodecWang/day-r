'use client';

import Link from 'next/link';
import { createContext, useContext } from 'react';

import { SearchFilterContext } from '@/lib/photo-search';
import type { PlaceDto } from '@day-r/dto';

export function cityLabel({ country, province, city }: PlaceDto) {
  return [...new Set([country, province, city].filter(Boolean))].join(' · ');
}

export const MapNavigationContext = createContext<{
  search: string;
  navigate: (search: string) => void;
} | null>(null);

export function MapLink({
  city,
  focus,
  ...props
}: Omit<React.ComponentProps<typeof Link>, 'href' | 'onNavigate'> & {
  city?: string;
  focus?: string;
}) {
  const navigation = useContext(SearchFilterContext);
  const map = useContext(MapNavigationContext);
  const params = new URLSearchParams(map?.search);
  if (city) {
    params.set('city', city);
    params.delete('focus');
  }
  if (focus) params.set('focus', focus);
  const search = params.toString();
  const href = search ? `/explore/map?${search}` : '/explore/map';
  return (
    <Link
      {...props}
      href={href}
      data-return-key={href}
      prefetch={false}
      onNavigate={(event) => {
        if (!map) return navigation?.markCollectionEntry('/explore/map', href);
        event.preventDefault();
        map.navigate(search);
      }}
    />
  );
}
