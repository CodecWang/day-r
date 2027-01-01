import { useTranslations } from 'next-intl';

import { useBatchPhotoAttributesMutation, usePhotoAttributesMutation } from '@/hooks/use-library';
import { useAppStore } from '@/lib/store';
import type { PhotoDto } from '@day-r/dto';

import { useNotify } from '../ui/sonner';

export function useGalleryFavorites() {
  const t = useTranslations();
  const clearSelection = useAppStore((state) => state.clearSelection);
  const notify = useNotify();
  const favorite = usePhotoAttributesMutation();
  const batchFavorite = useBatchPhotoAttributesMutation();
  const favoriteError = (error: Error) =>
    notify.error('favorite-error', t('favorites.failed'), error);
  const updateFavorites = (photoIds: string[], value: boolean) => {
    batchFavorite.mutate(
      { photoIds, favorite: value },
      {
        onError: favoriteError,
        onSuccess: () => {
          clearSelection();
          notify.success(
            'favorite-batch',
            t(value ? 'favorites.saved' : 'favorites.removed', { count: photoIds.length }),
            5000,
            {
              label: t('favorites.undo'),
              onClick: () =>
                batchFavorite.mutate({ photoIds, favorite: !value }, { onError: favoriteError }),
            },
          );
        },
      },
    );
  };
  function toggleFavorite(photo: PhotoDto) {
    favorite.mutate(
      { photoId: photo.photoId, body: { favorite: !photo.favorite } },
      { onError: favoriteError },
    );
  }
  return {
    updateFavorites,
    toggleFavorite,
    favoritePending: favorite.isPending || batchFavorite.isPending,
  };
}
