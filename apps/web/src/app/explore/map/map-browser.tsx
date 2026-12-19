'use client';

import { ChevronDown, ChevronUp, ListFilter, RotateCcw, Settings2, X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { InlineLoading } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { PhotoFilterPanel } from '@/components/photo-filter-panel';
import { PhotoViewer } from '@/components/photo-viewer/photo-viewer';
import { readImageOrigin, type ImageOrigin } from '@/components/photo-viewer/photo-viewer-image';
import {
  cityLabel,
  MapThumbnail,
  PhotoMap,
  useMapPoints,
  type MapPoint,
} from '@/components/places';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useScopedAlbums } from '@/hooks/use-library';
import { usePhotoFilters, type FilterDraft } from '@/hooks/use-photo-filters';
import { useExpandedLayout } from '@/hooks/use-responsive-layout';
import { queryString } from '@/lib/api';
import { readPhotoSearch, SearchFilterContext } from '@/lib/photo-search';
import { useAppStore, type MapView } from '@/lib/store';
import { cn } from '@/lib/utils';
import { idSchema } from '@day-r/dto';

function replaceQuery(query: string) {
  window.history.replaceState(null, '', query ? `/explore/map?${query}` : '/explore/map');
}

export function MapBrowser() {
  const t = useTranslations('places');
  const params = useSearchParams();
  const [saved] = useState(() => useAppStore.getState().mapView);
  const [restore, setRestore] = useState(!params.size && !!saved?.query);
  if (restore && params.size) setRestore(false);
  const search = params.size || !restore ? params.toString() : (saved?.query ?? '');
  const filters = new URLSearchParams(search);
  const city = filters.get('city') || undefined;
  const albumId = filters.get('albumId') ?? undefined;
  const focus = filters.get('focus') ?? undefined;
  for (const key of ['city', 'albumId', 'focus']) filters.delete(key);
  const parsed = readPhotoSearch(filters);
  if (!parsed || (albumId !== undefined && !idSchema.safeParse(albumId).success)) {
    return (
      <div className="p-4">
        <p role="alert">{t('invalidFilters')}</p>
        <Button
          variant="ghost"
          className="rounded-full"
          onClick={() => {
            setRestore(false);
            replaceQuery('');
          }}
        >
          {t('all')}
        </Button>
      </div>
    );
  }
  return (
    <FilteredMap city={city} albumId={albumId} focus={focus} draft={parsed.draft} saved={saved} />
  );
}

