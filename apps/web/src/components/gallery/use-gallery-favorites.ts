import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';

import { useBatchPhotoAttributesMutation, usePhotoAttributesMutation } from '@/hooks/use-library';
import { useAppStore } from '@/lib/store';
import type { PhotoDto } from '@day-r/dto';

import { useNotify } from '../ui/sonner';

export function useSingleFavorite() {
  const pathname = usePathname();
  const notify = useNotify();
  const t = useTranslations();
  const reverse = usePhotoAttributesMutation();
  return usePhotoAttributesMutation((photoId, { favorite }) => {
    const key = `favorite:${photoId}`;
    if (favorite) notify.dismiss(`undo:${key}`);
    else if (pathname === '/favorites' && favorite === false) {
      notify.undo(
        t('favorites.removed', { count: 1 }),
        async () => {
          await reverse.mutateAsync({ photoId, body: { favorite: true } });
        },
        key,
      );
    }
  });
}

export function useGalleryFavorites() {
  const t = useTranslations();
  const clearSelection = useAppStore((state) => state.clearSelection);
  const notify = useNotify();
  const favorite = useSingleFavorite();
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
          notify.undo(
            t(value ? 'favorites.saved' : 'favorites.removed', { count: photoIds.length }),
            async () => {
              await batchFavorite.mutateAsync({ photoIds, favorite: !value });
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
