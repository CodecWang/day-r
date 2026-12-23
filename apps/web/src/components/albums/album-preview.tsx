import { Images, Pin, Star } from 'lucide-react';
import * as m from 'motion/react-m';
import { useLocale, useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import type { AlbumDto, AlbumSummaryDto } from '@day-r/dto';

import { PhotoImage } from '../photo-image';

import styles from '../collection-card.module.css';

export function AlbumDates({ album }: { album: Pick<AlbumDto, 'startDate' | 'endDate'> }) {
  const locale = useLocale();
  if (!album.startDate) return null;
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const start = new Date(album.startDate);
  return album.endDate
    ? formatter.formatRange(start, new Date(album.endDate))
    : formatter.format(start);
}

function LeadCaption({ children }: { children: React.ReactNode }) {
  return (
    <m.div
      className="flex min-w-0 flex-col gap-0.5"
      variants={{
        enter: { opacity: 0, y: 8 },
        center: {
          opacity: 1,
          y: 0,
          transition: {
            delay: 0.09,
            duration: 0.32,
            ease: [0.22, 1, 0.36, 1],
          },
        },
        exit: { opacity: 0, y: -4, transition: { duration: 0.14 } },
      }}
    >
      {children}
    </m.div>
  );
}

export function AlbumPreview({
  album,
  variant = 'regular',
}: {
  album: Omit<AlbumSummaryDto, 'createdAt'>;
  variant?: 'regular' | 'lead' | 'featured' | 'picker';
}) {
  const t = useTranslations();
  const featured = variant === 'featured' || variant === 'lead';
  const Title = variant === 'picker' || featured ? 'span' : 'h3';
  const caption = (
    <>
      <Title
        className={cn('truncate', featured ? 'text-base font-semibold' : 'text-sm font-medium')}
      >
        {album.title}
      </Title>
      <p
        className={cn(
          'text-xs',
          featured && album.cover ? 'text-white/90' : 'text-muted-foreground',
        )}
      >
        {t('photoCount', { count: album.photosCount })}
        {album.temporary && ` · ${t('temporaryAlbum')}`}
        {variant === 'lead' && album.startDate && (
          <span className="block">
            <AlbumDates album={album} />
          </span>
        )}
      </p>
    </>
  );
  return (
    <>
      <div
        className={cn(
          'relative overflow-hidden bg-muted',
          (variant === 'regular' || variant === 'featured') && styles.cover,
          variant !== 'lead' && 'rounded-2xl',
          variant === 'lead' ? 'h-full' : featured ? 'aspect-8/5' : 'aspect-square',
        )}
      >
        {album.cover ? (
          <PhotoImage
            id={album.cover.photoId}
            hash={album.cover.blurHash}
            thumbnails={album.cover.thumbnails}
          />
        ) : (
          <div
            className={cn(
              'flex h-full items-center justify-center',
              featured && 'pb-14',
              variant === 'lead' && 'pt-10',
            )}
          >
            <Images className="size-8 text-muted-foreground/30" />
          </div>
        )}
        {album.pinned && !featured && (
          <span className="glass absolute bottom-2 left-2 p-1.5" aria-label={t('pinned')}>
            <Pin className="size-3" />
          </span>
        )}
        {album.featured && !featured && (
          <span className="glass absolute right-2 bottom-2 p-1.5" title={t('featuredAlbum')}>
            <Star className="size-3 fill-current" />
          </span>
        )}
      </div>
      <div
        aria-hidden={variant === 'lead' || undefined}
        className={cn(
          'flex flex-col',
          featured
            ? 'pointer-events-none absolute inset-x-0 bottom-0 gap-0.5 px-4 pb-3'
            : variant === 'picker'
              ? 'gap-1 px-1 py-2 sm:px-2'
              : 'gap-0.5 px-1 pt-1.5 pb-1',
          variant === 'featured' && 'rounded-b-2xl',
          featured &&
            album.cover &&
            'bg-linear-to-t from-black/85 via-black/65 to-transparent pt-12 text-white',
        )}
      >
        {variant === 'lead' ? <LeadCaption>{caption}</LeadCaption> : caption}
      </div>
    </>
  );
}
