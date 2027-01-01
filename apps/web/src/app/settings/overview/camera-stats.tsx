import { Camera, ChevronDown } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useContext, useState } from 'react';

import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CardDisclosure } from '@/components/ui/card-disclosure';
import { type getLibraryStats } from '@/lib/api/libraries';
import { cameraSearchHref, SearchFilterContext } from '@/lib/photo-search';
import { cn } from '@/lib/utils';

import { OverviewCard } from './overview-card';

type Cameras = Awaited<ReturnType<typeof getLibraryStats>>['cameras'];

export function CameraStats({ cameras }: { cameras: Cameras }) {
  const t = useTranslations();
  const format = useFormatter();
  const navigation = useContext(SearchFilterContext);
  const [open, setOpen] = useState(false);
  const total = cameras.reduce((sum, camera) => sum + camera.count, 0);
  const rest = cameras.slice(3);

  function row({ make, model, count }: Cameras[number]) {
    const brand = make?.trim();
    const name =
      brand && !model.trim().toLowerCase().startsWith(brand.toLowerCase())
        ? `${brand} ${model.trim()}`
        : model.trim();
    const share = count / total;
    return (
      <div key={model} className="relative flex min-h-11 flex-col justify-center gap-1.5">
        <div className="flex items-baseline justify-between gap-3 text-sm">
          <Link
            href={cameraSearchHref(make, model)}
            prefetch={false}
            onNavigate={navigation?.markSearchEntry}
            aria-label={t('photosWithCamera', { camera: name })}
            className="min-w-0 rounded-sm font-medium wrap-anywhere underline-offset-4 after:absolute after:inset-0 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {name}
          </Link>
          <span className="flex shrink-0 items-baseline gap-2 tabular-nums">
            {format.number(count)}
            <span className="w-14 text-right text-xs text-muted-foreground">
              {format.number(share, { style: 'percent', maximumFractionDigits: 1 })}
            </span>
          </span>
        </div>
        <div
          aria-hidden
          className="h-1.5 rounded-full bg-foreground/80"
          style={{ width: `${share * 100}%` }}
        />
      </div>
    );
  }

  return (
    <OverviewCard aria-labelledby="devices-title">
      <CardHeader>
        <CardTitle>
          <h3 id="devices-title" className="flex items-center gap-2">
            <Camera aria-hidden className="size-4.5 text-muted-foreground" />
            {t('cameraStats.title')}
          </h3>
        </CardTitle>
        <CardDescription>
          {t('cameraStats.summary', { models: cameras.length, count: total })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {cameras.slice(0, 3).map(row)}
        {rest.length > 0 && (
          <>
            <Button
              variant="ghost"
              size="sm"
              className="self-center rounded-full"
              aria-expanded={open}
              aria-controls={open ? 'more-devices' : undefined}
              onClick={() => setOpen(!open)}
            >
              {open ? t('cameraStats.less') : t('cameraStats.more', { count: rest.length })}
              <ChevronDown
                data-icon="inline-end"
                className={cn('motion-safe:transition-transform', open && 'rotate-180')}
              />
            </Button>
            <CardDisclosure id="more-devices" open={open}>
              <div className="flex flex-col gap-2 p-0.5">{rest.map(row)}</div>
            </CardDisclosure>
          </>
        )}
      </CardContent>
    </OverviewCard>
  );
}
