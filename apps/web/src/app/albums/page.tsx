'use client';

import { ChevronRight } from 'lucide-react';
import { AnimatePresence, useIsPresent, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef } from 'react';

import { AlbumActions } from '@/components/albums/album-actions';
import { AlbumTitleDialog } from '@/components/albums/album-dialogs';
import { AlbumPreview } from '@/components/albums/album-preview';
import { AlbumShowcase } from '@/components/albums/album-showcase';
import { SharedAlbums } from '@/components/albums/shares';
import { BrowseLink } from '@/components/browse-link';
import { EmptyState, ErrorNotice, ErrorState } from '@/components/feedback';
import { SelectField } from '@/components/form-controls';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { AlbumGridSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { useSession } from '@/components/session';
import { ActionToolbar } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Separator } from '@/components/ui/separator';
import { useAlbums, useScopedAlbums } from '@/hooks/use-library';
import { useButtonShortcut } from '@/hooks/use-shortcut';
import { mergeAlbumPages } from '@/lib/api/pagination';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { AlbumGroupDto, AlbumSummaryDto } from '@day-r/dto';

import styles from '@/components/collection-card.module.css';

function AlbumCard({
  album,
  group = '',
  variant = 'regular',
}: {
  album: AlbumSummaryDto;
  group?: string;
  variant?: 'regular' | 'featured';
}) {
  const t = useTranslations();
  return (
    <div className={cn(styles.card, 'relative min-w-0')}>
      <BrowseLink
        href={`/albums/${album.albumId}`}
        returnKey={`${variant}:${album.albumId}`}
        className={cn(
          styles.link,
          'relative flex h-full flex-col rounded-2xl',
          variant === 'featured' && [styles.insetFocus, 'transform-gpu overflow-hidden'],
        )}
        title={album.title}
        aria-label={`${album.title} ${t('photoCount', { count: album.photosCount })}${album.featured ? ` ${t('featuredAlbum')}` : ''}`}
      >
        <AlbumPreview album={album} variant={variant} />
      </BrowseLink>
      {variant !== 'featured' && (
        <div className="pointer-events-none absolute inset-x-0 top-0 aspect-square">
          <AlbumActions album={album} cardGroup={group} className="glass" morphFrom="shell" />
        </div>
      )}
    </div>
  );
}

function PinnedAlbums({ albums }: { albums: AlbumSummaryDto[] }) {
  const t = useTranslations();
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const transition = { duration: reduced ? 0 : 0.28, ease: 'easeOut' } as const;
  const hiddenCover = { opacity: 0, clipPath: 'inset(0 100% 0 0 round var(--radius-2xl))' };

  return (
    <m.section
      aria-label={t('pinned')}
      inert={!present}
      className="-mx-1 -mb-6 flex min-w-0 flex-col justify-end overflow-clip"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={transition}
    >
      {/* Keep part of the animated gap inside the scroller for overlay scrollbars. */}
      <div className="shrink-0 pb-2">
        <m.div
          layoutScroll
          data-return-scroll
          className="relative flex snap-x snap-proximity gap-3 overflow-x-auto overscroll-x-contain px-1 pt-1 pb-5"
        >
          <AnimatePresence initial={false} mode="popLayout">
            {albums.map((album) => (
              <m.div
                key={album.albumId}
                layout={reduced ? false : 'position'}
                className="w-52 shrink-0 snap-start sm:w-64"
                initial={hiddenCover}
                animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0 round var(--radius-2xl))' }}
                exit={{ ...hiddenCover, pointerEvents: 'none' }}
                transition={transition}
              >
                <AlbumCard album={album} variant="featured" />
              </m.div>
            ))}
          </AnimatePresence>
        </m.div>
      </div>
    </m.section>
  );
}

function AlbumGrid({
  group,
  featured,
  leadRight = false,
}: {
  group: AlbumGroupDto;
  featured?: AlbumSummaryDto[];
  leadRight?: boolean;
}) {
  const { albums, title } = group;
  const slides = featured ?? albums.filter((album) => album.featured);
  const gridRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !leadRight) return;
    const measure = () => {
      // A previous explicit placement can create implicit tracks after a resize.
      grid.style.removeProperty('--lead-end');
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      if (columns > albums.length + 2) {
        grid.style.setProperty('--lead-end', String(albums.length + 3));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => {
      observer.disconnect();
      grid.style.removeProperty('--lead-end');
    };
  }, [leadRight, albums.length]);

  return (
    <div
      ref={gridRef}
      className={cn(
        'grid grid-cols-[repeat(auto-fill,minmax(6.625rem,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]',
        leadRight && '*:first:col-end-(--lead-end,-1)',
      )}
    >
      {albums.length >= 3 && (
        <AlbumShowcase
          group={title}
          albums={slides.length ? slides : [albums.find((album) => album.cover) ?? albums[0]]}
        />
      )}
      {albums.map((album) => (
        <AlbumCard key={album.albumId} album={album} group={title} />
      ))}
    </div>
  );
}

