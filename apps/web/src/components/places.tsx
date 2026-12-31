'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useMemo, useState } from 'react';

import { useBrowseHistory } from '@/hooks/use-browse-history';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { MapPointsDto, MapQuery } from '@day-r/dto';

import { CopyButton } from './copy-button';
import { ErrorNotice } from './feedback';
import { InlineLoading } from './loading';
import { cityLabel, MapLink } from './map-link';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import { Input } from './ui/input';

import styles from './collection-card.module.css';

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

function CityCollections({ points }: { points: MapPoint[] }) {
  const t = useTranslations('places');
  const { visit, remember } = useBrowseHistory();
  const [term, setTerm] = useState(visit?.city ?? '');
  const [limit, setLimit] = useState(visit?.cityLimit ?? 8);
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
          remember({ city: event.target.value, cityLimit: 8 });
        }}
      />
      {!cities.length && <p className="text-sm text-muted-foreground">{t('noCities')}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        {cities.slice(0, limit).map(({ label, cover, count }) => (
          <MapLink key={label} className={cn(styles.link, 'min-w-0 rounded-xl')} city={label}>
            <div
              className={cn(
                styles.cover,
                'relative aspect-video overflow-hidden rounded-xl bg-muted',
              )}
            >
              <MapThumbnail id={cover.photoId} />
            </div>
            <p className="mt-1 text-sm font-medium wrap-anywhere">{label}</p>
            <p className="text-xs text-muted-foreground">{t('cluster', { count })}</p>
          </MapLink>
        ))}
      </div>
      {cities.length > limit && (
        <Button
          variant="ghost"
          className="self-start rounded-full"
          onClick={() => {
            setLimit(limit + 16);
            remember({ cityLimit: limit + 16 });
          }}
        >
          {t('moreCities')}
        </Button>
      )}
    </>
  );
}

export function PlacesPreview({
  query,
  showEmpty,
}: {
  query: ReturnType<typeof useMapPoints>;
  showEmpty: boolean;
}) {
  const t = useTranslations('places');
  const data = query.data;
  const empty = query.isSuccess && !query.data.points.length;
  if (empty && !showEmpty) return null;
  return (
    <section className="mb-6 flex flex-col gap-2 px-4" aria-labelledby="places-title">
      <header className="flex items-center justify-between">
        <h2 id="places-title" className="text-base font-medium">
          {t('title')}
        </h2>
        {!!data?.points.length && (
          <Button asChild className="rounded-full" size="sm" variant="ghost">
            <MapLink>
              {t('open')}
              <ChevronRight data-icon="inline-end" />
            </MapLink>
          </Button>
        )}
      </header>
      {query.isPending && <InlineLoading />}
      {empty && <p className="text-sm text-muted-foreground">{t('emptyHint')}</p>}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} busy={query.isFetching} />
      {!!data?.points.length && (
        <>
          <div className="h-48 overflow-hidden rounded-xl">
            <PhotoMap points={data.points} />
          </div>
          {data.placesEnabled && <CityCollections points={data.points} />}
        </>
      )}
    </section>
  );
}

export function PhotoLocation({
  lat,
  lng,
  photoId,
  canNavigate,
}: Pick<MapPoint, 'lat' | 'lng' | 'photoId'> & { canNavigate: boolean }) {
  const t = useTranslations('places');
  const [copyFailed, setCopyFailed] = useState(false);
  const coordinates = `${lat}, ${lng}`;
  const points = useMemo(() => [{ lat, lng, photoId, rating: null }], [lat, lng, photoId]);
  return (
    <div className="flex flex-col gap-2">
      {Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) && (
        <div className="-mx-4 h-40">
          <PhotoMap points={points} detail canNavigate={canNavigate} />
        </div>
      )}
      <div className="flex items-center justify-between gap-1 text-muted-foreground">
        <span dir="ltr" className="text-xs tabular-nums select-all">
          {Math.abs(lat).toFixed(4)}° {lat < 0 ? 'S' : 'N'}, {Math.abs(lng).toFixed(4)}°{' '}
          {lng < 0 ? 'W' : 'E'}
        </span>
        <CopyButton
          text={coordinates}
          label={t('copy')}
          copiedLabel={t('copied')}
          onFailureChange={setCopyFailed}
        />
      </div>
      {copyFailed && (
        <Alert>
          {t('failed')} <span className="tabular-nums select-all">{coordinates}</span>
        </Alert>
      )}
    </div>
  );
}
