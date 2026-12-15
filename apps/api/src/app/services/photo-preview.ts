import { createHash } from 'node:crypto';

import { thumbnailDtoSchema, type PhotoDto } from '@day-r/dto';

export function photoPreview(photo: {
  photoId: string;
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
  return {
    photoId: photo.photoId,
    blurHash: photo.blurHash,
    ratio: photo.ratio,
    timelineAt: photo.timelineAt.toISOString(),
    thumbnails: photo.Thumbnail.map((thumbnail) =>
      thumbnailDtoSchema.parse({
        type: thumbnail.type,
        size: thumbnail.size,
        width: thumbnail.width,
        height: thumbnail.height,
        format: thumbnail.format,
        version: createHash('sha256').update(thumbnail.filePath).digest('hex').slice(0, 16),
      }),
    ),
  };
}
