'use client';

import { useTimeZone, useTranslations } from 'next-intl';
import { useMemo, useState, useSyncExternalStore } from 'react';

import { elapsedTime, offsetLabel, timestampFormatter } from '@/lib/date-time';

import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

const listeners = new Set<() => void>();
let timer: number | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    timer = window.setInterval(() => listeners.forEach((notify) => notify()), 1000);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.clearInterval(timer);
  };
}

function useTimestamp(value: string) {
  const zone = useTimeZone();
  const format = useMemo(() => timestampFormatter(zone), [zone]);
  return format(new Date(value));
}

export function DateTime({ value }: { value: string }) {
  const { full } = useTimestamp(value);
  return <time dateTime={value}>{full}</time>;
}

export function CaptureTime({
  value,
  local,
  offsetMinutes,
}: {
  value: string;
  local: string;
  offsetMinutes: number | null;
}) {
  const t = useTranslations('time');
  const { offset } = useTimestamp(value);
  const recorded = offsetMinutes === null ? null : offsetLabel(offsetMinutes);
  return (
    <>
      <time dateTime={value}>
        {local.replace('T', ' ')}
        {recorded && recorded !== offset && ` ${recorded}`}
      </time>
      {!recorded && <p className="text-xs text-muted-foreground">{t('inferred')}</p>}
    </>
  );
}

export function RelativeTime({ value }: { value: string }) {
  const t = useTranslations('time');
  const [open, setOpen] = useState(false);
  const { full, offset } = useTimestamp(value);
  const instant = Date.parse(value);
  // Snapshot the minute, not the clock, so only changing labels re-render.
  const minutes = useSyncExternalStore(
    subscribe,
    () => Math.floor((Date.now() - instant) / 60_000),
    () => -1,
  );
  const elapsed = elapsedTime(minutes * 60_000);
  const label =
    elapsed.unit === 'absolute'
      ? full.slice(0, 16)
      : elapsed.unit === 'future'
        ? full
        : elapsed.unit === 'now'
          ? t('now')
          : t(elapsed.unit, { count: elapsed.count });
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="relative rounded-sm tabular-nums focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(event) => {
            event.preventDefault();
            setOpen(true);
          }}
        >
          <time dateTime={value}>{label}</time>
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {full} {offset}
      </TooltipContent>
    </Tooltip>
  );
}
