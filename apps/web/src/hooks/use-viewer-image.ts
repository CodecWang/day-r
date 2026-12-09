import { queryOptions } from '@tanstack/react-query';
import { thumbnailUrl } from '@/lib/api';

export type DecodedPhoto = {
  id: string;
  src: string;
  width: number;
  height: number;
  image: HTMLImageElement;
};

export function viewerImageOptions(id: string) {
  return queryOptions({
    queryKey: ['viewer-image', id],
    staleTime: Infinity,
    gcTime: 30_000,
    retry: false,
    queryFn: async ({ signal }): Promise<DecodedPhoto> => {
      const image = new window.Image();
      image.decoding = 'async';
      const abort = () => image.removeAttribute('src');
      signal.addEventListener('abort', abort, { once: true });
      try {
        image.src = thumbnailUrl(id, 'lg');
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
