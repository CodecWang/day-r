import { useTranslations } from 'next-intl';
import Image from 'next/image';

export function MapThumbnail({ id }: { id: string }) {
  const t = useTranslations();
  return (
    <Image
      unoptimized
      fill
      sizes="120px"
      className="object-cover"
      alt={t('photoLabel', { id })}
      src={`/api/v1/photos/${encodeURIComponent(id)}/thumbnails?type=sm`}
    />
  );
}
