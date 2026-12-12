import { queryOptions } from '@tanstack/react-query';

import { thumbnailUrl } from '@/lib/api';
import type { ThumbnailDto } from '@day-r/dto';

export type DecodedPhoto = {
  id: string;
  src: string;
  width: number;
  height: number;
  image: HTMLImageElement;
};

export function viewerImageOptions(id: string, thumbnail: ThumbnailDto | undefined) {
  return queryOptions({
    queryKey: ['viewer-image', id, thumbnail?.type, thumbnail?.version],
    staleTime: Infinity,
    gcTime: 30_000,
    retry: false,
    queryFn: async ({ signal }): Promise<DecodedPhoto> => {
      if (!thumbnail) throw new Error('Photo has no available previews');
      const image = new window.Image();
      image.decoding = 'async';
      const abort = () => image.removeAttribute('src');
      signal.addEventListener('abort', abort, { once: true });
      try {
        image.src = thumbnailUrl(id, thumbnail);
        await image.decode();
        signal.throwIfAborted();
        return {
          id,
          src: image.src,
          width: image.naturalWidth,
          height: image.naturalHeight,
          image,
        };
      } finally {
        signal.removeEventListener('abort', abort);
      }
    },
  });
}