function FilteredMap({
  city,
  albumId,
  focus,
  draft,
  saved,
}: {
  city?: string;
  albumId?: string;
  focus?: string;
  draft: FilterDraft;
  saved: MapView | null;
}) {
  const t = useTranslations();
  const panel = useContext(SearchFilterContext);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const desktop = useExpandedLayout();
  const filter = usePhotoFilters({ key: JSON.stringify(draft), draft });
  const albums = useScopedAlbums(undefined, 'none', !!panel?.open);
  const query = useMapPoints({ ...filter.filters, albumId });
  const points = useMemo(
    () =>
      city
        ? query.data?.points.filter((point) => point.place && cityLabel(point.place) === city)
        : query.data?.points,
    [city, query.data],
  );
  const count = filter.count + Number(!!albumId) + Number(!!city);
  const params = queryString({ ...filter.draft, albumId, city, focus });
  for (const key of Object.keys(filter.draft)) if (params.get(key) === '') params.delete(key);
  if (!filter.draft.rating?.length) params.delete('ratingComparison');
  const invalid = !!filter.errors.length;
  const search = invalid
    ? queryString({ ...draft, albumId, city, focus }).toString()
    : params.toString();
  useEffect(() => {
    if (!invalid && window.location.search.slice(1) !== search) replaceQuery(search);
  }, [invalid, search]);
  function reset() {
    if (window.location.search) replaceQuery('');
    else filter.reset();
  }
  return (
    <div className="flex">
      <div className="flex h-[calc(100dvh-var(--shell-clearance))] min-w-0 flex-1 flex-col">
        <PageHeader
          title={city ?? t('places.map')}
          backHref="/explore"
          subtitle={
            query.data &&
            (city
              ? t('places.cluster', { count: points?.length ?? 0 })
              : t('places.coverage', { count: points?.length ?? 0, total: query.data.total }))
          }
        >
          <div className="flex items-center gap-1">
            <IconButton asChild label={t('mapSettings.source')}>
              <Link href="/settings/map" prefetch={false}>
                <Settings2 />
              </Link>
            </IconButton>
            {count > 0 && (
              <IconButton label={t('photoFilters.resetAll')} onClick={reset}>
                <RotateCcw />
              </IconButton>
            )}
            <IconButton
              ref={triggerRef}
              aria-expanded={!!panel?.open}
              aria-controls={panel?.open ? id : undefined}
              label={count ? t('photoFilters.active', { count }) : t('filter')}
              onClick={() => (panel?.open ? panel.close() : panel?.show(false))}
            >
              <ListFilter />
            </IconButton>
          </div>
        </PageHeader>
        {query.isPending && <InlineLoading />}
        <ErrorNotice
          error={query.error}
          retry={() => void query.refetch()}
          busy={query.isFetching}
        />
        {points &&
          (points.length ? (
            <MapContent
              key={focus}
              focus={focus}
              points={points}
              search={search}
              saved={saved?.query === search ? saved : undefined}
            />
          ) : (
            <p className="m-auto text-sm text-muted-foreground">
              {t(count ? 'places.noMatches' : 'places.empty')}
            </p>
          ))}
      </div>
      <PhotoFilterPanel
        id={id}
        desktop={desktop}
        open={!!panel?.open}
        trigger={triggerRef}
        onClose={() => panel?.close()}
        albumId={albumId}
        total={points?.length}
        failed={query.isError}
        state={{ ...filter, count, reset }}
      >
        {city && (
          <Button
            variant="ghost"
            className="mb-2 rounded-full"
            onClick={() => {
              params.delete('city');
              replaceQuery(params.toString());
            }}
          >
            <X data-icon="inline-start" />
            {t('places.clearCity')}
          </Button>
        )}
        <Field className="mb-4">
          <FieldLabel htmlFor={`${id}-album`}>{t('places.album')}</FieldLabel>
          <Select
            value={albumId ?? 'all'}
            onValueChange={(value) => {
              if (value === 'all') params.delete('albumId');
              else params.set('albumId', value);
              replaceQuery(params.toString());
            }}
          >
            <SelectTrigger id={`${id}-album`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">{t('places.allAlbums')}</SelectItem>
                {albums.data
                  ?.flatMap((group) => group.albums)
                  .map((album) => (
                    <SelectItem key={album.albumId} value={album.albumId}>
                      {album.title}
                    </SelectItem>
                  ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <ErrorNotice error={albums.error} retry={() => void albums.refetch()} />
        </Field>
      </PhotoFilterPanel>
    </div>
  );
}

function MapContent({
  points,
  focus,
  search,
  saved,
}: {
  points: MapPoint[];
  focus?: string;
  search: string;
  saved?: MapView;
}) {
  const t = useTranslations('places');
  const [panel, setPanel] = useState(saved?.panel ?? 1);
  useEffect(() => {
    const { mapView, setPreferences } = useAppStore.getState();
    if (mapView?.query === search && mapView.panel !== panel)
      setPreferences({ mapView: { ...mapView, panel } });
  }, [panel, search]);
  const [area, setArea] = useState({ points, cluster: false });
  const [limit, setLimit] = useState(60);
  const [viewer, setViewer] = useState<string | null>(null);
  const [origin, setOrigin] = useState<ImageOrigin | null>(null);
  const [hidden, setHidden] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<number | null>(null);
  const preference = useAppStore((state) => state.mapSource);
  const savedOnline = typeof preference === 'object' ? preference : null;
  const ids = useMemo(() => area.points.map(({ photoId }) => photoId), [area.points]);
  function getSource(id: string, scroll = false) {
    const tile = listRef.current?.querySelector<HTMLElement>(`[data-photo="${CSS.escape(id)}"]`);
    return tile?.offsetWidth ? readImageOrigin(tile, id, scroll) : null;
  }
  return (
    <>
      {savedOnline && (
        <div className="flex flex-wrap items-center justify-between gap-1 px-4 pb-1 text-xs">
          <span className="wrap-anywhere">{new URL(savedOnline.url).host}</span>
          <Button
            className="rounded-full"
            size="sm"
            variant="outline"
            onClick={() => useAppStore.getState().setPreferences({ mapSource: 'offline' })}
          >
            {t('returnOffline')}
          </Button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
        <div
          className={cn(
            'min-h-0 flex-1',
            panel === 2 && 'max-lg:invisible max-lg:h-3/5 max-lg:flex-none',
          )}
        >
          <PhotoMap
            points={points}
            focus={focus}
            initialView={saved}
            onMove={(center, zoom) => {
              useAppStore
                .getState()
                .setPreferences({ mapView: { center, zoom, panel, query: search } });
            }}
            onOpen={(id) => {
              setOrigin(null);
              setViewer(id);
            }}
            onArea={(visible, cluster) => {
              setArea({ points: visible, cluster });
              setLimit(60);
              if (cluster) setPanel(1);
              listRef.current?.scrollTo(0, 0);
            }}
          />
        </div>
        <aside
          className={cn(
            'flex shrink-0 flex-col bg-background lg:h-full lg:w-80',
            panel === 0 ? 'h-11' : 'h-2/5',
            panel === 2 && 'max-lg:absolute max-lg:inset-0 max-lg:h-full',
          )}
        >
          <h2 className="hidden px-3 py-2 text-sm font-medium lg:block">
            {t(area.cluster ? 'group' : 'area', { count: ids.length })}
          </h2>
          <button
            type="button"
            className="flex h-11 shrink-0 touch-none items-center justify-center gap-2 text-sm font-medium lg:hidden"
            aria-label={`${t('panel')}: ${t(area.cluster ? 'group' : 'area', { count: ids.length })}`}
            onPointerDown={(event) => {
              dragRef.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
            onPointerUp={(event) => {
              if (dragRef.current === null) return;
              const distance = dragRef.current - event.clientY;
              dragRef.current = null;
              setPanel(
                Math.abs(distance) < 24
                  ? (panel + 1) % 3
                  : Math.max(0, Math.min(2, panel + Math.sign(distance))),
              );
            }}
            onClick={(event) => {
              if (event.detail === 0) setPanel((panel + 1) % 3);
            }}
          >
            {t(area.cluster ? 'group' : 'area', { count: ids.length })}
            {panel === 2 ? <ChevronDown /> : <ChevronUp />}
          </button>
          <div
            ref={listRef}
            className={cn('min-h-0 overflow-y-auto px-2 pb-2', panel === 0 && 'max-lg:hidden')}
          >
            <div className="grid grid-cols-3 gap-1 sm:grid-cols-5 lg:grid-cols-3">
              {ids.slice(0, limit).map((id) => (
                <div
                  key={id}
                  data-photo={id}
                  className={cn(
                    'relative aspect-square overflow-hidden rounded-md bg-muted focus-within:ring-2',
                    hidden === id && 'invisible',
                  )}
                >
                  <button
                    type="button"
                    className="absolute inset-0 cursor-pointer"
                    onClick={() => {
                      setOrigin(getSource(id));
                      setViewer(id);
                    }}
                  >
                    <MapThumbnail id={id} />
                  </button>
                </div>
              ))}
            </div>
            {limit < ids.length && (
              <Button
                variant="ghost"
                className="w-full rounded-full"
                onClick={() => setLimit(limit + 60)}
              >
                {t('more')}
              </Button>
            )}
          </div>
        </aside>
      </div>
      <AnimatePresence>
        {viewer && (
          <PhotoViewer
            key="map-viewer"
            id={viewer}
            ids={ids}
            photos={[]}
            total={ids.length}
            origin={origin?.thumbnail?.id === viewer ? origin : null}
            getSource={getSource}
            onDisplayChange={setHidden}
            onNavigate={setViewer}
            onClose={() => setViewer(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
