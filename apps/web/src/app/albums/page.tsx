'use client';

import { Images, Pin } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { AlbumActions } from '@/components/album-actions';
import { AlbumTitleDialog } from '@/components/album-dialogs';
import { EmptyState, ErrorNotice, ErrorState } from '@/components/feedback';
import { SelectField } from '@/components/form-controls';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { AlbumGridSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { PhotoImage } from '@/components/photo-image';
import { ActionToolbar } from '@/components/ui/action-toolbar';
import { useAlbums } from '@/hooks/use-library';
import { mergeAlbumPages } from '@/lib/api';
import type { AlbumSummaryDto } from '@day-r/dto';

function AlbumCard({ album, compact = false }: { album: AlbumSummaryDto; compact?: boolean }) {
  const t = useTranslations();
  return (
    <div className="group relative min-w-0">
      <Link
        href={`/albums/${album.albumId}`}
        className="block"
        aria-label={`${album.title} ${t('photoCount', { count: album.photosCount })}`}
      >
        <div className="relative aspect-square overflow-hidden rounded-2xl bg-muted">
          {album.cover ? (
            <PhotoImage
              id={album.cover.photoId}
              hash={album.cover.blurHash}
              thumbnails={album.cover.thumbnails}
            />
          ) : (
            <div className="flex h-full items-center justify-center">
              <Images className="size-8 text-muted-foreground/30" />
            </div>
          )}
          {album.pinned && !compact && (
            <span className="glass absolute bottom-2 left-2 p-1.5" aria-label={t('pinned')}>
              <Pin className="size-3" />
            </span>
          )}
        </div>
        {!compact && (
          <div className="flex flex-col gap-1 px-1 py-2 sm:px-2">
            <h3 className="truncate text-sm font-medium">{album.title}</h3>
            <p className="text-xs text-muted-foreground">
              {t('photoCount', { count: album.photosCount })}
            </p>
          </div>
        )}
      </Link>
      {!compact && (
        <div className="absolute top-2 right-2 transition-opacity focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
          <AlbumActions album={album} className="glass" morphFrom="shell" />
        </div>
      )}
    </div>
  );
}

export default function AlbumsPage() {
  const t = useTranslations();
  const [groupBy, setGroupBy] = useState<'none' | 'year'>('year');
  const query = useAlbums(groupBy);
  const groups = mergeAlbumPages(query.data?.pages.map((page) => page.groups) ?? []);
  const hasAlbums = groups.some((group) => group.albums.length > 0);
  const pinned = groups.flatMap((group) => group.albums).filter((album) => album.pinned);
  return (
    <div className="empty-page">
      <PageHeader title={t('albums')}>
        <ActionToolbar className="gap-1" disabled={query.isPending}>
          <AlbumTitleDialog />
          <SelectField
            hideLabel
            label={t('groupAlbums')}
            disabled={!hasAlbums}
            value={groupBy}
            className="border-0 bg-transparent"
            onValueChange={(value) => {
              if (value === 'none' || value === 'year') setGroupBy(value);
            }}
            options={(['none', 'year'] as const).map((value) => ({
              value,
              label: t(value === 'none' ? 'all' : value),
            }))}
          />
        </ActionToolbar>
      </PageHeader>
      <div className="empty-fill space-y-6 p-4">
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
            <AlbumTitleDialog morphFrom="shell" triggerVariant="default" />
          </EmptyState>
        )}
        {pinned.length > 0 && (
          <section aria-label={t('pinned')} className="overflow-x-auto rounded-2xl bg-muted p-4">
            <div className="flex w-max gap-4">
              {pinned.map((album) => (
                <div key={album.albumId} className="w-24">
                  <AlbumCard album={album} compact />
                </div>
              ))}
            </div>
          </section>
        )}
        {groups.map((group) => (
          <section key={group.title} className="space-y-4">
            {group.title && <h2 className="text-sm font-medium">{group.title}</h2>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(8.75rem,1fr))] sm:gap-x-4">
              {group.albums.map((album) => (
                <AlbumCard key={album.albumId} album={album} />
              ))}
            </div>
          </section>
        ))}
        <InfiniteScroll query={query} />
      </div>
    </div>
  );
}
