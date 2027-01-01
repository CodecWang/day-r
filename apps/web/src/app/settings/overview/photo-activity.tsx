import { useQuery } from '@tanstack/react-query';
import { useFormatter, useNow, useTimeZone, useTranslations } from 'next-intl';
import { useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { SectionSkeleton } from '@/components/loading';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getPhotoActivity } from '@/lib/api/libraries';
import { cn } from '@/lib/utils';

import { OverviewCard } from './overview-card';

const shades = [
  'bg-muted',
  'bg-foreground/25',
  'bg-foreground/45',
  'bg-foreground/70',
  'bg-foreground',
];
const steps: Partial<Record<string, number>> = {
  ArrowLeft: -7,
  ArrowRight: 7,
  ArrowUp: -1,
  ArrowDown: 1,
};

export function PhotoActivity() {
  const t = useTranslations();
  const now = useNow({ updateInterval: 60000 });
  const timeZone = useTimeZone();
  const end = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(now);
  const activity = useQuery({
    queryKey: ['photos', 'activity', end],
    queryFn: ({ signal }) => getPhotoActivity(end, signal),
  });

  return (
    <OverviewCard aria-labelledby="activity-title">
      <CardHeader>
        <CardTitle>
          <h3 id="activity-title">{t('activity.title')}</h3>
        </CardTitle>
        <CardDescription>{t('activity.scope')}</CardDescription>
      </CardHeader>
      <CardContent>
        {activity.isPending && <SectionSkeleton />}
        <ErrorNotice error={activity.error} retry={activity.refetch} />
        {activity.data && (
          <div className="flex flex-col gap-4">
            <p className="text-sm font-medium tabular-nums">
              {t('activity.summary', {
                days: activity.data.length,
                photos: activity.data.reduce((sum, day) => sum + day.count, 0),
              })}
            </p>
            {activity.data.length > 0 ? (
              <CalendarGrid key={end} end={end} entries={activity.data} />
            ) : (
              <CardDescription>{t('activity.empty')}</CardDescription>
            )}
          </div>
        )}
      </CardContent>
    </OverviewCard>
  );
}

function CalendarGrid({
  end,
  entries,
}: {
  end: string;
  entries: Awaited<ReturnType<typeof getPhotoActivity>>;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const counts = new Map(entries.map(({ day, count }) => [day, count]));
  const maximum = Math.max(...counts.values());
  const [selected, setSelected] = useState(364);
  // Calendar dates, not instants: stepping in UTC avoids gaps at DST boundaries.
  const days = Array.from({ length: 365 }, (_, index) => {
    const date = new Date(Date.parse(end) + (index - 364) * 86_400_000);
    const day = date.toISOString().slice(0, 10);
    const count = counts.get(day) ?? 0;
    const level = count ? Math.ceil((4 * Math.log1p(count)) / Math.log1p(maximum)) : 0;
    return { date, day, count, level };
  });
  const startRow = (days[0].date.getUTCDay() + 6) % 7;
  const label = ({ date, count }: (typeof days)[number]) =>
    `${format.dateTime(date, { dateStyle: 'medium', timeZone: 'UTC' })} · ${t('photoCount', { count })}`;

  return (
    <>
      <div dir="rtl" className="overflow-x-auto pb-2">
        <div
          dir="ltr"
          className="grid min-w-176 grid-cols-[auto_repeat(53,minmax(0,1fr))] gap-1 p-0.5 pointer-coarse:min-w-384"
        >
          {[0, 2, 4, 6].map((row) => (
            <span
              key={row}
              className="col-start-1 self-center pr-1 text-xs leading-none text-muted-foreground"
              style={{ gridRowStart: row + 2 }}
            >
              {format.dateTime(days[(row + 7 - startRow) % 7].date, {
                weekday: 'short',
                timeZone: 'UTC',
              })}
            </span>
          ))}
          {days.map(({ date, day }, index) =>
            date.getUTCDate() === 1 && index < 350 ? (
              <span
                key={day}
                className="col-span-3 row-start-1 text-xs text-muted-foreground"
                style={{ gridColumnStart: Math.floor((index + startRow) / 7) + 2 }}
              >
                {format.dateTime(date, { month: 'short', timeZone: 'UTC' })}
              </span>
            ) : null,
          )}
          {days.map((item, index) => (
            <button
              type="button"
              key={item.day}
              tabIndex={index === selected ? 0 : -1}
              aria-label={label(item)}
              title={label(item)}
              aria-pressed={index === selected}
              className={cn(
                'aspect-square rounded-xs hover:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:ring-1 aria-pressed:ring-foreground',
                shades[item.level],
              )}
              style={{
                gridRowStart: 2 + ((index + startRow) % 7),
                gridColumnStart: 2 + Math.floor((index + startRow) / 7),
              }}
              onClick={() => setSelected(index)}
              onFocus={() => setSelected(index)}
              onKeyDown={(event) => {
                const step = steps[event.key];
                if (!step) return;
                event.preventDefault();
                event.currentTarget.parentElement
                  ?.querySelectorAll('button')
                  [index + step]?.focus();
              }}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <output>{label(days[selected])}</output>
        <div className="flex items-center gap-1">
          {t('activity.less')}
          {shades.map((shade) => (
            <span key={shade} className={cn('size-3 rounded-xs', shade)} />
          ))}
          {t('activity.more')}
        </div>
      </div>
    </>
  );
}
