'use client';

import { ListFilter, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useId, type RefObject } from 'react';

import { usePhotoFilterOptions } from '@/hooks/use-library';
import type { usePhotoFilters } from '@/hooks/use-photo-filters';
import { useButtonShortcut, useShortcut } from '@/hooks/use-shortcut';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import { IconButton } from '../icon-button';
import { InlineLoading } from '../loading';
import { ResponsiveSidePanel } from '../responsive-side-panel';
import { Button } from '../ui/button';

const FilterFields = dynamic(() => import('./photo-filter-fields'), {
  loading: () => <InlineLoading compact />,
});

export function usePhotoFilterControls({
  open,
  count,
  onToggle,
  reset,
}: {
  open: boolean;
  count: number;
  onToggle: () => void;
  reset: () => void;
}) {
  const t = useTranslations();
  const filterId = useId();
  const { ref: filterTriggerRef, ...shortcut } = useButtonShortcut('gallery', 'f');
  const resetShortcut = useShortcut(
    'gallery',
    'r',
    () => {
      reset();
      return true;
    },
    () => count > 0,
  );
  const filterButton = (
    <IconButton
      ref={filterTriggerRef}
      {...shortcut}
      label={count ? t('photoFilters.active', { count }) : t('filter')}
      variant={open ? 'secondary' : 'ghost'}
      className={cn(count > 0 && 'w-auto gap-2 px-3')}
      aria-pressed={open}
      aria-expanded={open}
      aria-controls={open ? filterId : undefined}
      onClick={onToggle}
    >
      <ListFilter />
      {count > 0 && (
        <span className="text-xs tabular-nums" aria-hidden="true">
          {count}
        </span>
      )}
    </IconButton>
  );
  return { filterButton, filterId, filterTriggerRef, resetShortcut };
}

export function PhotoFilterPanel({
  children,
  albumId,
  open,
  desktop,
  onClose,
  trigger,
  id,
  state,
  total,
  failed,
}: {
  children?: React.ReactNode;
  albumId?: string;
  open: boolean;
  desktop: boolean;
  onClose: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
  id: string;
  state: ReturnType<typeof usePhotoFilters>;
  total?: number;
  failed: boolean;
}) {
  const t = useTranslations();
  const options = usePhotoFilterOptions(albumId, open);
  const viewerActive = useAppStore((store) => store.viewerActive);
  return (
    <ResponsiveSidePanel
      open={open}
      desktop={desktop}
      onClose={onClose}
      trigger={trigger}
      id={id}
      title={t('filter')}
      description={t('photoFilters.hint')}
      inactive={viewerActive}
      slot="photo-filter-panel"
      status={
        <output aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
          {state.errors.length ? (
            t('photoFilters.invalidHint')
          ) : failed ? (
            t('error')
          ) : total === undefined ? (
            <InlineLoading compact />
          ) : (
            t('photoFilters.matches', { count: total })
          )}
        </output>
      }
      footer={
        state.count > 0 && (
          <Button variant="ghost" className="w-full rounded-full" onClick={state.reset}>
            <RotateCcw data-icon="inline-start" />
            {t('photoFilters.resetAll')}
          </Button>
        )
      }
    >
      {children}
      <FilterFields state={state} id={id} options={options} albumId={albumId} />
    </ResponsiveSidePanel>
  );
}
