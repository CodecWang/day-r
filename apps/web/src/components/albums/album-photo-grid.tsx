import { ImagePlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';

import { usePhotoGroups } from '@/hooks/use-library';
import { ALBUM_PICKER_PHOTO_SIZE, useAppStore } from '@/lib/store';

import { EmptyState, ErrorNotice } from '../feedback';
import { PhotoList } from '../gallery/photo-list';
import { InfiniteScroll } from '../infinite-scroll';
import { PhotoGridSkeleton } from '../loading';
import type { useAlbumPickerPhotos } from './album-photo-picker';

type Changes = Map<string, boolean>;

export default function AlbumPhotoGrid({
  query,
  selectionDelta,
  changes,
  disabled,
  onChange,
}: {
  query: ReturnType<typeof useAlbumPickerPhotos>;
  selectionDelta: number;
  changes: Changes;
  disabled: boolean;
  onChange: (update: (previous: Changes) => Changes) => void;
}) {
  const t = useTranslations();
  const viewerActive = useAppStore((state) => state.viewerActive);
  const pages = query.data?.pages;
  const groups = usePhotoGroups(pages);
  const members = useMemo(() => new Set(pages?.flatMap((page) => page.memberPhotoIds)), [pages]);
  const isSelected = (id: string) => changes.get(id) ?? members.has(id);
  const selected = groups.flatMap((group) =>
    group.photos.filter((photo) => isSelected(photo.photoId)).map((photo) => photo.photoId),
  );
  const setPhotoSelection = (photoIds: Iterable<string>, checked: boolean | Set<string>) => {
    onChange((previous) => {
      const next = new Map(previous);
      for (const id of photoIds) {
        const value = typeof checked === 'boolean' ? checked : checked.has(id);
        if (value === members.has(id)) next.delete(id);
        else next.set(id, value);
      }
      return next;
    });
  };

  if (query.isPending) return <PhotoGridSkeleton picker />;
  const memberCount = pages?.[0].memberCount;
  return (
    <>
      <ErrorNotice
        error={query.isFetchNextPageError ? null : query.error}
        retry={() => void query.refetch()}
      />
      {!query.isError && !groups.length && (
        <EmptyState icon={ImagePlus} title={t('emptyPhotos')} description={t('emptyPhotosHint')} />
      )}
      <PhotoList
        groups={groups}
        photoSize={ALBUM_PICKER_PHOTO_SIZE}
        pagination={query}
        total={pages?.[0].total}
        selected={selected}
        selectedTotal={memberCount === undefined ? undefined : memberCount + selectionDelta}
        selecting
        disabled={disabled}
        onSelect={({ photoId }) => setPhotoSelection([photoId], !isSelected(photoId))}
        // The picker limits changed memberships, not existing members.
        selectionLimit={Infinity}
        onRange={(ids) => setPhotoSelection(new Set([...selected, ...ids]), ids)}
        onSelectGroup={(photos, allSelected) =>
          setPhotoSelection(
            photos.map((photo) => photo.photoId),
            !allSelected,
          )
        }
      />
      <InfiniteScroll query={query} paused={viewerActive} />
    </>
  );
}
