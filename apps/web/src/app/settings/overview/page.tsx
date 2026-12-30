'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import {
  BookImage,
  ChevronRight,
  CircleCheck,
  HardDrive,
  Heart,
  HeartPulse,
  Images,
  RefreshCw,
  TriangleAlert,
  UsersRound,
} from 'lucide-react';
import { useFormatter, useTimeZone, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { BrowseLink } from '@/components/browse-link';
import { ErrorNotice } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Button } from '@/components/ui/button';
import { CardDescription } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { api, request } from '@/lib/api';
import { formatFileSize } from '@/lib/file-size';
import { resourceStorageSchema } from '@day-r/dto';

import { useSettingsAnchor, useSettingsHash } from '../use-settings-anchor';
import { CameraStats } from './camera-stats';
import { ExpandableOverviewCard } from './overview-card';
import { PhotoActivity } from './photo-activity';

function StorageChart({ bytes, previews }: { bytes: number; previews: number }) {
  const t = useTranslations('storageUsage');
  const format = useFormatter();
  const total = bytes + previews;
  const parts = [
    [t('originals'), bytes],
    [t('libraryLogicalBytes'), previews],
  ] as const;
  return (
    <div className="@container">
      <div className="flex flex-col items-center gap-4 @xs:flex-row @xs:gap-6">
        <div className="relative grid size-32 shrink-0 place-items-center">
          <svg
            aria-hidden
            viewBox="0 0 100 100"
            className="absolute inset-0 size-full -rotate-90 fill-none stroke-current"
            strokeWidth="9"
          >
            <circle cx="50" cy="50" r="45" className="opacity-25" />
            {total > 0 && (
              <circle
                cx="50"
                cy="50"
                r="45"
                pathLength="100"
                strokeDasharray={`${(100 * bytes) / total} 100`}
              />
            )}
          </svg>
          <div className="flex max-w-24 flex-col gap-0.5 text-center">
            <span className="text-base font-semibold wrap-anywhere tabular-nums">
              {formatFileSize(total, format)}
            </span>
            <span className="text-xs text-muted-foreground">{t('estimate')}</span>
          </div>
        </div>
        <dl className="grid w-full min-w-0 grid-cols-2 gap-4 text-sm tabular-nums @xs:grid-cols-1">
          {parts.map(([label, bytes], index) => (
            <div key={label} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <dt className="flex w-full items-center gap-2 text-muted-foreground">
                <span
                  aria-hidden
                  className={
                    index === 0
                      ? 'size-2.5 shrink-0 rounded-full bg-foreground'
                      : 'size-2.5 shrink-0 rounded-full bg-foreground/25'
                  }
                />
                {label}
              </dt>
              <dd className="font-semibold wrap-anywhere">{formatFileSize(bytes, format)}</dd>
              {total > 0 && (
                <dd className="text-muted-foreground">
                  {format.number(bytes / total, { style: 'percent', maximumFractionDigits: 1 })}
                </dd>
              )}
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function StorageSummary({
  originals,
}: {
  originals: UseQueryResult<Awaited<ReturnType<typeof api.storageSummary>>>;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const fromMap = useSettingsHash('map-storage');
  const [expanded, setExpanded] = useState<boolean>();
  const storageOpen = expanded ?? fromMap;
  const [healthOpen, setHealthOpen] = useState(false);
  const resources = useQuery({
    queryKey: ['storage-resources'],
    queryFn: ({ signal }) => request('/storage/resources', resourceStorageSchema, { signal }),
    enabled: storageOpen,
    staleTime: 0,
  });
  const stats = originals.data;
  const shared = resources.data;
  useSettingsAnchor(
    'map-storage',
    fromMap && expanded === undefined && !originals.isPending && !resources.isPending,
  );
  const size = (bytes: number) => formatFileSize(bytes, format);
  const pending = originals.isPending && <SectionSkeleton variant="count" />;
  return (
    <>
      <ErrorNotice error={originals.error} retry={originals.refetch} busy={originals.isFetching} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-4">
        {/* Mount deep links already expanded so the anchor isn't clipped mid-animation. */}
        <ExpandableOverviewCard
          key={fromMap ? 'map-storage' : 'storage'}
          id="storage"
          icon={HardDrive}
          title={t('storageUsage.title')}
          open={storageOpen}
          onToggle={() => setExpanded(!storageOpen)}
          summary={
            stats ? (
              <StorageChart bytes={stats.bytes} previews={stats.previews.libraryLogicalBytes} />
            ) : (
              pending
            )
          }
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-medium">{t('storageUsage.library')}</h4>
            <ActionButton
              variant="ghost"
              size="sm"
              icon={RefreshCw}
              className="rounded-full"
              busy={originals.isFetching || resources.isFetching}
              onClick={() => {
                void originals.refetch();
                void resources.refetch();
              }}
            >
              {t('refresh')}
            </ActionButton>
          </div>
          {stats && (
            <>
              <dl className="flex justify-between gap-3 text-sm">
                <dt className="text-muted-foreground">{t('duplicateFiles.files')}</dt>
                <dd className="tabular-nums">{format.number(stats.files)}</dd>
              </dl>
              <CardDescription>{t('storageUsage.libraryScope')}</CardDescription>
              <Separator />
              <section className="flex flex-col gap-3">
                <h4 className="font-medium">{t('storageUsage.previews')}</h4>
                <p className="text-sm text-muted-foreground">{t('storageUsage.previewScope')}</p>
                <dl className="flex flex-col gap-2 text-sm">
                  {(['installationIndexedBytes', 'installationSavedBytes'] as const).map((key) =>
                    key === 'installationSavedBytes' && !stats.previews[key] ? null : (
                      <div key={key} className="flex items-baseline justify-between gap-3">
                        <dt className="wrap-anywhere text-muted-foreground">
                          {t(`storageUsage.${key}`)}
                        </dt>
                        <dd className="shrink-0 tabular-nums">{size(stats.previews[key])}</dd>
                      </div>
                    ),
                  )}
                </dl>
              </section>
            </>
          )}
          <Separator />
          <h4 id="map-storage" className="scroll-mt-20 font-medium">
            {t('storageUsage.shared')}
          </h4>
          {resources.isPending && <SectionSkeleton variant="count" />}
          <ErrorNotice
            error={resources.error}
            retry={resources.refetch}
            busy={resources.isFetching}
          />
          {shared && (
            <div className="grid gap-6">
              {[
                {
                  title: t('aiModels'),
                  total: Object.values(shared.models).reduce((sum, bytes) => sum + bytes, 0),
                  href: '/settings/people',
                  action: t('storageUsage.manageModels'),
                  rows: [
                    [t('storageUsage.detector'), shared.models.detector],
                    [t('recognition.standard'), shared.models.standard],
                    [t('recognition.light'), shared.models.light],
                    ['Chinese-CLIP RN50', shared.models.semantic],
                  ] as const,
                },
                {
                  title: t('mapSettings.packages'),
                  total: shared.maps.tiles + shared.maps.boundaries,
                  href: '/settings/map#map-packages',
                  action: t('storageUsage.manageMaps'),
                  rows: [
                    [t('mapSettings.tiles'), shared.maps.tiles],
                    [t('mapSettings.boundaries'), shared.maps.boundaries],
                    [t('storageUsage.free'), shared.maps.freeBytes],
                  ] as const,
                },
              ].map(({ title, total, href, action, rows }) => (
                <section key={href} className="flex min-w-0 flex-col gap-3">
                  <h5 className="flex justify-between gap-3 text-sm font-medium">
                    {title}
                    <span className="shrink-0 tabular-nums">{size(total)}</span>
                  </h5>
                  <dl className="flex flex-col gap-2 text-sm">
                    {rows.map(([name, bytes]) => (
                      <div key={name} className="flex items-baseline justify-between gap-3">
                        <dt className="wrap-anywhere text-muted-foreground">{name}</dt>
                        <dd className="shrink-0 tabular-nums">{size(bytes)}</dd>
                      </div>
                    ))}
                  </dl>
                  <Button asChild variant="ghost" className="mt-auto self-start rounded-full">
                    <Link href={href} prefetch={false}>
                      {action}
                    </Link>
                  </Button>
                </section>
              ))}
            </div>
          )}
        </ExpandableOverviewCard>
        <ExpandableOverviewCard
          id="health"
          icon={HeartPulse}
          title={t('libraryHealth.title')}
          open={healthOpen}
          onToggle={() => setHealthOpen(!healthOpen)}
          summary={
            stats ? (
              <div className="flex min-h-32 flex-col justify-center gap-3">
                {stats.duplicateFiles > 0 ? (
                  <>
                    <p className="flex items-center gap-2 font-medium">
                      <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
                      {t('libraryHealth.copies', { count: stats.duplicateFiles })}
                    </p>
                    <dl className="flex flex-col gap-1">
                      <dt className="text-sm text-muted-foreground">
                        {t('libraryHealth.reclaimable')}
                      </dt>
                      <dd className="text-2xl font-semibold tabular-nums">
                        {size(stats.movableBytes)}
                      </dd>
                    </dl>
                  </>
                ) : (
                  <p className="flex items-center gap-2 font-medium">
                    <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />
                    {t('duplicateFiles.empty')}
                  </p>
                )}
              </div>
            ) : (
              pending
            )
          }
        >
          <CardDescription>{t('duplicateFiles.scope')}</CardDescription>
          {stats && stats.duplicateFiles > 0 && (
            <>
              <dl className="flex flex-col gap-2 text-sm">
                {(['duplicateBytes', 'movableBytes'] as const).map((key) => (
                  <div key={key} className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{t(`duplicateFiles.${key}`)}</dt>
                    <dd className="shrink-0 tabular-nums">{size(stats[key])}</dd>
                  </div>
                ))}
              </dl>
              <Button asChild variant="ghost" size="sm" className="self-start rounded-full">
                <BrowseLink href="/settings/overview/duplicates">
                  {t('duplicateFiles.manage')}
                  <ChevronRight data-icon="inline-end" />
                </BrowseLink>
              </Button>
            </>
          )}
        </ExpandableOverviewCard>
      </div>
    </>
  );
}

function LibraryMetrics({ stats }: { stats: Awaited<ReturnType<typeof api.libraryStats>> }) {
  const t = useTranslations();
  const format = useFormatter();
  const share = (count: number) =>
    format.number(stats.photos ? count / stats.photos : 0, {
      style: 'percent',
      maximumFractionDigits: 1,
    });
  const metrics = [
    {
      label: t('photos'),
      value: stats.photos,
      detail: t('overviewMetrics.added', { count: stats.addedThisMonth }),
      icon: Images,
      href: '/photos',
    },
    {
      label: t('albums'),
      value: stats.albums,
      detail: t('overviewMetrics.organized', { share: share(stats.inAlbums) }),
      icon: BookImage,
      href: '/albums',
    },
    {
      label: t('favorites.title'),
      value: stats.favorites,
      detail: t('overviewMetrics.favoriteShare', { share: share(stats.favorites) }),
      icon: Heart,
      href: '/favorites',
    },
    {
      label: t('people.title'),
      value: stats.people,
      detail: t('overviewMetrics.named', { count: stats.namedPeople }),
      icon: UsersRound,
      href: '/explore?people=main',
    },
  ];
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-x-2 gap-y-4 @2xl:grid-cols-4">
        {metrics.map(({ label, value, detail, icon: Icon, href }) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            className="flex min-w-0 flex-col gap-1 rounded-2xl px-2 py-3 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring active:bg-muted motion-safe:transition-colors @2xl:px-4"
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              {label}
            </span>
            <span className="mt-1 text-3xl font-semibold tracking-tight wrap-anywhere tabular-nums @2xl:text-4xl">
              {format.number(value)}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">{detail}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function OverviewPage() {
  const { user } = useSession();
  const t = useTranslations();
  const timeZone = useTimeZone();
  const canManageStorage = user.systemAdmin && user.role === 'OWNER';
  const storage = useQuery({
    queryKey: ['photos', 'storage-summary'],
    queryFn: ({ signal }) => api.storageSummary(signal),
    enabled: canManageStorage,
    staleTime: 0,
  });
  const metrics = useQuery({
    queryKey: ['photos', 'library-stats', user.libraryId, user.userId, timeZone],
    queryFn: ({ signal }) => api.libraryStats(timeZone, signal),
    staleTime: 0,
  });

  return (
    <section aria-labelledby="overview-title" className="flex flex-col gap-6">
      <h2 id="overview-title" className="text-xl font-medium">
        {t('overview')}
      </h2>
      {metrics.isPending && <SectionSkeleton variant="count" />}
      <ErrorNotice error={metrics.error} retry={metrics.refetch} busy={metrics.isFetching} />
      {metrics.data && <LibraryMetrics stats={metrics.data} />}
      <PhotoActivity />
      {metrics.data && metrics.data.cameras.length > 0 && (
        <CameraStats cameras={metrics.data.cameras} />
      )}
      {canManageStorage && <StorageSummary originals={storage} />}
    </section>
  );
}
