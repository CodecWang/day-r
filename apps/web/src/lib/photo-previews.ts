import type { ThumbnailDto } from '@day-r/dto';

export type PreviewBounds = { width: number; height: number; dpr: number };

export function selectedPreviewRadius(radius: number, scale: number) {
  return Math.max(6, radius * scale);
}

export function selectPreview(
  thumbnails: readonly ThumbnailDto[],
  { width, height, dpr }: PreviewBounds,
  fit: 'cover' | 'contain' | 'largest',
) {
  const sorted = [...thumbnails].sort((a, b) => a.width * a.height - b.width * b.height);
  if (fit === 'largest') return sorted.at(-1);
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
