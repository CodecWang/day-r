import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

import { extendPhotoRange, type PhotoRange } from '@/lib/photo-selection';
import { useAppStore } from '@/lib/store';
import { maxBatchIds, type PhotoDto, type PhotoGroupDto } from '@day-r/dto';

import { useNotify } from '../ui/sonner';

export function usePhotoSelection(
  selected: string[],
  onChange: (ids: Set<string>) => void,
  mode: 'batch' | 'album-draft' = 'batch',
) {
  const t = useTranslations();
  const notify = useNotify();
  const rangeRef = useRef<PhotoRange | null>(null);
  const selectedIds = new Set(selected);

  function apply(next: Set<string>, range: PhotoRange | null = null) {
    if (mode === 'batch' && next.size > maxBatchIds) {
      notify.warning('selection-limit', t('selectionLimit', { count: maxBatchIds }));
      return;
    }
    rangeRef.current = range;
    onChange(next);
  }

  function onSelect({ photoId }: PhotoDto) {
    const next = new Set(selectedIds);
    if (next.has(photoId)) next.delete(photoId);
    else next.add(photoId);
    apply(next, next.size ? { anchor: photoId, base: next, result: next } : null);
  }

  function onRange(groups: PhotoGroupDto[], target: string, origin?: string) {
    const ids = groups.flatMap((group) => group.photos.map((photo) => photo.photoId));
    const range = extendPhotoRange(ids, selectedIds, rangeRef.current, target, origin);
    apply(range.result, range);
  }

  function onSelectGroup(photos: PhotoDto[], allSelected: boolean) {
    const next = new Set(selectedIds);
    for (const { photoId } of photos) {
      if (allSelected) next.delete(photoId);
      else next.add(photoId);
    }
    apply(next);
  }

  function selectAll(photos: { photoId: string }[]) {
    apply(new Set(photos.map((photo) => photo.photoId)));
  }

  return { selectedIds, onSelect, onRange, onSelectGroup, selectAll };
}

const emptySelection: string[] = [];

export function useGallerySelection(scope: string) {
  const selected = useAppStore((state) =>
    state.selectionScope === scope ? state.selected : emptySelection,
  );
  const explicit = useAppStore(
    (state) => state.selectionScope === scope && state.explicitSelection,
  );
  const selectPhotos = useAppStore((state) => state.selectPhotos);
  const selection = usePhotoSelection(selected, (ids) => selectPhotos([...ids], scope));

  useEffect(() => {
    return () => {
      const current = useAppStore.getState();
      if (current.selectionScope === scope) current.clearSelection();
    };
  }, [scope]);

  function onTrashed(id: string) {
    const current = useAppStore.getState();
    if (current.selectionScope === scope && current.selected.includes(id)) {
      selectPhotos(
        current.selected.filter((item) => item !== id),
        scope,
      );
    }
  }

  return { selected, selecting: selected.length > 0 || explicit, selection, onTrashed };
}
