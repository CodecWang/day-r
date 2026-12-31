'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { AnimatePresence, useIsPresent, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { AlbumSummaryDto } from '@day-r/dto';

import { BrowseLink } from '../browse-link';
import { IconButton } from '../icon-button';
import { Button } from '../ui/button';
import { morphTransition } from '../ui/morph-origin';
import { AlbumDates, AlbumPreview } from './album-preview';

import styles from '../collection-card.module.css';

function Slide({ album, direction }: { album: AlbumSummaryDto; direction: number }) {
  const present = useIsPresent();
  return (
    <m.div
      data-slot="album-slide"
      className={cn('absolute inset-0 overflow-hidden bg-muted', present && 'z-10')}
      inert={!present}
      custom={direction}
      variants={{
        enter: (sign: number) => ({ x: `${sign * 100}%` }),
        center: { x: '0%', opacity: 1 },
        exit: (sign: number) => ({ x: `${-sign * 22}%`, opacity: 0.55 }),
      }}
      initial="enter"
      animate="center"
      exit="exit"
      transition={{ duration: 0.46, ease: [0.22, 1, 0.36, 1] }}
    >
      <AlbumPreview album={album} variant="lead" />
    </m.div>
  );
}

export function AlbumShowcase({ group, albums }: { group: string; albums: AlbumSummaryDto[] }) {
  const t = useTranslations();
  const reduced = useReducedMotion();
  const current = useAppStore((state) => state.albumSlides[group]);
  const setSlide = useAppStore((state) => state.setAlbumSlide);
  const [{ direction, turn }, setTransition] = useState({ direction: 1, turn: 0 });
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);
  const firstId = albums[0].albumId;
  const index =
    current?.firstId === firstId
      ? Math.max(
          0,
          albums.findIndex((item) => item.albumId === current.albumId),
        )
      : 0;
  const album = albums[index];
  const count = albums.length;
  const move = (step: number) => {
    if (!step) return;
    // A fast wrap can revisit an album while its previous slide is still exiting.
    setTransition((previous) => ({ direction: Math.sign(step), turn: previous.turn + 1 }));
    setSlide(group, albums[(index + step + count) % count].albumId, firstId);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (count < 2 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      move(event.key === 'ArrowRight' ? 1 : -1);
    }
  };
  const arrowClass =
    'glass absolute top-1/2 -translate-y-1/2 motion-safe:transition-opacity fine-hover:opacity-0 group-focus-within:opacity-100 group-hover:opacity-100';
  return (
    <section
      aria-label={t('albumShowcase')}
      data-slot="album-showcase"
      className="group relative col-span-2 row-span-2 row-start-1 min-h-44 min-w-0 overflow-hidden rounded-2xl bg-muted before:block before:aspect-2/1"
    >
      <div className="absolute inset-0 isolate">
        {reduced ? (
          <AlbumPreview key={album.albumId} album={album} variant="lead" />
        ) : (
          <AnimatePresence initial={false} custom={direction}>
            <Slide key={`${album.albumId}:${turn}`} album={album} direction={direction} />
          </AnimatePresence>
        )}
      </div>
      <BrowseLink
        onKeyDown={onKeyDown}
        href={`/albums/${album.albumId}`}
        returnKey={`showcase:${group}:${album.albumId}`}
        draggable={false}
        className={cn(
          styles.link,
          styles.cover,
          'absolute inset-0 rounded-2xl',
          count > 1 && 'touch-pan-y touch-pinch-zoom',
        )}
        onPointerDown={(event) => {
          swipedRef.current = false;
          if (count > 1 && event.isPrimary && event.pointerType !== 'mouse') {
            startRef.current = { x: event.clientX, y: event.clientY };
          }
        }}
        onPointerCancel={() => {
          startRef.current = null;
        }}
        onPointerUp={(event) => {
          const start = startRef.current;
          startRef.current = null;
          if (!start || !event.isPrimary) return;
          const dx = event.clientX - start.x;
          if (Math.abs(dx) >= 36 && Math.abs(dx) > Math.abs(event.clientY - start.y)) {
            swipedRef.current = true;
            move(dx < 0 ? 1 : -1);
          }
        }}
        onClick={(event) => {
          if (swipedRef.current && event.detail) event.preventDefault();
        }}
      >
        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {t('albumShowcase')} · {album.title} · {t('photoCount', { count: album.photosCount })}
          {album.startDate && (
            <>
              {' '}
              · <AlbumDates album={album} />
            </>
          )}
          {count > 1 && ` · ${index + 1} / ${count}`}
        </span>
      </BrowseLink>
      {count > 1 && (
        <>
          <IconButton
            onKeyDown={onKeyDown}
            label={t('previousAlbum')}
            className={cn(arrowClass, 'left-2')}
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </IconButton>
          <IconButton
            onKeyDown={onKeyDown}
            label={t('nextAlbum')}
            className={cn(arrowClass, 'right-2')}
            onClick={() => move(1)}
          >
            <ChevronRight />
          </IconButton>
          <div className="glass absolute top-3 left-1/2 flex -translate-x-1/2 items-center px-1 py-0">
            {count <= 5 ? (
              <div className="relative flex">
                <m.span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 left-0 grid w-6 place-items-center"
                  initial={false}
                  animate={{ x: `${index * 100}%` }}
                  transition={reduced ? { duration: 0 } : morphTransition}
                >
                  <span className="h-1.5 w-3 rounded-full bg-foreground" />
                </m.span>
                {albums.map((item, i) => (
                  <Button
                    key={item.albumId}
                    variant="ghost"
                    size="icon-xs"
                    className="rounded-full"
                    aria-label={t('showAlbum', { title: item.title })}
                    onKeyDown={onKeyDown}
                    aria-pressed={i === index}
                    onClick={() => move(i - index)}
                  >
                    <span className="size-1.5 rounded-full bg-foreground/40" />
                  </Button>
                ))}
              </div>
            ) : (
              <span className="px-2 py-1 text-xs tabular-nums">
                {index + 1} / {count}
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
