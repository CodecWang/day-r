'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Images, Pin } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { AlbumSummaryDto } from '@day-r/dto';
import { mergeAlbumPages } from '@/lib/api';
import { useAlbums } from '@/hooks/use-library';
import { PhotoImage } from '@/components/photo-image';
import { AlbumTitleDialog } from '@/components/album-dialogs';
import { AlbumActions } from '@/components/album-actions';
import { EmptyState, ErrorNotice, Loading } from '@/components/feedback';
import { SelectField } from '@/components/form-controls';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { ActionToolbar } from '@/components/ui/action-toolbar';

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
          {album.coverId ? (
            <PhotoImage id={album.coverId} />
          ) : (
            <div className="flex h-full items-center justify-center">
              <Images className="size-8 text-muted-foreground/30" />
            </div>
          )}
          {album.pinned && !compact && (
            <span
              className="glass absolute bottom-2 left-2 p-1.5"
              aria-label={t('pinned')}
            >
              <Pin className="size-3" />
            </span>
          )}
        </div>
        {!compact && (
          <div className="space-y-1 px-2 py-3">
            <h3 className="truncate text-sm font-medium">{album.title}</h3>
            <p className="text-xs text-muted-foreground">
              {t('photoCount', { count: album.photosCount })}
            </p>
          </div>
        )}
      </Link>
      {!compact && (
        <div className="absolute top-2 right-2 transition-opacity focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
          <AlbumActions album={album} className="glass" />
        </div>
      )}
    </div>
  );
}

export default function AlbumsPage() {
  const t = useTranslations();
  const [groupBy, setGroupBy] = useState<'none' | 'year'>('year');
  const query = useAlbums(groupBy);
  const groups = mergeAlbumPages(query.data?.pages ?? []);
  const pinned = groups.flatMap((group) => group.albums).filter((album) => album.pinned);
  return (
    <>
      <PageHeader title={t('albums')}>
        <ActionToolbar className="gap-1">
          <AlbumTitleDialog />
          <SelectField
            hideLabel
            label={t('groupAlbums')}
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
      <div className="space-y-6 p-4">
        {query.isPending && <Loading />}
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        {!query.isPending && !query.isError && !groups.length && (
          <EmptyState title={t('emptyAlbums')} description={t('emptyAlbumsHint')}>
            <AlbumTitleDialog />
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
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {group.albums.map((album) => (
                <AlbumCard key={album.albumId} album={album} />
              ))}
            </div>
          </section>
        ))}
        {query.hasNextPage && (
          <div className="flex justify-center">
            <Button
              variant="outline"
              className="rounded-full"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {t('loadMore')}
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
