import type { ThumbnailDto } from '@day-r/dto';

export type PreviewBounds = { width: number; height: number; dpr: number };

export function selectPreview(
  thumbnails: readonly ThumbnailDto[],
  { width, height, dpr }: PreviewBounds,
  fit: 'cover' | 'contain',
) {
  const sorted = [...thumbnails].sort((a, b) => a.width * a.height - b.width * b.height);
  return (
    sorted.find((thumbnail) => {
      const scale = (fit === 'cover' ? Math.max : Math.min)(
        width / thumbnail.width,
        height / thumbnail.height,
      );
      return scale * dpr <= 1;
    }) ?? sorted.at(-1)
  );
}
