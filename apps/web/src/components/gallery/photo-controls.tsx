'use client';

import {
  Columns3,
  Grid2X2,
  LayoutGrid,
  LayoutDashboard,
  RotateCcw,
  SlidersHorizontal,
  ArrowDownWideNarrow,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { useButtonShortcut, useShortcut } from '@/hooks/use-shortcut';
import { galleryDefaults, sortDefaults, useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import { SelectField } from '../form-controls';
import { IconButton } from '../icon-button';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';
import { Slider } from '../ui/slider';

const timelineKeys = { none: 'a', day: 'd', month: 'm', year: 'y' };
const timelines = ['none', 'day', 'month', 'year'] as const;

export function TimelineToggle() {
  const t = useTranslations();
  const visible = useAppStore((state) => state.showDateGrouping);
  const timeline = useAppStore((state) => state.timeline);
  const setPreferences = useAppStore((state) => state.setPreferences);
  const grouping = useShortcut('gallery', Object.values(timelineKeys).join(' '), (key) => {
    const value = timelines.find((item) => timelineKeys[item] === key);
    if (!value) return false;
    setPreferences({ timeline: value });
    return true;
  });
  if (!visible) return null;
  return (
    <fieldset
      className="glass flex items-center gap-1 bar-controls p-0.75"
      aria-label={t('timeline')}
    >
      {timelines.map((value) => (
        <Button
          key={value}
          aria-keyshortcuts={grouping['aria-keyshortcuts'] ? timelineKeys[value] : undefined}
          variant="ghost"
          className="rounded-full font-normal"
          aria-pressed={timeline === value}
          onClick={() => setPreferences({ timeline: value })}
        >
          {t(value === 'none' ? 'allPhotos' : value)}
        </Button>
      ))}
    </fieldset>
  );
}

function RangeField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-sm">
        <span>{label}</span>
        <output className="text-xs text-muted-foreground tabular-nums">{value}px</output>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={([next]) => onChange(next)}
      />
    </div>
  );
}

export function PhotoLayoutDialog({ disabled = false }: { disabled?: boolean }) {
  const shortcut = useButtonShortcut('gallery', 'l');
  const t = useTranslations();
  const arrangement = useAppStore((state) => state.arrangement);
  const previousArrangement = useAppStore((state) => state.previousArrangement);
  const photoSize = useAppStore((state) => state.photoSize);
  const photoSpacing = useAppStore((state) => state.photoSpacing);
  const photoRadius = useAppStore((state) => state.photoRadius);
  const setPreferences = useAppStore((state) => state.setPreferences);
  useShortcut(
    'gallery',
    'g',
    () => {
      setPreferences({ arrangement: arrangement === 'square' ? previousArrangement : 'square' });
      return true;
    },
    () => !disabled,
  );
  const changed =
    arrangement !== galleryDefaults.arrangement ||
    photoSize !== galleryDefaults.photoSize ||
    photoSpacing !== galleryDefaults.photoSpacing ||
    photoRadius !== galleryDefaults.photoRadius;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <IconButton label={t('layout')} disabled={disabled} {...shortcut}>
          <SlidersHorizontal />
        </IconButton>
      </DialogTrigger>
      <DialogContent morphFrom="toolbar" alignToolbar className="gap-0 p-0">
        <div className="space-y-7 p-6">
          <DialogHeader>
            <DialogTitle>{t('layout')}</DialogTitle>
            <DialogDescription>{t('layoutHint')}</DialogDescription>
          </DialogHeader>
          <fieldset className="grid grid-cols-3 gap-2" aria-label={t('layout')}>
            {(
              [
                ['rows', Columns3],
                ['columns', Columns3],
                ['masonry', LayoutDashboard],
                ['grid', Grid2X2],
                ['square', LayoutGrid],
              ] as const
            ).map(([value, Icon]) => (
              <Button
                key={value}
                variant="choice"
                className="h-16 min-w-0 flex-col gap-2 rounded-2xl px-2 font-normal"
                aria-pressed={arrangement === value}
                onClick={() => setPreferences({ arrangement: value })}
              >
                <Icon className={cn('size-5', value === 'rows' && 'rotate-90')} />
                {t(value === 'rows' ? 'justified' : value)}
              </Button>
            ))}
          </fieldset>
          <RangeField
            label={t('photoRadius')}
            value={photoRadius}
            min={0}
            max={48}
            step={4}
            onChange={(value) => setPreferences({ photoRadius: value })}
          />
          <RangeField
            label={t('photoSpacing')}
            value={photoSpacing}
            min={0}
            max={24}
            onChange={(value) => setPreferences({ photoSpacing: value })}
          />
          <RangeField
            label={t('photoSize')}
            value={photoSize}
            min={100}
            max={600}
            step={20}
            onChange={(value) => setPreferences({ photoSize: value })}
          />

          {changed && (
            <Button
              variant="ghost"
              className="w-full rounded-full"
              onClick={() => setPreferences(galleryDefaults)}
            >
              <RotateCcw data-icon="inline-start" />
              {t('resetLayout')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PhotoSortDialog({ disabled = false }: { disabled?: boolean }) {
  const shortcut = useButtonShortcut('gallery', 's');
  const t = useTranslations();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <IconButton label={t('sortAndGroup')} disabled={disabled} {...shortcut}>
          <ArrowDownWideNarrow />
        </IconButton>
      </DialogTrigger>
      <DialogContent morphFrom="toolbar" alignToolbar className="content-start gap-8">
        <DialogHeader>
          <DialogTitle>{t('sortAndGroup')}</DialogTitle>
          <DialogDescription>{t('sortAndGroupHint')}</DialogDescription>
        </DialogHeader>
        <PhotoSortControls />
      </DialogContent>
    </Dialog>
  );
}

function PhotoSortControls() {
  const t = useTranslations();
  const timeline = useAppStore((state) => state.timeline);
  const orderBy = useAppStore((state) => state.orderBy);
  const order = useAppStore((state) => state.order);
  const setPreferences = useAppStore((state) => state.setPreferences);
  const changed =
    timeline !== sortDefaults.timeline ||
    orderBy !== sortDefaults.orderBy ||
    order !== sortDefaults.order;
  return (
    <div className="flex flex-col gap-4">
      <SelectField
        label={t('orderBy')}
        value={orderBy}
        options={(['timelineAt', 'createdAt'] as const).map((value) => ({
          value,
          label: t(value),
        }))}
        onValueChange={(value) => {
          if (value === 'timelineAt' || value === 'createdAt') setPreferences({ orderBy: value });
        }}
      />
      <SelectField
        label={t('order')}
        value={order}
        options={(['desc', 'asc'] as const).map((value) => ({ value, label: t(value) }))}
        onValueChange={(value) => {
          if (value === 'desc' || value === 'asc') setPreferences({ order: value });
        }}
      />
      <SelectField
        label={t('timeline')}
        value={timeline}
        options={timelines.map((value) => ({
          value,
          label: t(value === 'none' ? 'all' : value),
        }))}
        onValueChange={(value) => {
          if (value === 'none' || value === 'day' || value === 'month' || value === 'year')
            setPreferences({ timeline: value });
        }}
      />
      {changed && (
        <Button
          variant="ghost"
          className="rounded-full"
          onClick={() => setPreferences(sortDefaults)}
        >
          <RotateCcw data-icon="inline-start" />
          {t('resetSortAndGroup')}
        </Button>
      )}
    </div>
  );
}