export default function AlbumsPage() {
  const createShortcut = useButtonShortcut('page', 'n');
  const canEdit = useSession().user.role !== 'VIEWER';
  const t = useTranslations();
  const groupBy = useAppStore((state) => state.albumGroupBy);
  const collapsedYears = useAppStore((state) => state.collapsedAlbumYears);
  const setPreferences = useAppStore((state) => state.setPreferences);
  const query = useAlbums(groupBy);
  const groups = mergeAlbumPages(query.data?.pages.map((page) => page.groups) ?? []);
  const leadYears = groups.filter((group) => group.albums.length >= 3);
  const needsFeatured =
    query.hasNextPage || leadYears.some((group) => group.albums.some((album) => album.featured));
  const featured = useScopedAlbums('featured', groupBy, needsFeatured);
  const hasAlbums = groups.some((group) => group.albums.length > 0);
  const pins = useScopedAlbums('pinned', 'none', hasAlbums);
  const pinned = pins.data?.[0]?.albums ?? [];
  return (
    <div className="empty-page">
      <PageHeader title={t('albums')}>
        <ActionToolbar disabled={query.isPending}>
          {canEdit && <AlbumTitleDialog triggerProps={createShortcut} />}
          <SelectField
            hideLabel
            label={t('groupAlbums')}
            disabled={!hasAlbums}
            value={groupBy}
            className="border-0 bg-transparent"
            onValueChange={(value) => {
              if (value === 'none' || value === 'year') setPreferences({ albumGroupBy: value });
            }}
            options={(['none', 'year'] as const).map((value) => ({
              value,
              label: t(value === 'none' ? 'all' : value),
            }))}
          />
        </ActionToolbar>
      </PageHeader>
      <div className="empty-fill flex flex-col gap-6 p-4">
        <SharedAlbums />
        {query.isPending && <AlbumGridSkeleton grouped={groupBy === 'year'} />}
        {!query.data ? (
          <ErrorState
            error={query.error}
            busy={query.isFetching}
            retry={() => void query.refetch()}
          />
        ) : (
          !query.isFetchNextPageError && (
            <ErrorNotice error={query.error} retry={() => void query.refetch()} />
          )
        )}
        {query.isSuccess && !hasAlbums && (
          <EmptyState
            illustration="albums"
            title={t('emptyAlbums')}
            description={t('emptyAlbumsHint')}
          >
            {canEdit && <AlbumTitleDialog morphFrom="shell" triggerVariant="default" />}
          </EmptyState>
        )}
        {hasAlbums && <ErrorNotice error={pins.error} retry={() => void pins.refetch()} />}
        {hasAlbums && pins.data && (
          <AnimatePresence initial={false}>
            {pinned.length > 0 && <PinnedAlbums key="pinned" albums={pinned} />}
          </AnimatePresence>
        )}
        {query.hasNextPage && (
          <ErrorNotice error={featured.error} retry={() => void featured.refetch()} />
        )}
        {groups.map((group, index) => {
          const grid = (
            <AlbumGrid
              group={group}
              featured={
                needsFeatured && featured.data
                  ? (featured.data.find((item) => item.title === group.title)?.albums ?? [])
                  : undefined
              }
              leadRight={leadYears.indexOf(group) % 2 === 1}
            />
          );
          return group.title ? (
            <Collapsible
              key={group.title}
              open={!collapsedYears.includes(group.title)}
              onOpenChange={(open) =>
                setPreferences({
                  collapsedAlbumYears: open
                    ? collapsedYears.filter((year) => year !== group.title)
                    : [...collapsedYears, group.title],
                })
              }
            >
              <h2 aria-label={group.title} className="mb-1">
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    className="group -ml-2 h-10 rounded-full pr-3 pl-2 font-normal motion-reduce:transition-none"
                  >
                    <ChevronRight
                      aria-hidden
                      className="text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-90 motion-reduce:transition-none"
                    />
                    <span className="text-base tabular-nums">{group.title}</span>
                    <span className="ml-1 text-xs text-muted-foreground">
                      {t(
                        query.hasNextPage && index === groups.length - 1
                          ? 'loadedAlbumCount'
                          : 'albumCount',
                        { count: group.albums.length },
                      )}
                    </span>
                  </Button>
                </CollapsibleTrigger>
              </h2>
              <Separator />
              <CollapsibleContent>
                <div className="pt-2">{grid}</div>
              </CollapsibleContent>
            </Collapsible>
          ) : (
            <section key={group.title}>{grid}</section>
          );
        })}
        <InfiniteScroll query={query} />
      </div>
    </div>
  );
}
