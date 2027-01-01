'use client';

import { ChevronRight, ChevronUp, RotateCcw, Settings2, X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { ErrorNotice } from '@/components/feedback';
import { PhotoFilterPanel, usePhotoFilterControls } from '@/components/gallery/photo-filter-panel';
import { IconButton } from '@/components/icon-button';
import { InlineLoading } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { PhotoViewer } from '@/components/photo-viewer/photo-viewer';
import { readImageOrigin, type ImageOrigin } from '@/components/photo-viewer/photo-viewer-image';
import { cityLabel, MapNavigationContext } from '@/components/places/map-link';
import { MapThumbnail } from '@/components/places/map-thumbnail';
import { PhotoMap } from '@/components/places/places';
import { ActionToolbar } from '@/components/ui/action-toolbar';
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
import { useMapPoints, type MapPoint } from '@/hooks/use-map-points';
import { usePhotoFilters, type FilterDraft } from '@/hooks/use-photo-filters';
import { useExpandedLayout } from '@/hooks/use-responsive-layout';
import { queryString } from '@/lib/api/client';
import {
  navigateBackFromCollection,
  readPhotoSearch,
  SearchFilterContext,
  updateGalleryHistory,
} from '@/lib/photo-search';
import { useAppStore, type MapView } from '@/lib/store';
import { cn } from '@/lib/utils';
import { idSchema } from '@day-r/dto';

function replaceQuery(query: string) {
  updateGalleryHistory('collectionDepth', query ? `/explore/map?${query}` : '/explore/map', true);
}

type MapArea = { points: MapPoint[]; cluster: boolean };

function AreaButton({
  cluster,
  count,
  direction,
  className,
  ...props
}: React.ComponentProps<typeof Button> & {
  cluster: boolean;
  count: number;
  direction: 'left' | 'right' | 'up' | 'down';
}) {
  const t = useTranslations('places');
  const label = t(cluster ? 'groupLabel' : 'areaLabel');
  const total = t('areaCount', { count });
  const action = direction === 'left' ? 'showList' : direction === 'right' ? 'hideList' : 'panel';
  const Chevron = direction === 'left' || direction === 'right' ? ChevronRight : ChevronUp;
  return (
    <Button
      {...props}
      type="button"
      variant="ghost"
      className={cn(
        'rounded-full transition-colors duration-200 ease-out active:bg-accent motion-reduce:transition-none',
        className,
      )}
      aria-label={`${t(action)}: ${label} · ${total}`}
    >
      <span>
        {label}
        <span className="text-muted-foreground tabular-nums"> · {total}</span>
      </span>
      <Chevron
        data-icon="inline-end"
        aria-hidden
        className={cn(
          'text-muted-foreground transition-transform duration-200 motion-reduce:transition-none',
          (direction === 'left' || direction === 'down') && 'rotate-180',
        )}
      />
    </Button>
  );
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
  const desktop = useExpandedLayout();
  const filter = usePhotoFilters({ key: JSON.stringify(draft), draft });
  const albums = useScopedAlbums(undefined, 'none', !!panel?.open);
  const query = useMapPoints({ ...filter.filters, albumId });
  const [area, setArea] = useState<MapArea>();
  const [collapsed, setCollapsed] = useState(false);
  const resultsId = useId();
  const [viewRevision, setViewRevision] = useState(0);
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
  const { filterButton, filterId, filterTriggerRef } = usePhotoFilterControls({
    open: !!panel?.open,
    count,
    onToggle: () => (panel?.open ? panel.close() : panel?.show(false)),
  });
  return (
    <div data-slot="map-browser" className="flex">
      <div className="relative flex h-dvh min-w-0 flex-1 flex-col overflow-clip">
        <PageHeader
          overlay={!!points?.length}
          title={city ?? t('places.map')}
          backHref="/explore"
          onBackNavigate={navigateBackFromCollection}
          subtitle={
            query.data &&
            (city
              ? t('places.cluster', { count: points?.length ?? 0 })
              : t('places.coverage', { count: points?.length ?? 0, total: query.data.total }))
          }
        >
          <ActionToolbar>
            {desktop && !!points?.length && (
              <AreaButton
                cluster={!!area?.cluster}
                count={area?.points.length ?? points.length}
                direction={collapsed ? 'left' : 'right'}
                className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-2"
                aria-expanded={!collapsed}
                aria-controls={resultsId}
                onClick={() => setCollapsed(!collapsed)}
              />
            )}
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
            {filterButton}
          </ActionToolbar>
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
              key={`${focus ?? ''}:${viewRevision}`}
              focus={focus}
              points={points}
              resultsId={resultsId}
              desktop={desktop}
              collapsed={collapsed}
              area={area ?? { points, cluster: false }}
              onAreaChange={(next) => {
                setArea(next);
                if (desktop && next.cluster) setCollapsed(false);
              }}
              search={search}
              saved={!viewRevision && saved?.query === search ? saved : undefined}
              onNavigate={(next) => {
                if (next !== search) replaceQuery(next);
                // Refit even when the viewer targets the current city or focused photo.
                setArea(undefined);
                setViewRevision((revision) => revision + 1);
              }}
            />
          ) : (
            <p className="m-auto text-sm text-muted-foreground">
              {t(count ? 'places.noMatches' : 'places.empty')}
            </p>
          ))}
      </div>
      <PhotoFilterPanel
        id={filterId}
        desktop={desktop}
        open={!!panel?.open}
        trigger={filterTriggerRef}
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
          <FieldLabel htmlFor={`${filterId}-album`}>{t('places.album')}</FieldLabel>
          <Select
            value={albumId ?? 'all'}
            onValueChange={(value) => {
              if (value === 'all') params.delete('albumId');
              else params.set('albumId', value);
              replaceQuery(params.toString());
            }}
          >
            <SelectTrigger id={`${filterId}-album`} className="w-full">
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
  resultsId,
  desktop,
  collapsed,
  area,
  onAreaChange,
  onNavigate,
  focus,
  search,
  saved,
}: {
  points: MapPoint[];
  resultsId: string;
  desktop: boolean;
  collapsed: boolean;
  area: MapArea;
  onAreaChange: (area: MapArea) => void;
  onNavigate: (search: string) => void;
  focus?: string;
  search: string;
  saved?: MapView;
}) {
  const t = useTranslations('places');
  const previousDesktopRef = useRef(desktop);
  const resultsRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (previousDesktopRef.current === desktop) return;
    previousDesktopRef.current = desktop;
    if (desktop && collapsed) {
      // The breakpoint also applies the sidebar's CSS exit transition to the visible bottom panel.
      resultsRef.current?.getAnimations().forEach((animation) => animation.cancel());
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animation = resultsRef.current?.animate(
      [
        { opacity: 0, transform: desktop ? 'translateX(20px)' : 'translateY(20px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 250, easing: 'ease-out' },
    );
    return () => animation?.cancel();
  }, [desktop, collapsed]);
  const [panel, setPanel] = useState(saved?.panel ?? 1);
  useEffect(() => {
    const { mapView, setPreferences } = useAppStore.getState();
    if (mapView?.query === search && mapView.panel !== panel)
      setPreferences({ mapView: { ...mapView, panel } });
  }, [panel, search]);
  const [limit, setLimit] = useState(60);
  const [viewer, setViewer] = useState<string | null>(null);
  const [origin, setOrigin] = useState<ImageOrigin | null>(null);
  const [hidden, setHidden] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<number | null>(null);
  const ids = useMemo(() => area.points.map(({ photoId }) => photoId), [area.points]);
  const listOpen = desktop ? !collapsed : panel !== 0;
  function showPhoto(id: string) {
    if (listOpen) {
      const index = ids.indexOf(id);
      if (index >= limit) setLimit((Math.floor(index / 60) + 1) * 60);
    }
    setViewer(id);
  }
  const getSource = useCallback(
    (id: string, scroll = false) => {
      const list = listRef.current;
      if (!list || !listOpen) return null;
      const tile = list.querySelector<HTMLElement>(`[data-photo="${CSS.escape(id)}"]`);
      if (!tile?.offsetWidth) return null;
      return readImageOrigin(tile, id, scroll);
    },
    [listOpen],
  );
  return (
    <>
      <div
        className={cn(
          // Fill the vacated axis immediately; animate the edge behind the incoming list.
          'absolute inset-x-0 top-0 motion-safe:duration-300 motion-safe:ease-out motion-safe:max-lg:transition-[bottom,opacity,visibility] lg:bottom-0 motion-safe:lg:transition-[right,opacity,visibility]',
          !collapsed && 'lg:right-80',
          panel === 0
            ? 'max-lg:bottom-[calc(2.75rem+var(--shell-clearance))]'
            : 'max-lg:bottom-2/5',
          panel === 2 && 'max-lg:invisible max-lg:opacity-0',
        )}
      >
        <PhotoMap
          points={points}
          fullWidth={desktop && collapsed}
          focus={focus}
          initialView={saved}
          onMove={(center, zoom) => {
            useAppStore
              .getState()
              .setPreferences({ mapView: { center, zoom, panel, query: search } });
          }}
          onOpen={(id) => {
            setOrigin(null);
            showPhoto(id);
          }}
          onArea={(visible, cluster) => {
            onAreaChange({ points: visible, cluster });
            setLimit(60);
            if (cluster && !desktop) setPanel(1);
            listRef.current?.scrollTo(0, 0);
          }}
        />
      </div>
      <aside
        id={resultsId}
        ref={resultsRef}
        inert={desktop && collapsed}
        className={cn(
          'relative mt-auto flex min-h-0 flex-1 flex-col overflow-clip bg-background motion-safe:duration-300 motion-safe:ease-out motion-safe:max-lg:transition-[max-height,margin-bottom] lg:absolute lg:inset-y-0 lg:right-0 lg:w-80 motion-safe:lg:transition-[translate,opacity,visibility]',
          collapsed && 'lg:invisible lg:translate-x-full lg:opacity-0',
          panel === 0 && 'max-lg:mb-(--shell-clearance) max-lg:max-h-11',
          panel === 1 && 'max-lg:max-h-[40dvh]',
          panel === 2 && 'max-lg:max-h-dvh',
        )}
      >
        <h2 className="relative flex h-11 shrink-0 items-center justify-center lg:hidden">
          <AreaButton
            cluster={area.cluster}
            count={ids.length}
            direction={panel === 2 ? 'down' : 'up'}
            className="touch-none after:absolute after:inset-0"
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
          />
        </h2>
        <div
          ref={listRef}
          data-photo-scroll=""
          className={cn(
            // Match the gallery's 62px header and 1px previous-page sentinel.
            'min-h-0 flex-1 scroll-pb-(--shell-clearance) overflow-y-auto overscroll-contain lg:scroll-pt-(--grid-top) lg:px-1 lg:pt-(--grid-top) lg:[--grid-top:calc(3.875rem+1px+env(safe-area-inset-top))]',
            limit < ids.length && 'pb-[calc(var(--shell-clearance)+.5rem+1px)]',
            'motion-safe:max-lg:transition-[visibility] motion-safe:max-lg:duration-300',
            panel === 0 && 'max-lg:invisible',
          )}
        >
          <div className="grid grid-cols-3 gap-0.5 sm:grid-cols-5 lg:grid-cols-3">
            {ids.slice(0, limit).map((id) => (
              <div
                key={id}
                data-photo={id}
                className={cn(
                  'relative aspect-square overflow-hidden bg-muted has-focus-visible:z-10 lg:has-focus-visible:ring-2 lg:has-focus-visible:ring-ring',
                  hidden === id && 'invisible',
                )}
              >
                <button
                  type="button"
                  data-photo-action=""
                  className="absolute inset-0 cursor-pointer outline-none max-lg:focus-visible:outline-2 max-lg:focus-visible:-outline-offset-2 max-lg:focus-visible:outline-ring"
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
      <MapNavigationContext value={{ search, navigate: onNavigate }}>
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
              onNavigate={showPhoto}
              onClose={() => setViewer(null)}
            />
          )}
        </AnimatePresence>
      </MapNavigationContext>
    </>
  );
}
