'use client';

import { useQuery } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';

import { ErrorNotice } from '@/components/feedback';
import { SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { api } from '@/lib/api';
import { formatFileSize } from '@/lib/file-size';
import { cn } from '@/lib/utils';

function StorageSummary() {
  const t = useTranslations('duplicateFiles');
  const format = useFormatter();
  const query = useQuery({
    queryKey: ['photos', 'storage-summary'],
    queryFn: ({ signal }) => api.storageSummary(signal),
    staleTime: 0,
  });
  const stats = query.data;
  const hasDuplicates = !!stats && stats.duplicateFiles > 0;
  const metrics = hasDuplicates
    ? (['files', 'bytes', 'duplicateFiles', 'duplicateBytes', 'reclaimableBytes'] as const)
    : (['files', 'bytes'] as const);
  return (
    <Card aria-labelledby="storage-title">
      <CardHeader>
        <CardTitle>
          <h3 id="storage-title">{t('storage')}</h3>
        </CardTitle>
        <CardDescription>
          {t('scope')}
          {hasDuplicates && ` ${t('estimate')}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="@container">
        {query.isPending && <SectionSkeleton variant="count" />}
        <ErrorNotice error={query.error} retry={query.refetch} busy={query.isFetching} />
        {stats && (
          <dl className={cn('grid grid-cols-2 gap-4', hasDuplicates && '@xl:grid-cols-3')}>
            {metrics.map((key) => (
              <div key={key} className="flex flex-col gap-1">
                <dt className="text-sm text-muted-foreground">{t(key)}</dt>
                <dd className="text-xl font-semibold wrap-anywhere tabular-nums">
                  {key === 'files' || key === 'duplicateFiles'
                    ? format.number(stats[key])
                    : formatFileSize(stats[key], format)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
      {hasDuplicates && (
        <CardFooter>
          <Button asChild variant="outline" className="rounded-full">
            <Link href="/settings/overview/duplicates">{t('manage')}</Link>
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

export default function OverviewPage() {
  const { user } = useSession();
  const t = useTranslations();
  const format = useFormatter();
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
            </CardContent>
          </Card>
        ))}
      </div>
      {user.systemAdmin && user.role === 'OWNER' && <StorageSummary />}
    </section>
  );
}
