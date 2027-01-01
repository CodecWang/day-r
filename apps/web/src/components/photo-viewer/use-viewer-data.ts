import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { usePreviewBounds, usePreviewCandidate } from '@/hooks/use-preview-candidate';
import { viewerImageOptions } from '@/hooks/use-viewer-image';
import { selectPreview } from '@/lib/photo-previews';
import { photoQuery } from '@/lib/queries';
import type { PhotoDto } from '@day-r/dto';

import type { useViewerNavigation } from './use-viewer-navigation';

export function useViewerData({
  id,
  frameId,
  photos,
  stage,
  zoomed,
  trash,
  present,
  navigation,
}: {
  id: string;
  frameId?: string;
  photos: PhotoDto[];
  stage: HTMLDivElement | null;
  zoomed: boolean;
  trash: boolean;
  present: boolean;
  navigation: ReturnType<typeof useViewerNavigation>;
}) {
  const displayedId = frameId ?? id;
  const { previous, next, trashedRef } = navigation;
  const client = useQueryClient();
  const viewport = usePreviewBounds(stage);
  const listedPhoto = photos.find((photo) => photo.photoId === id);
  const metadataQuery = useQuery({
    ...photoQuery(id, trash),
    enabled: () => !trash && present && !listedPhoto && trashedRef.current?.id !== id,
  });
  const metadata = listedPhoto ?? metadataQuery.data;
  const animation = metadata?.animation;
  const { candidate, commit } = usePreviewCandidate(
    id,
    metadata?.thumbnails ?? [],
    viewport,
    zoomed ? 'largest' : 'contain',
  );
  const imageQuery = useQuery({
    ...viewerImageOptions(id, candidate, trash),
    enabled: () =>
      present &&
      trashedRef.current?.id !== id &&
      !!metadata &&
      viewport.width > 0 &&
      viewport.height > 0,
  });
  useEffect(() => {
    if (imageQuery.data) commit();
  }, [imageQuery.data, commit]);
  const query = useQuery({
    ...photoQuery(displayedId, trash),
    enabled: () => !trash && present && trashedRef.current?.id !== displayedId,
  });
  useEffect(() => {
    if (!present) return;
    const keep = new Set([id, previous, next, frameId]);
    const obsolete = {
      predicate: (entry: { queryKey: readonly unknown[] }) =>
        entry.queryKey[0] === 'viewer-image' && !keep.has(String(entry.queryKey[1])),
    };
    void client.cancelQueries(obsolete);
    client.removeQueries(obsolete);
  }, [id, previous, next, frameId, present, client]);

  const neighbors = present ? [previous, next].filter((item) => item !== undefined) : [];
  const details = useQueries({
    queries: trash
      ? []
      : neighbors.map((neighbor) => ({
          ...photoQuery(neighbor),
          staleTime: 30_000,
        })),
  });
  const previews = useQueries({
    queries: neighbors.map((neighbor, index) => {
      const photo = photos.find((item) => item.photoId === neighbor) ?? details[index]?.data;
      const thumbnail =
        photo && viewport.width && viewport.height
          ? selectPreview(photo.thumbnails, viewport, 'contain')
          : undefined;
      return { ...viewerImageOptions(neighbor, thumbnail, trash), enabled: !!thumbnail };
    }),
  });
  const neighborImage = (direction: number) =>
    previews.find(({ data }) => data?.id === (direction < 0 ? previous : next))?.data;
  return { listedPhoto, metadataQuery, animation, candidate, imageQuery, query, neighborImage };
}
