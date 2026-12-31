'use client';

import { ChevronRight, ChevronUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

import { EmptyState, ErrorNotice, ErrorState } from '@/components/feedback';
import { InfiniteScroll } from '@/components/infinite-scroll';
import { PeopleSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { FaceAvatar } from '@/components/people/face-avatar';
import { PersonActions, PersonLink } from '@/components/people/person-actions';
import { PlacesPreview } from '@/components/places/places';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useBrowseHistory } from '@/hooks/use-browse-history';
import { useMapPoints } from '@/hooks/use-map-points';
import { scanning, useFaceSettings, usePeople } from '@/hooks/use-people';
import { cn } from '@/lib/utils';
import type { FaceSettings } from '@day-r/dto';

import styles from '@/components/collection-card.module.css';

type EmptyLayout = 'pending' | 'page' | 'inline';

function EmptyPeople({ layout, disabled }: { layout: EmptyLayout; disabled: boolean }) {
  const t = useTranslations();
  if (layout === 'pending') return null;
  const settingsLink = disabled && (
    <Link
      href="/settings/people"
      prefetch={false}
      className={layout === 'inline' ? 'underline' : undefined}
    >
      {t('people.openSettings')}
    </Link>
  );
  if (layout === 'inline') {
    return (
      <section className="flex flex-col gap-2 px-4" aria-labelledby="people-heading">
        <h2 className="text-base font-medium" id="people-heading">
          {t('people.title')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(disabled ? 'people.disabledHint' : 'people.noFacesHint')} {settingsLink}
        </p>
      </section>
    );
  }
  return (
    <EmptyState
      illustration="cat"
      heading="h2"
      title={t('emptyExplore')}
      description={t(disabled ? 'emptyExploreSetup' : 'emptyExploreHint')}
    >
      {settingsLink && (
        <Button asChild className="rounded-full">
          {settingsLink}
        </Button>
      )}
    </EmptyState>
  );
}

function People({ settings, emptyLayout }: { settings: FaceSettings; emptyLayout: EmptyLayout }) {
  const t = useTranslations('people');
  const common = useTranslations();
  const params = useSearchParams();
  const { visit, remember } = useBrowseHistory();
  const current = params.get('people');
  const expanded = current !== null;
  const group = current === 'single' || current === 'hidden' ? current : 'main';
  const selectGroup = (value?: string) => {
    window.history.replaceState(
      { browseId: window.history.state?.browseId },
      '',
      value ? `/explore?people=${value}` : '/explore',
    );
  };
  const [term, setTerm] = useState(visit?.people ?? '');
  function changeTerm(value: string) {
    setTerm(value);
    remember({ people: value });
  }
  const active = scanning(settings);
  const query = usePeople(
    expanded ? group : 'main',
    expanded ? term.trim() : '',
    expanded ? 40 : 8,
    active,
  );
  const people = query.data?.pages.flatMap((page) => page.people);
  const failed = !!settings.error || settings.failed > 0;
  const empty = query.isSuccess && !people?.length && !active && !failed;

  if (empty && settings.empty === settings.processed) {
    return <EmptyPeople layout={emptyLayout} disabled={false} />;
  }

  return (
    <section className="empty-fill flex flex-col gap-3 px-4" aria-labelledby="people-heading">
      <header className="flex items-center justify-between">
        <h2 className="text-base font-medium" id="people-heading">
          {t('title')}
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="rounded-full"
          aria-expanded={expanded}
          onClick={() => selectGroup(expanded ? undefined : 'main')}
        >
          {t(expanded ? 'collapse' : 'viewAll')}
          {expanded ? (
            <ChevronUp data-icon="inline-end" />
          ) : (
            <ChevronRight data-icon="inline-end" />
          )}
        </Button>
      </header>
      {expanded && (
        <div className="@container flex flex-wrap gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            value={group}
            aria-label={t('title')}
            onValueChange={(value) => {
              if (value === 'main' || value === 'single' || value === 'hidden') {
                selectGroup(value);
                changeTerm('');
              }
            }}
          >
            {(['main', 'single', 'hidden'] as const).map((key) => (
              <ToggleGroupItem key={key} value={key}>
                {t(key)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Input
            className="max-w-xs"
            type="search"
            aria-label={t('find')}
            placeholder={t('find')}
            maxLength={64}
            value={term}
            onChange={(event) => changeTerm(event.target.value)}
          />
        </div>
      )}
      {active && (
        <output className="text-sm text-muted-foreground tabular-nums">
          {t('scanning', { done: settings.processed, total: settings.total })}
        </output>
      )}
      {failed && (
        <Alert variant="warning">
          <Link className="underline" href="/settings/people">
            {t('failed')}
          </Link>
        </Alert>
      )}
      {query.isPending && <PeopleSkeleton expanded={expanded} />}
      {!query.data ? (
        <ErrorState
          error={query.error}
          busy={query.isFetching}
          retry={() => void query.refetch()}
        />
      ) : (
        !query.isFetchNextPageError && (
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        )
      )}
      {empty && (
        <output className="text-sm text-muted-foreground">
          {!expanded ? t('emptyHint') : term.trim() ? t('empty') : t('emptyGroup')}
        </output>
      )}
      <div
        key={expanded ? group : 'preview'}
        data-return-scroll
        className={cn(
          'gap-x-3 p-1 empty:hidden sm:gap-x-5',
          expanded
            ? 'grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] justify-items-center gap-y-2 sm:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]'
            : 'flex snap-x overflow-x-auto overscroll-x-contain',
        )}
      >
        {people?.map((person) => {
          const content = (
            <div className="text-center">
              <FaceAvatar
                className={cn(styles.cover, 'mx-auto size-20 sm:size-24')}
                face={person.cover}
              />
              <div className="flex flex-col gap-1 py-3">
                <h3 className="truncate text-sm font-medium">{person.name ?? t('unnamed')}</h3>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {common('photoCount', { count: person.count })}
                </p>
              </div>
            </div>
          );
          return (
            <div
              key={person.personId}
              className={cn(styles.card, 'relative w-24 shrink-0 snap-start sm:w-28')}
            >
              {person.hidden ? (
                content
              ) : (
                <PersonLink face={person.cover} card>
                  {content}
                </PersonLink>
              )}
              <div
                className={cn(
                  styles.actions,
                  'absolute top-0 right-0 motion-safe:transition-opacity',
                )}
              >
                <PersonActions face={person.cover} hidden={person.hidden} morphFrom="shell" />
              </div>
            </div>
          );
        })}
      </div>
      {expanded && <InfiniteScroll query={query} />}
    </section>
  );
}

export default function ExplorePage() {
  const t = useTranslations();
  const settings = useFaceSettings();
  const places = useMapPoints();
  const hasPeople =
    settings.data?.enabled && settings.data.processed > settings.data.empty + settings.data.failed;
  const emptyLayout: EmptyLayout = places.isPending
    ? 'pending'
    : places.isSuccess && !places.data.points.length && settings.isSuccess
      ? 'page'
      : 'inline';
  return (
    <div className="empty-page">
      <PageHeader title={t('explore')} />
      <PlacesPreview query={places} showEmpty={!!hasPeople} />
      {settings.isPending && <PeopleSkeleton />}
      {settings.data ? (
        <ErrorNotice error={settings.error} retry={() => void settings.refetch()} />
      ) : (
        <ErrorState
          error={settings.error}
          busy={settings.isFetching}
          retry={() => void settings.refetch()}
        />
      )}
      {settings.data?.enabled === false && <EmptyPeople layout={emptyLayout} disabled />}
      {settings.data?.enabled && (
        <Suspense fallback={<PeopleSkeleton />}>
          <People settings={settings.data} emptyLayout={emptyLayout} />
        </Suspense>
      )}
    </div>
  );
}
