'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';

import { BrowseLink } from '@/components/browse-link';
import { ErrorNotice } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { api, request } from '@/lib/api';
import { formatFileSize } from '@/lib/file-size';
import { resourceStorageSchema } from '@day-r/dto';

import { useSettingsAnchor } from '../use-settings-anchor';

function StorageSummary({
  originals,
}: {
  originals: UseQueryResult<Awaited<ReturnType<typeof api.storageSummary>>>;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const resources = useQuery({
    queryKey: ['storage-resources'],
    queryFn: ({ signal }) => request('/storage/resources', resourceStorageSchema, { signal }),
    staleTime: 0,
  });
  const stats = originals.data;
  const shared = resources.data;
  useSettingsAnchor('map-storage', !originals.isPending && !resources.isPending);
  const size = (bytes: number) => formatFileSize(bytes, format);
  return (
    <Card id="storage" className="scroll-mt-20" aria-labelledby="storage-title">
      <CardHeader>
        <CardTitle>
          <h3 id="storage-title">{t('storageUsage.title')}</h3>
        </CardTitle>
        <CardAction>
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
        </CardAction>
        <CardDescription className="col-span-full">{t('duplicateFiles.scope')}</CardDescription>
      </CardHeader>
      <CardContent className="@container flex flex-col gap-5">
        {originals.isPending && <SectionSkeleton variant="count" />}
        <ErrorNotice
          error={originals.error}
          retry={originals.refetch}
          busy={originals.isFetching}
        />
        {stats && (
          <>
            <dl className="grid grid-cols-2 gap-4 @2xl:grid-cols-4">
              {(['bytes', 'duplicateFiles', 'duplicateBytes', 'movableBytes'] as const).map(
                (key) =>
                  key === 'bytes' || stats.duplicateFiles > 0 ? (
                    <div key={key} className="flex flex-col gap-1">
                      <dt className="text-sm text-muted-foreground">
                        {t(`duplicateFiles.${key}`)}
                      </dt>
                      <dd className="text-xl font-semibold wrap-anywhere tabular-nums">
                        {key === 'duplicateFiles' ? format.number(stats[key]) : size(stats[key])}
                      </dd>
                    </div>
                  ) : null,
              )}
            </dl>
            {stats.duplicateFiles > 0 && (
              <Button asChild variant="ghost" className="self-start rounded-full">
                <BrowseLink href="/settings/overview/duplicates">
                  {t('duplicateFiles.manage')}
                </BrowseLink>
              </Button>
            )}
            <Separator />
            <section className="flex flex-col gap-3">
              <h4 className="font-medium">{t('storageUsage.previews')}</h4>
              <p className="text-sm text-muted-foreground">{t('storageUsage.previewScope')}</p>
              <dl className="flex flex-col gap-2 text-sm">
                {(
                  [
                    'libraryLogicalBytes',
                    'installationLogicalBytes',
                    'installationIndexedBytes',
                    'installationSavedBytes',
                  ] as const
                ).map((key) => (
                  <div key={key} className="flex items-baseline justify-between gap-3">
                    <dt className="wrap-anywhere text-muted-foreground">
                      {t(`storageUsage.${key}`)}
                    </dt>
                    <dd className="shrink-0 tabular-nums">{size(stats.previews[key])}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        )}
        <Separator />
        <p id="map-storage" className="scroll-mt-20 text-sm text-muted-foreground">
          {t('storageUsage.shared')}
        </p>
        {resources.isPending && <SectionSkeleton variant="count" />}
        <ErrorNotice
          error={resources.error}
          retry={resources.refetch}
          busy={resources.isFetching}
        />
        {shared && (
          <div className="grid gap-6 @2xl:grid-cols-2">
            {[
              {
                title: t('aiModels'),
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
                href: '/settings/map#map-packages',
                action: t('storageUsage.manageMaps'),
                rows: [
                  [t('mapSettings.tiles'), shared.maps.tiles],
                  [t('mapSettings.boundaries'), shared.maps.boundaries],
                  [t('storageUsage.mapTotal'), shared.maps.tiles + shared.maps.boundaries],
                  [t('storageUsage.free'), shared.maps.freeBytes],
                ] as const,
              },
            ].map(({ title, href, action, rows }) => (
              <section key={href} className="flex min-w-0 flex-col gap-3">
                <h4 className="font-medium">{title}</h4>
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
      </CardContent>
    </Card>
  );
}

export default function OverviewPage() {
  const { user } = useSession();
  const t = useTranslations();
  const format = useFormatter();
  const canManageStorage = user.systemAdmin && user.role === 'OWNER';
  const storage = useQuery({
    queryKey: ['photos', 'storage-summary'],
    queryFn: ({ signal }) => api.storageSummary(signal),
    enabled: canManageStorage,
    staleTime: 0,
  });
  const photos = useQuery({
    queryKey: ['photos', 'overview'],
    queryFn: ({ signal }) =>
      api.photos(
        {
          skip: 0,
          take: 1,
          timeline: 'none',
          orderBy: 'timelineAt',
          order: 'desc',
        },
        undefined,
        signal,
      ),
    staleTime: 0,
  });
  const albums = useQuery({
    queryKey: ['albums', 'overview'],
    queryFn: ({ signal }) => api.albums({ skip: 0, take: 1, groupBy: 'none' }, signal),
    staleTime: 0,
  });

  return (
    <section aria-labelledby="overview-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id="overview-title" className="text-xl font-medium">
          {t('overview')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('overviewHint')}</p>
      </header>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-4">
        {(
          [
            { label: 'photos', query: photos },
            { label: 'albums', query: albums },
          ] as const
        ).map(({ label, query }) => (
          <Card key={label} aria-labelledby={`overview-${label}`}>
            <CardHeader>
              <CardTitle>
                <h3 id={`overview-${label}`}>{t(label)}</h3>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {query.isPending && <SectionSkeleton variant="count" />}
              <ErrorNotice error={query.error} retry={() => void query.refetch()} />
              {query.data && (
                <p className="text-3xl font-semibold wrap-anywhere tabular-nums">
                  {format.number(query.data.total)}
                </p>
              )}
              {label === 'photos' && canManageStorage && storage.data && (
                <dl className="mt-2 flex gap-2 text-sm text-muted-foreground">
                  <dt>{t('duplicateFiles.files')}</dt>
                  <dd className="tabular-nums">{format.number(storage.data.files)}</dd>
                </dl>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      {canManageStorage && <StorageSummary originals={storage} />}
    </section>
  );
}
