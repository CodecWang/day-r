'use client';

import { useQuery } from '@tanstack/react-query';
import { Check, ChevronRight, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { api, request } from '@/lib/api';
import { localMapSourceSchema } from '@day-r/dto';
import type { MapPointsDto, MapQuery, PlaceDto } from '@day-r/dto';

import { ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { InlineLoading } from './loading';
import { Button } from './ui/button';
import { Input } from './ui/input';

export type MapPoint = MapPointsDto['points'][number];

export function MapThumbnail({ id }: { id: string }) {
  const t = useTranslations();
  return (
    <Image
      unoptimized
      fill
      sizes="120px"
      className="object-cover"
      alt={t('photoLabel', { id })}
      src={`/api/v1/photos/${encodeURIComponent(id)}/thumbnails?type=sm`}
    />
  );
}

export const PhotoMap = dynamic(() => import('./photo-map'), {
  ssr: false,
  loading: () => <InlineLoading />,
});

export function useMapPoints(query: MapQuery = {}) {
  return useQuery({
    queryKey: ['photos', 'map', query],
    queryFn: ({ signal }) => api.mapPoints(query, signal),
  });
}

export function useLocalMap(enabled = true) {
  return useQuery({
    queryKey: ['map-source'],
    queryFn: ({ signal }) => request('/map/source', localMapSourceSchema, { signal }),
    enabled,
  });
}

export function cityLabel({ country, province, city }: PlaceDto) {
  return [...new Set([country, province, city].filter(Boolean))].join(' · ');
}

function CityCollections({ points }: { points: MapPoint[] }) {
  const t = useTranslations('places');
  const [term, setTerm] = useState('');
  const [limit, setLimit] = useState(8);
  const cities = useMemo(() => {
    const groups = new Map<string, { label: string; cover: MapPoint; count: number }>();
    const search = term.trim().normalize('NFC').toLowerCase();
    for (const point of points) {
      if (!point.place) continue;
      const label = cityLabel(point.place);
      if (!label.normalize('NFC').toLowerCase().includes(search)) continue;
      const group = groups.get(label);
      if (group) {
        group.count++;
        if ((point.rating ?? 0) > (group.cover.rating ?? 0)) group.cover = point;
      } else groups.set(label, { label, cover: point, count: 1 });
    }
    return [...groups.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [points, term]);
  return (
    <>
      <Input
        type="search"
        aria-label={t('findCity')}
        placeholder={t('findCity')}
        className="max-w-sm"
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
          setLimit(8);
        }}
      />
      {!cities.length && <p className="text-sm text-muted-foreground">{t('noCities')}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        {cities.slice(0, limit).map(({ label, cover, count }) => (
          <Link
            key={label}
            className="min-w-0"
            href={`/explore/map?city=${encodeURIComponent(label)}`}
          >
            <div className="relative aspect-video overflow-hidden rounded-lg bg-muted">
              <MapThumbnail id={cover.photoId} />
            </div>
            <p className="mt-1 text-sm font-medium wrap-anywhere">{label}</p>
            <p className="text-xs text-muted-foreground">{t('cluster', { count })}</p>
          </Link>
        ))}
      </div>
      {cities.length > limit && (
        <Button
          variant="ghost"
          className="self-start rounded-full"
          onClick={() => setLimit(limit + 16)}
        >
          {t('moreCities')}
        </Button>
      )}
    </>
  );
}

export function PlacesPreview() {
  const t = useTranslations('places');
  const query = useMapPoints();
  const data = query.data;
  return (
    <section className="mb-6 flex flex-col gap-2 px-4" aria-labelledby="places-title">
      <header className="flex items-center justify-between">
        <h2 id="places-title" className="text-base font-medium">
          {t('title')}
        </h2>
        {!!data?.points.length && (
          <Button asChild className="rounded-full" size="sm" variant="ghost">
            <Link href="/explore/map">
              {t('open')}
              <ChevronRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </header>
      {query.isPending && <InlineLoading />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} busy={query.isFetching} />
      {data && (
        <>
          {!!data.points.length && (
            <div className="h-48 overflow-hidden rounded-xl">
              <PhotoMap points={data.points} />
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            {!data.points.length && `${t('empty')} · `}
            {t('coverage', { count: data.points.length, total: data.total })}
          </p>
          {data.placesEnabled && <CityCollections points={data.points} />}
        </>
      )}
    </section>
  );
}

export function PhotoLocation({ lat, lng, photoId, place }: Omit<MapPoint, 'rating'>) {
  const t = useTranslations('places');
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const coordinates = `${lat}, ${lng}`;
  const points = useMemo(() => [{ lat, lng, photoId, rating: null }], [lat, lng, photoId]);
  return (
    <div className="flex flex-col gap-1">
      {place && (
        <Link
          className="wrap-anywhere hover:underline"
          href={`/explore/map?city=${encodeURIComponent(cityLabel(place))}`}
        >
          {[cityLabel(place), place.district].filter(Boolean).join(' · ')}
        </Link>
      )}
      {Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) && (
        <div className="h-36 overflow-hidden rounded-lg">
          <PhotoMap points={points} detail />
        </div>
      )}
      <div className="flex items-center justify-between gap-1">
        <span className="wrap-anywhere select-text">{coordinates}</span>
        <IconButton
          label={t(status === 'copied' ? 'copied' : 'copy')}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(coordinates);
              setStatus('copied');
            } catch {
              setStatus('failed');
            }
          }}
        >
          {status === 'copied' ? <Check /> : <Copy />}
        </IconButton>
      </div>
      {status === 'failed' && <p role="alert">{t('failed')}</p>}
    </div>
  );
}
