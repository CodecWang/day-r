import { AnimatePresence } from 'motion/react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { PhotoViewer } from '../photo-viewer/photo-viewer';
import {
  galleryImageOrigin,
  readImageOrigin,
  type ImageOrigin,
} from '../photo-viewer/photo-viewer-image';
import { PhotoSections, type PhotoGridProps } from './photo-sections';

export type GalleryViewerProps = Pick<
  React.ComponentProps<typeof PhotoViewer>,
  'albumId' | 'coverId'
> &
  Required<Pick<React.ComponentProps<typeof PhotoViewer>, 'picking'>>;

type PhotoListProps = PhotoGridProps & {
  selectedTotal?: number;
  galleryViewer?: GalleryViewerProps;
  total: number | undefined;
};

export function PhotoList({
  selectedTotal,
  pagination,
  total,
  galleryViewer,
  ...list
}: PhotoListProps) {
  const sectionsRef = useRef<HTMLDivElement>(null);
  const getSource = useCallback(
    (id: string, scroll = false) => galleryImageOrigin(sectionsRef.current, id, scroll),
    [],
  );
  const [preview, setPreview] = useState<{
    id: string;
    origin: ImageOrigin;
    trigger: HTMLButtonElement;
  } | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);
  const hiddenPhoto = previewPhoto ?? list.hiddenPhoto;
  const pageCount = pagination?.data?.pages.length ?? 0;
  const returnRef = useRef<{ id: string; pageCount: number; scrollY?: number } | null>(null);
  useLayoutEffect(() => {
    if (hiddenPhoto) {
      returnRef.current = pageCount ? { id: hiddenPhoto, pageCount } : null;
      return;
    }
    const anchor = returnRef.current;
    if (!anchor) return;
    const scrollY =
      sectionsRef.current?.closest('[data-photo-scroll]')?.scrollTop ?? window.scrollY;
    if (anchor.scrollY === undefined) {
      anchor.scrollY = scrollY;
      return;
    }
    // The first append after resuming infinite scroll may rebalance columns.
    returnRef.current = null;
    if (pageCount > anchor.pageCount && scrollY === anchor.scrollY) getSource(anchor.id, true);
  }, [hiddenPhoto, pageCount, getSource]);
  const previewOpen = preview !== null;
  useLayoutEffect(() => {
    if (!previewOpen) return;
    const close = () => setPreview(null);
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, [previewOpen]);
  const photos = preview
    ? list.groups
        .flatMap((group) => group.photos)
        .filter((photo) => !list.trash?.has(photo.photoId))
    : [];
  return (
    <>
      <PhotoSections
        {...list}
        sectionsRef={sectionsRef}
        pagination={pagination}
        hiddenPhoto={hiddenPhoto}
        onPreview={(id, trigger) => {
          const tile = trigger.closest<HTMLElement>('[data-photo-id]')!;
          // Keep one same-URL history entry for the entire selection preview.
          window.history.pushState({ ...window.history.state, selectionPreview: true }, '');
          setPreview({ id, origin: readImageOrigin(tile, id, false), trigger });
        }}
      />
      <AnimatePresence>
        {preview && (galleryViewer || photos.some((photo) => photo.photoId === preview.id)) && (
          <PhotoViewer
            key="selection-preview"
            id={preview.id}
            ids={photos.map((photo) => photo.photoId)}
            photos={photos}
            {...galleryViewer}
            previewTrigger={preview.trigger}
            selection={
              galleryViewer
                ? undefined
                : {
                    selectedIds: list.selection.selectedIds,
                    selectedTotal,
                    onSelect: list.selection.onSelect,
                    trash: !!list.trash,
                  }
            }
            origin={preview.origin}
            getSource={getSource}
            onDisplayChange={setPreviewPhoto}
            onNavigate={(id) => setPreview({ ...preview, id })}
            onClose={() => {
              if (window.history.state?.selectionPreview) window.history.back();
              else setPreview(null);
            }}
            offsets={list.offsets}
            total={list.trash ? photos.length : total}
            pagination={pagination}
          />
        )}
      </AnimatePresence>
    </>
  );
}
