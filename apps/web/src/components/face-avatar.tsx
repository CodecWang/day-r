import { UserRound } from 'lucide-react';
import { useState } from 'react';

import { cn } from '@/lib/utils';
import type { FaceDto } from '@day-r/dto';

export function FaceAvatar({ face, className }: { face: FaceDto; className?: string }) {
  const [ratio, setRatio] = useState<number>();
  const [fallbackPhoto, setFallbackPhoto] = useState<string>();
  const { x, y, width, height, photoId } = face;
  // Use one scale for both axes, preserving the original photo's aspect ratio.
  const size = Math.min(1, ratio ?? 1, Math.max(width * (ratio ?? 1), height) * 1.35);
  const w = (ratio ?? 1) / size;
  const h = 1 / size;
  const offset = (center: number, scale: number) =>
    `${Math.min(0, Math.max(1 - scale, 0.5 - center * scale)) * 100}%`;
  return (
    <span
      className={cn(
        'relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-muted',
        className,
      )}
      aria-hidden
    >
      {!ratio && <UserRound />}
      {size > 0 && (
        // eslint-disable-next-line @next/next/no-img-element -- Crop the existing thumbnail, not a second optimized image.
        <img
          alt=""
          src={`/api/v1/photos/${encodeURIComponent(photoId)}/thumbnails?type=${fallbackPhoto === photoId ? 'sm' : 'md'}`}
          loading="lazy"
          className="absolute max-w-none"
          style={{
            visibility: ratio ? 'visible' : 'hidden',
            width: `${w * 100}%`,
            left: offset(x + width / 2, w),
            top: offset(y + height / 2, h),
          }}
          onLoad={({ currentTarget }) =>
            setRatio(currentTarget.naturalWidth / currentTarget.naturalHeight)
          }
          onError={() => {
            setRatio(undefined);
            setFallbackPhoto(photoId);
          }}
        />
      )}
    </span>
  );
}
