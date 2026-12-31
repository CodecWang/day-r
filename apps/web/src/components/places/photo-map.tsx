import { Compass, Minus, Plus } from 'lucide-react';
import { LngLatBounds, Map as GLMap, Marker, type GeoJSONSource } from 'maplibre-gl';
import { useFormatter, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { feature } from 'topojson-client';
import atlas from 'world-atlas/countries-110m.json';

import { useLocalMap } from '@/hooks/use-library';
import type { MapPoint } from '@/hooks/use-map-points';
import { terrain } from '@/lib/map-source';
import { useAppStore, type MapView } from '@/lib/store';
import { cn } from '@/lib/utils';

import { IconButton } from '../icon-button';
import { ActionToolbar } from '../ui/action-toolbar';
import { MapLink } from './map-link';
import { MapThumbnail } from './map-thumbnail';

import 'maplibre-gl/dist/maplibre-gl.css';

const countries = feature(atlas as typeof atlas & Parameters<typeof feature>[0], 'countries');
const maxZoom = 18;
type Pin = {
  marker: Marker;
  point: MapPoint;
  count: number;
  cluster?: number;
};

type Props = {
  points: MapPoint[];
  detail?: boolean;
  canNavigate?: boolean;
  fullWidth?: boolean;
  focus?: string;
  initialView?: MapView;
  onMove?: (center: [number, number], zoom: number) => void;
  onArea?: (points: MapPoint[], cluster: boolean) => void;
  onOpen?: (id: string) => void;
};

function position({ lng, lat }: MapPoint): [number, number] {
  return [lng, Math.max(-85.051128, Math.min(85.051128, lat))];
}

function fit(map: GLMap, points: MapPoint[], zoom = 5) {
  const bounds = new LngLatBounds();
  for (const point of points) bounds.extend(position(point));
  const padding = Math.min(40, map.getContainer().clientHeight / 4);
  map.fitBounds(bounds, { padding, maxZoom: zoom, duration: 0 });
}

function inView(bounds: LngLatBounds, [lng, lat]: number[]) {
  const world = Math.round((bounds.getCenter().lng - lng) / 360);
  return bounds.contains([lng + world * 360, lat]);
}

export default function PhotoMap({
  points,
  focus,
  detail,
  canNavigate = true,
  fullWidth,
  onArea,
  onOpen,
  initialView,
  onMove,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GLMap | null>(null);
  const clusterSelectedRef = useRef(false);
  const [pins, setPins] = useState<Pin[]>([]);
  const [failed, setFailed] = useState(false);
  const { resolvedTheme } = useTheme();
  const dark = detail || resolvedTheme === 'dark';
  const interactive = !!onArea;
  const t = useTranslations();
  const format = useFormatter();
  const preference = useAppStore((state) => state.mapSource);
  const online = typeof preference === 'object' ? preference : null;
  const tiles = online?.url;
  const useOffline = preference === 'offline';
  const source = useLocalMap(useOffline);
  const local = useOffline ? source.data : null;
  const attribution = online?.attribution ?? local?.attribution;
  const fitZoom =
    typeof preference === 'object'
      ? 12
      : preference === 'offline' && source.data
        ? Math.min(maxZoom, Math.max(12, source.data.minzoom))
        : 5;
  const reportArea = useEffectEvent((visible: MapPoint[], map: GLMap) => {
    onArea?.(visible, false);
    onMove?.(map.getCenter().wrap().toArray(), map.getZoom());
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const selected = points.find((point) => point.photoId === focus);
    let map: GLMap;
    try {
      map = new GLMap({
        container,
        interactive,
        trackResize: false,
        attributionControl: false,
        minZoom: -2,
        maxZoom,
        maxPitch: 0,
        dragRotate: false,
        touchPitch: false,
        style: {
          version: 8,
          sources: {
            world: { type: 'geojson', data: countries },
            photos: {
              type: 'geojson',
              cluster: true,
              clusterRadius: 60,
              maxzoom: maxZoom + 1,
              clusterMaxZoom: maxZoom,
              clusterProperties: { cover: ['max', ['get', 'cover']] },
              data: {
                type: 'FeatureCollection',
                features: points.map((point, index) => ({
                  type: 'Feature',
                  geometry: { type: 'Point', coordinates: position(point) },
                  // Within a rating, lower indexes are more recent.
                  properties: {
                    cover: (point.rating ?? 0) * points.length + points.length - index - 1,
                  },
                })),
              },
            },
          },
          layers: [
            {
              id: 'water',
              type: 'background',
              paint: { 'background-color': dark ? '#17232d' : '#d0e2eb' },
            },
            {
              id: 'land',
              type: 'fill',
              source: 'world',
              paint: {
                'fill-color': dark ? '#343c3e' : '#f1f1e9',
                'fill-outline-color': dark ? '#606969' : '#bfc6bf',
              },
            },
            { id: 'points', source: 'photos', type: 'circle', paint: { 'circle-opacity': 0 } },
          ],
        },
      });
    } catch (error) {
      console.error('Map initialization failed', error);
      const frame = requestAnimationFrame(() => setFailed(true));
      return () => cancelAnimationFrame(frame);
    }
    mapRef.current = map;
    map.once('load', () => setFailed(false));
    map.touchZoomRotate.disableRotation();
    map.on('error', ({ error }) => {
      console.error('Map rendering failed', error);
      setFailed(true);
    });
    const markers = new Map<string, Pin>();
    const update = () => {
      const bounds = map.getBounds();
      const next = new Map<string, Pin>();
      for (const { geometry, properties } of map.querySourceFeatures('photos')) {
        if (geometry.type !== 'Point') continue;
        const [lng, lat] = geometry.coordinates;
        if (!inView(bounds, [lng, lat])) continue;
        const point = points[points.length - 1 - (properties.cover % points.length)];
        const key = point.photoId;
        if (next.has(key)) continue;
        const marker =
          markers.get(key)?.marker ??
          new Marker({
            element: document.createElement('div'),
          })
            .setLngLat([lng, lat])
            .addTo(map);
        marker.setLngLat([lng, lat]);
        next.set(key, {
          marker,
          point,
          count: properties.point_count ?? 1,
          cluster: properties.cluster_id,
        });
      }
      for (const [key, pin] of markers) if (!next.has(key)) pin.marker.remove();
      markers.clear();
      for (const [key, pin] of next) markers.set(key, pin);
      setPins([...next.values()]);
    };
    map.on('idle', update);
    let resizeTimer: number | undefined;
    const area = () => {
      window.clearTimeout(resizeTimer);
      const bounds = map.getBounds();
      clusterSelectedRef.current = false;
      if (interactive)
        reportArea(
          points.filter((point) => inView(bounds, position(point))),
          map,
        );
    };
    map.on('moveend', area);
    if (initialView) map.jumpTo({ center: initialView.center, zoom: initialView.zoom });
    else if (selected) map.jumpTo({ center: position(selected), zoom: fitZoom });
    else fit(map, points, fitZoom);
    area();
    const observer = new ResizeObserver(() => {
      if (!container.clientHeight || !container.clientWidth) return;
      // Resize the canvas every frame, but only refilter once the panel settles.
      map.off('moveend', area);
      map.resize();
      map.on('moveend', area);
      if (!interactive) fit(map, points, fitZoom);
      else {
        // Resizing clears WebGL's drawing buffer before the next scheduled paint.
        map.redraw();
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
          if (!clusterSelectedRef.current && !map.isMoving()) area();
        }, 80);
      }
    });
    observer.observe(container);
    return () => {
      window.clearTimeout(resizeTimer);
      observer.disconnect();
      mapRef.current = null;
      map.remove();
    };
  }, [points, focus, interactive, dark, initialView, fitZoom]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || (!tiles && !local)) return;
    const layers: string[] = [];
    const load = () => {
      const url = local
        ? `${window.location.origin}/api/v1/map/tiles/${local.sha256}/{z}/{x}/{y}`
        : tiles;
      if (!url) return;
      const options = local
        ? { minzoom: local.minzoom, maxzoom: local.maxzoom, bounds: local.bounds }
        : tiles === terrain.url
          ? { maxzoom: 17 }
          : {};
      if (!local?.vectorLayers) {
        map.addSource('tiles', { type: 'raster', tiles: [url], tileSize: 256, ...options });
        map.addLayer({ id: 'tiles', type: 'raster', source: 'tiles' }, 'points');
        layers.push('tiles');
        return;
      }
      map.addSource('tiles', { type: 'vector', tiles: [url], ...options });
      for (const layer of [
        'landuse',
        'park',
        'water',
        'building',
        'buildings',
        'waterway',
        'boundary',
        'boundaries',
        'roads',
        'transportation',
      ]) {
        if (!local.vectorLayers.includes(layer)) continue;
        const id = `local-${layer}`;
        const base = { id, source: 'tiles', 'source-layer': layer };
        if (['water', 'landuse', 'park', 'building', 'buildings'].includes(layer)) {
          const color =
            layer === 'water'
              ? dark
                ? '#17232d'
                : '#d0e2eb'
              : layer.startsWith('building')
                ? dark
                  ? '#525858'
                  : '#d1cdc6'
                : dark
                  ? '#33473e'
                  : '#dce8d4';
          map.addLayer({ ...base, type: 'fill', paint: { 'fill-color': color } }, 'points');
        } else {
          const road = layer === 'roads' || layer === 'transportation';
          map.addLayer(
            {
              ...base,
              type: 'line',
              paint: {
                'line-color': road ? (dark ? '#84817c' : '#c4ac91') : dark ? '#567781' : '#92b9cc',
                'line-width': road ? ['interpolate', ['linear'], ['zoom'], 6, 0.5, 16, 3] : 1,
              },
            },
            'points',
          );
        }
        layers.push(id);
      }
    };
    if (map.getLayer('points')) load();
    else map.once('style.load', load);
    return () => {
      map.off('style.load', load);
      if (mapRef.current !== map) return;
      for (const id of layers) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource('tiles')) map.removeSource('tiles');
      setFailed(false);
    };
  }, [tiles, local, points, focus, interactive, dark, initialView, fitZoom]);

  async function activate({ marker, cluster, count, point }: Pin) {
    const map = mapRef.current;
    if (!map) return;
    if (cluster === undefined) return onOpen?.(point.photoId);
    const source = map.getSource<GeoJSONSource>('photos');
    if (!source) return;
    try {
      const zoom = await source.getClusterExpansionZoom(cluster);
      if (mapRef.current !== map) return;
      if (zoom <= maxZoom) {
        map.easeTo({ center: marker.getLngLat(), zoom });
      } else {
        const leaves = await source.getClusterLeaves(cluster, count, 0);
        if (mapRef.current !== map) return;
        const covers = new Set(leaves.map((leaf) => leaf.properties?.cover % points.length));
        clusterSelectedRef.current = true;
        onArea?.(
          points.filter((_, index) => covers.has(points.length - index - 1)),
          true,
        );
      }
    } catch (error) {
      if (mapRef.current !== map) return;
      console.error('Map cluster lookup failed', error);
      setFailed(true);
    }
  }
  return (
    <div className="relative size-full overflow-hidden bg-muted">
      <div ref={containerRef} className={cn('size-full', !interactive && 'pointer-events-none')} />
      {!interactive && canNavigate && (
        <MapLink
          className="absolute inset-0"
          aria-label={t(detail ? 'places.open' : 'places.map')}
          focus={detail ? points[0].photoId : undefined}
        >
          {detail && (
            <span className="absolute top-1 left-1 rounded-full bg-background/90 px-2 py-1 text-xs">
              {t('places.open')}
            </span>
          )}
        </MapLink>
      )}
      {pins.map((pin) => {
        const id = pin.point.photoId;
        const content = (
          <span
            className={cn(
              'relative block size-11 rounded-lg border-2 border-background bg-muted shadow-md',
              focus === id && 'ring-2 ring-primary',
            )}
          >
            <span className="absolute inset-0 overflow-hidden rounded-md">
              <MapThumbnail id={id} />
            </span>
            {pin.count > 1 && (
              <span className="absolute -top-2 -right-2 rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground">
                {format.number(pin.count, { notation: 'compact' })}
              </span>
            )}
          </span>
        );
        return createPortal(
          interactive ? (
            <button
              type="button"
              className="block cursor-pointer rounded-lg focus-visible:ring-2"
              aria-label={
                pin.count > 1 ? t('places.cluster', { count: pin.count }) : t('photoLabel', { id })
              }
              onClick={() => void activate(pin)}
            >
              {content}
            </button>
          ) : (
            content
          ),
          pin.marker.getElement(),
          id,
        );
      })}
      {interactive && (
        <ActionToolbar
          className={cn(
            'absolute right-2 motion-safe:transition-[top] motion-safe:duration-300 motion-safe:ease-out max-lg:bottom-6 lg:[&_fieldset]:flex-col',
            fullWidth
              ? 'lg:top-[calc(4rem+env(safe-area-inset-top))]'
              : 'lg:top-[calc(.5rem+env(safe-area-inset-top))]',
          )}
        >
          <IconButton
            label={t('places.all')}
            onClick={() => mapRef.current && fit(mapRef.current, points, fitZoom)}
          >
            <Compass />
          </IconButton>
          <IconButton label={t('zoomIn')} onClick={() => mapRef.current?.zoomIn()}>
            <Plus />
          </IconButton>
          <IconButton label={t('zoomOut')} onClick={() => mapRef.current?.zoomOut()}>
            <Minus />
          </IconButton>
        </ActionToolbar>
      )}
      {detail && !failed && (
        <span className="pointer-events-none absolute top-1 right-1 max-w-1/2 truncate rounded-full bg-background/90 px-2 py-1 text-xs">
          {online
            ? t('mapSettings.online')
            : local
              ? t('mapSettings.tiles')
              : t('mapSettings.overview')}
        </span>
      )}
      {attribution && (
        <span className="absolute right-0 bottom-0 max-w-full bg-background/90 px-1 text-xs wrap-anywhere">
          {attribution.startsWith('© OpenStreetMap contributors') ? (
            <>
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                © OpenStreetMap contributors
              </a>
              {tiles === terrain.url ? (
                <>
                  , SRTM ·{' '}
                  <a
                    className="underline"
                    href="https://opentopomap.org/about"
                    target="_blank"
                    rel="noreferrer"
                  >
                    © OpenTopoMap
                  </a>{' '}
                  (
                  <a
                    className="underline"
                    href="https://creativecommons.org/licenses/by-sa/3.0/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    CC BY-SA 3.0
                  </a>
                  )
                </>
              ) : (
                attribution.slice('© OpenStreetMap contributors'.length)
              )}
            </>
          ) : (
            attribution
          )}
        </span>
      )}
      {(failed || (useOffline && source.isError)) && (
        <p
          role="alert"
          className={cn(
            'absolute top-0 left-0 max-w-[80%] bg-background p-2 text-sm',
            interactive && 'top-1/2',
          )}
        >
          {t('places.error')}
        </p>
      )}
    </div>
  );
}
