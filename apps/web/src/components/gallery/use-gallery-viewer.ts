import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';

import { searchHref, updateViewerHistory } from '@/lib/photo-search';

import { galleryImageOrigin, type ImageOrigin } from '../photo-viewer/photo-viewer-image';

export function useGalleryViewer(
  galleryRef: React.RefObject<HTMLDivElement | null>,
  search: boolean,
) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [openingSource, setOpeningSource] = useState<ImageOrigin | null>(null);
  const [hiddenPhoto, setHiddenPhoto] = useState<string | null>(null);
  const getSource = useCallback(
    (id: string, scroll = false) => galleryImageOrigin(galleryRef.current, id, scroll),
    [galleryRef],
  );
  const viewerId = params.get('photo');
  const setViewer = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('photo', id);
    else next.delete('photo');
    const href = search ? searchHref(next) : `${pathname}${next.size ? `?${next}` : ''}`;
    updateViewerHistory(search ? 'photoSearchDepth' : 'collectionDepth', href, id);
  };
  return {
    viewerId,
    hiddenPhoto,
    openPhoto: (id: string) => {
      setOpeningSource(getSource(id));
      setViewer(id);
    },
    onExitComplete: () => setOpeningSource(null),
    viewerProps: {
      origin: openingSource?.thumbnail?.id === viewerId ? openingSource : null,
      getSource,
      onDisplayChange: setHiddenPhoto,
      onNavigate: setViewer,
      onClose: () => setViewer(null),
    },
  };
}
