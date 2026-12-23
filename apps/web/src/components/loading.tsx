'use client';

import type { LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';

import { ALBUM_PICKER_PHOTO_SIZE, useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
import { Spinner } from './ui/spinner';

import styles from './loading.module.css';

export function useLoadingDelay(delay = 200) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timeout = setTimeout(() => setVisible(true), delay);
    return () => clearTimeout(timeout);
  }, [delay]);
  return visible;
}

function ActionLoading({ icon: Icon, children }: { icon?: LucideIcon; children?: ReactNode }) {
  const visible = useLoadingDelay(150);
  if (Icon)
    return (
      <>
        {visible ? <Spinner /> : <Icon data-icon="inline-start" />}
        {children}
      </>
    );
  if (!visible) return children;
  return (
    <span className="relative inline-flex w-full items-center justify-center">
      <span className="w-full opacity-0">{children}</span>
      <span className="absolute">
        <Spinner />
      </span>
    </span>
  );
}

export function ActionButton({
  busy,
  disabled,
  children,
  icon: Icon,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'asChild'> & { busy: boolean; icon?: LucideIcon }) {
  return (
    <Button {...props} disabled={disabled || busy} aria-busy={busy}>
      {busy ? (
        <ActionLoading icon={Icon}>{children}</ActionLoading>
      ) : (
        <>
          {Icon && <Icon data-icon="inline-start" />}
          {children}
        </>
      )}
    </Button>
  );
}

export function ActionIcon({ busy, icon: Icon }: { busy: boolean; icon: LucideIcon }) {
  return busy ? <ActionLoading icon={Icon} /> : <Icon />;
}

export function InlineLoading({ compact = false }: { compact?: boolean }) {
  const t = useTranslations();
  const visible = useLoadingDelay();
  const Tag = compact ? 'span' : 'output';
  return (
    <Tag
      data-slot="inline-loading"
      className={cn(
        'items-center justify-center text-muted-foreground',
        compact ? 'inline-flex h-5 w-4 align-middle' : 'flex w-full py-3',
        !visible && 'invisible',
      )}
    >
      {visible && (
        <>
          <Spinner />
          <span className="sr-only">{t('loading')}</span>
        </>
      )}
    </Tag>
  );
}

function Group({ children, className }: { children: ReactNode; className?: string }) {
  const t = useTranslations();
  const visible = useLoadingDelay();
  return (
    <div
      data-slot="loading-skeleton"
      className={cn(visible ? styles.skeleton : 'invisible', className)}
    >
      {visible && <output className="sr-only">{t('loading')}</output>}
      {children}
    </div>
  );
}

const tiles = Array.from({ length: 24 }, (_, index) => index);

export function PhotoGridSkeleton({
  picker = false,
  fixedSquareSize,
}: {
  picker?: boolean;
  fixedSquareSize?: number;
}) {
  const arrangement = useAppStore((state) => (fixedSquareSize ? 'square' : state.arrangement));
  const photoSize = useAppStore(
    (state) => fixedSquareSize ?? (picker ? ALBUM_PICKER_PHOTO_SIZE : state.photoSize),
  );
  const photoSpacing = useAppStore((state) => state.photoSpacing);
  const photoRadius = useAppStore((state) => state.photoRadius);
  const timeline = useAppStore((state) => state.timeline);
  const square = arrangement === 'square' || arrangement === 'grid';
  return (
    <Group className="@container">
      {!fixedSquareSize && (picker || timeline !== 'none') && (
        <div className="flex h-12 items-center px-4">
          <Skeleton className="h-4 w-28" />
        </div>
      )}
      <div
        className={cn(
          'max-h-dvh overflow-hidden',
          arrangement === 'rows' ? 'flex flex-wrap' : square && 'grid',
        )}
        style={{
          gap: photoSpacing,
          ...(square
            ? {
                gridTemplateColumns: `repeat(auto-fill, minmax(min(${photoSize}px, calc((100% - ${photoSpacing}px) / 2)), 1fr))`,
              }
            : arrangement !== 'rows' && {
                columnWidth: `min(${photoSize}px, calc((100cqw - ${photoSpacing}px) / 2))`,
              }),
        }}
      >
        {tiles.map((i) => {
          const ratio = [1.5, 1, 1.25, 0.8][i % 4];
          return (
            <Skeleton
              key={i}
              className="break-inside-avoid"
              style={{
                borderRadius: photoRadius,
                ...(arrangement === 'rows'
                  ? {
                      flex: `1 1 min(${photoSize * ratio}px, 44%)`,
                      height: `min(${photoSize}px, 38cqw)`,
                    }
                  : { aspectRatio: square ? 1 : ratio, marginBottom: square ? 0 : photoSpacing }),
              }}
            />
          );
        })}
      </div>
    </Group>
  );
}

export const albumPickerGrid = 'grid grid-cols-2 gap-3 p-1 @2xs:grid-cols-3';

export function AlbumGridSkeleton({
  grouped,
  picker = false,
}: {
  grouped: boolean;
  picker?: boolean;
}) {
  return (
    <Group className={picker ? '@container max-h-[60dvh] overflow-hidden' : undefined}>
      {grouped && <Skeleton className="mt-3 mb-7 h-5 w-32" />}
      <div
        className={
          picker
            ? albumPickerGrid
            : 'grid max-h-dvh grid-cols-[repeat(auto-fill,minmax(6.625rem,1fr))] gap-3 overflow-hidden sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]'
        }
      >
        {tiles.slice(0, picker ? 3 : 16).map((i) =>
          !picker && i === 0 ? (
            <Skeleton
              key={i}
              className="col-span-2 row-span-2 min-h-44 rounded-2xl before:block before:aspect-2/1"
            />
          ) : (
            <div key={i} className={cn('flex flex-col gap-2', picker && '@max-2xs:last:hidden')}>
              <Skeleton className="aspect-square rounded-2xl" />
              <Skeleton className={cn('h-4 w-2/3', picker && 'mt-1')} />
              <Skeleton className={cn('h-3 w-1/3', picker && 'mb-2')} />
            </div>
          ),
        )}
      </div>
    </Group>
  );
}

export function PeopleSkeleton({ expanded = false }: { expanded?: boolean }) {
  return (
    <Group>
      <div
        className={cn(
          'gap-3 overflow-hidden p-1 sm:gap-x-5',
          expanded
            ? 'grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]'
            : 'flex',
        )}
      >
        {tiles.slice(0, expanded ? 16 : 8).map((i) => (
          <div key={i} className="flex w-24 shrink-0 flex-col items-center gap-2">
            <Skeleton className="size-20 rounded-full sm:size-24" />
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-3 w-10" />
          </div>
        ))}
      </div>
    </Group>
  );
}

export function SectionSkeleton({
  variant = 'card',
}: {
  variant?: 'card' | 'text' | 'list' | 'count';
}) {
  return (
    <Group>
      {variant === 'list' ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex h-9 items-center gap-3">
              <Skeleton className="size-5" />
              <Skeleton className={cn('h-4', i % 2 ? 'w-1/3' : 'w-1/2')} />
            </div>
          ))}
        </div>
      ) : variant === 'card' ? (
        <div className="flex flex-col gap-3 py-1">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ) : (
        <Skeleton className={variant === 'count' ? 'h-9 w-20' : 'h-5 w-2/3'} />
      )}
    </Group>
  );
}
