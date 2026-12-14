'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Suspense, use } from 'react';

import { AlbumActions } from '@/components/album-actions';
import { ErrorNotice, Loading } from '@/components/feedback';
import { PageHeader } from '@/components/page-header';
import { PhotoGallery } from '@/components/photo-gallery';
import { api } from '@/lib/api';
import { navigateBackFromCollection } from '@/lib/photo-search';

export default function AlbumPage({ params }: { params: Promise<{ albumId: string }> }) {
  const { albumId } = use(params);
  const t = useTranslations();
  const router = useRouter();
  const query = useQuery({ queryKey: ['album', albumId], queryFn: () => api.album(albumId) });
  const album = query.data;

  return (
    <>
      {!album && (
        <PageHeader
          title={t('albums')}
          backHref="/albums"
          onBackNavigate={navigateBackFromCollection}
        />
      )}
      {query.isPending && (
        <div className="px-4">
          <Loading />
        </div>
      )}
      {query.error && (
        <div className="px-4">
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        </div>
      )}
      {album && (
        <Suspense fallback={<Loading />}>
          <PhotoGallery
            albumId={albumId}
            title={album.title}
            actions={<AlbumActions album={album} onDeleted={() => router.push('/albums')} />}
          />
        </Suspense>
      )}
    </>
  );
}
