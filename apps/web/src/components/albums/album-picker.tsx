import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useAlbums } from '@/hooks/use-library';
import { mergeAlbumPages } from '@/lib/api';
import type { AlbumDto, AlbumSummaryDto } from '@day-r/dto';

import { EmptyText, ErrorNotice } from '../feedback';
import { InfiniteScroll } from '../infinite-scroll';
import { ActionButton, AlbumGridSkeleton } from '../loading';
import { Button } from '../ui/button';
import type { useAddToAlbum } from './album-dialogs';
import { AlbumPreview } from './album-preview';

export default function AlbumPicker({
  mutation,
  hidden,
  createButtonRef,
  createdAlbum,
  createdButtonRef,
  onCreate,
}: {
  mutation: ReturnType<typeof useAddToAlbum>;
  hidden: boolean;
  createButtonRef: React.Ref<HTMLButtonElement>;
  createdAlbum: AlbumDto | null;
  createdButtonRef: React.Ref<HTMLButtonElement>;
  onCreate: () => void;
}) {
  const t = useTranslations();
  const query = useAlbums('none', 'pinned');
  const gridClassName = 'grid grid-cols-2 gap-3 p-1 @2xs:grid-cols-3';
  const albums: Omit<AlbumSummaryDto, 'createdAt'>[] = mergeAlbumPages(
    query.data?.pages.map((page) => page.groups) ?? [],
  ).flatMap((group) => group.albums);
  // Pinned albums may fill every loaded page.
  if (createdAlbum && !albums.some((album) => album.albumId === createdAlbum.albumId)) {
    albums.push({ ...createdAlbum, cover: null, photosCount: 0 });
  }
  return (
    <div hidden={hidden} className="flex min-h-0 min-w-0 flex-col gap-3">
      <Button
        ref={createButtonRef}
        variant="outline"
        className="self-start rounded-full"
        onClick={onCreate}
        disabled={mutation.isPending}
      >
        <Plus data-icon="inline-start" />
        {t('createAlbum')}
      </Button>
      <ErrorNotice
        error={query.isFetchNextPageError ? null : query.error}
        retry={() => void query.refetch()}
      />
      <ErrorNotice error={mutation.error} />
      <div className="@container max-h-[60dvh] overflow-y-auto overscroll-contain">
        {query.isPending && <AlbumGridSkeleton grouped={false} gridClassName={gridClassName} />}
        {!!albums.length && (
          <div className={gridClassName}>
            {albums.map((album) => (
              <div key={album.albumId} className="relative min-w-0">
                <AlbumPreview album={album} variant="picker" />
                <ActionButton
                  ref={album.albumId === createdAlbum?.albumId ? createdButtonRef : undefined}
                  aria-label={`${album.title} ${t('photoCount', { count: album.photosCount })}`}
                  title={album.title}
                  busy={mutation.isPending && mutation.variables === album.albumId}
                  className="absolute inset-0 h-full w-full rounded-2xl p-0 hover:bg-accent/30 focus:ring-2 focus:ring-ring"
                  variant="ghost"
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate(album.albumId)}
                />
              </div>
            ))}
          </div>
        )}
        {!query.isPending && !query.isError && !albums.length && (
          <EmptyText>{t('emptyAlbums')}</EmptyText>
        )}
        <InfiniteScroll query={query} />
      </div>
    </div>
  );
}
