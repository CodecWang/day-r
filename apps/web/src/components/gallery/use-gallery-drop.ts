import { useEffect, useEffectEvent, useState } from 'react';

import { useNotify } from '../ui/sonner';
import { useUploadController } from '../upload';

export function useGalleryDrop(
  galleryRef: React.RefObject<HTMLDivElement | null>,
  enabled: boolean,
) {
  const notify = useNotify();
  const upload = useUploadController();
  const [draggingFiles, setDraggingFiles] = useState(false);
  const handleFileDrag = useEffectEvent((event: DragEvent) => {
    const { dataTransfer } = event;
    if (!dataTransfer?.types.includes('Files')) return;
    if (event.type === 'dragleave') {
      if (event.relatedTarget === null) setDraggingFiles(false);
      return;
    }

    event.preventDefault();
    const canDrop =
      enabled &&
      !upload.isPending &&
      !document.querySelector('[data-slot="dialog-content"], [data-slot="sheet-content"]');
    if (event.type === 'drop') {
      setDraggingFiles(false);
      if (!canDrop) return;
      const hasDirectory = Array.from(dataTransfer.items).some(
        (item) => item.kind === 'file' && item.getAsFile() === null,
      );
      const rejected = upload.dropFiles(
        Array.from(dataTransfer.files),
        hasDirectory,
        galleryRef.current,
      );
      if (rejected) notify.warning('drop', rejected.message);
      else notify.dismiss('drop');
    } else {
      setDraggingFiles(canDrop);
      if (event.type === 'dragover') dataTransfer.dropEffect = canDrop ? 'copy' : 'none';
    }
  });
  useEffect(() => {
    const events = ['dragenter', 'dragover', 'dragleave', 'drop'] as const;
    const onDrag = (event: DragEvent) => handleFileDrag(event);
    for (const type of events) window.addEventListener(type, onDrag);
    return () => {
      for (const type of events) window.removeEventListener(type, onDrag);
    };
  }, []);
  return draggingFiles;
}
