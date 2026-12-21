import { createHash } from 'node:crypto';

import { animationDtoSchema, thumbnailDtoSchema, type PhotoDto } from '@day-r/dto';

export function previewVersion(photoId: string, filePath: string) {
  return createHash('sha256').update(`${photoId}:${filePath}`).digest('hex').slice(0, 16);
}

export function photoPreview(photo: {
  photoId: string;
  Favorites?: { userId: number }[];
  blurHash: string;
  ratio: number;
  timelineAt: Date;
  Thumbnail: {
    type: string;
    size: number;
    width: number;
    height: number;
    format: string;
    filePath: string;
  }[];
}): PhotoDto {
  const animation = photo.Thumbnail.find(
    (entry) => entry.type === 'an' && (entry.format === 'webp' || entry.format === 'gif'),
  );
  const describe = ({
    type,
    size,
    width,
    height,
    format,
    filePath,
  }: (typeof photo.Thumbnail)[number]) => ({
    type,
    size,
    width,
    height,
    format,
    version: previewVersion(photo.photoId, filePath),
  });
  return {
    photoId: photo.photoId,
    ...(photo.Favorites && { favorite: photo.Favorites.length > 0 }),
    blurHash: photo.blurHash,
    ratio: photo.ratio,
    timelineAt: photo.timelineAt.toISOString(),
    thumbnails: photo.Thumbnail.filter(
      (entry) => entry.format === 'avif' && entry.type !== 'an',
    ).map((entry) => thumbnailDtoSchema.parse(describe(entry))),
    ...(animation && { animation: animationDtoSchema.parse(describe(animation)) }),
  };
}
