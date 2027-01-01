'use client';

import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Suspense, use } from 'react';

import { AlbumActions } from '@/components/albums/album-actions';
import { AlbumDates } from '@/components/albums/album-preview';
import { ErrorNotice, ErrorState } from '@/components/feedback';
import { PhotoGallery } from '@/components/gallery/photo-gallery';
import { PhotoGridSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { getAlbum } from '@/lib/api/albums';
import { ApiError } from '@/lib/api/client';
import { navigateBackFromCollection, returnFromCollection } from '@/lib/photo-search';
import type { AlbumListDto } from '@day-r/dto';

export default function AlbumPage({ params }: { params: Promise<{ albumId: string }> }) {
  const { albumId } = use(params);
  const t = useTranslations();
  const router = useRouter();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['album', albumId],
    queryFn: () => getAlbum(albumId),
    placeholderData: () => {
      const lists = client.getQueriesData<InfiniteData<AlbumListDto>>({
        queryKey: ['albums'],
        predicate: ({ queryKey }) => queryKey[1] === 'year' || queryKey[1] === 'none',
        stale: false,
      });
      for (const [, list] of lists) {
        for (const page of list?.pages ?? []) {
          for (const group of page.groups) {
            const match = group.albums.find((item) => item.albumId === albumId);
            if (match) return match;
          }
        }
      }
      return undefined;
    },
  });
  const album =
    query.error instanceof ApiError && query.error.status === 404 ? undefined : query.data;

  return (
    <>
      {!album && (
        <div className="empty-page">
          <PageHeader
            title={t('albums')}
            backHref="/albums"
            onBackNavigate={navigateBackFromCollection}
          />
          {query.isPending && <PhotoGridSkeleton />}
          <ErrorState
            error={query.error}
            busy={query.isFetching}
            retry={() => void query.refetch()}
          />
        </div>
      )}
      {album && query.error && (
        <div className="px-4">
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        </div>
      )}
      {album && (
        <Suspense fallback={<PhotoGridSkeleton />}>
          <PhotoGallery
            albumId={albumId}
            coverId={album.coverId}
            title={album.title}
            subtitle={album.startDate && <AlbumDates album={album} />}
            actions={(selectionItem) => (
              <AlbumActions
                selectionItem={selectionItem}
                album={album}
                onDeleted={() => {
                  if (!returnFromCollection()) router.replace('/albums');
                }}
              />
            )}
          />
        </Suspense>
      )}
    </>
  );
}
