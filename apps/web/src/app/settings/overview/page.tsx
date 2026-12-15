'use client';

import { useQuery } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';

import { ErrorNotice } from '@/components/feedback';
import { SectionSkeleton } from '@/components/loading';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export default function OverviewPage() {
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
      <div className="grid gap-4 lg:grid-cols-2">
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
                <p className="text-3xl font-semibold tabular-nums">
                  {format.number(query.data.total)}
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
