import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { deletePhotos } from '@/lib/api/photos';
import { restorePhotos } from '@/lib/api/trash';
import { invalidateLibraryQueries } from '@/lib/query-invalidation';

import { useNotify } from './ui/sonner';

export function useMoveToTrash() {
  const client = useQueryClient();
  const t = useTranslations();
  const notify = useNotify();
  return async (photoIds: string[], onRestored?: () => void) => {
    const { count } = await deletePhotos(photoIds);
    const message = t('trash.movedToTrash', { count });
    // A partial response does not identify which photos were already in Trash.
    if (count !== photoIds.length) {
      notify.warning('trash-partial', t('trash.partialMove', { count, total: photoIds.length }));
    } else {
      notify.undo(message, async () => {
        const restored = await restorePhotos(photoIds);
        onRestored?.();
        await invalidateLibraryQueries(client);
        notify.success('trash-restored', t('trash.restored', { count: restored.count }));
      });
    }
  };
}
