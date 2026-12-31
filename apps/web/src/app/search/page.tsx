'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { EmptyState, ErrorState } from '@/components/feedback';
import { PhotoGallery } from '@/components/gallery/photo-gallery';
import { PhotoGridSkeleton } from '@/components/loading';
import { SearchExitButton } from '@/components/search/search-exit-button';
import { useTagsByNames } from '@/hooks/use-library';
import { useSemanticStatus } from '@/hooks/use-semantic';
import { readPhotoSearch } from '@/lib/photo-search';
import { parseTagNameList } from '@/lib/tag-name-url';
import { tagListQuerySchema } from '@day-r/dto';

function SearchResults() {
  const t = useTranslations('photoSearch');
  const params = useSearchParams();
  const semantic = params.get('mode') === 'semantic';
  const status = useSemanticStatus({ enabled: semantic });
  const rawTagNames = params.getAll('tags');
  const parsedNames = tagListQuerySchema.shape.tagNames.safeParse(
    rawTagNames.length ? parseTagNameList(rawTagNames) : undefined,
  );
  const tagNames = parsedNames.success ? (parsedNames.data ?? []) : [];
  const tags = useTagsByNames(tagNames);
  const unavailable = (title: string) => (
    <div className="empty-page">
      <title>{`${title} · DayR`}</title>
      <EmptyState heading="h1" illustration="broken-link" title={title}>
        <SearchExitButton />
      </EmptyState>
    </div>
  );
  if (!parsedNames.success) return unavailable(t('invalidLink'));
  if ((tagNames.length && tags.isPending) || (semantic && status.isPending))
    return <PhotoGridSkeleton />;
  const failed =
    tagNames.length && tags.isError ? tags : semantic && status.isError ? status : null;
  if (failed)
    return (
      <div className="empty-page">
        <title>{`${t('title')} · DayR`}</title>
        <h1 className="sr-only">{t('title')}</h1>
        <SearchExitButton />
        <ErrorState
          error={failed.error}
          busy={failed.isFetching}
          retry={() => void failed.refetch()}
        />
      </div>
    );
  const resolvedTags = tagNames.map((name) =>
    tags.data?.tags.find((tag) => tag.name.normalize('NFC').toLowerCase() === name.toLowerCase()),
  );
  if (resolvedTags.some((tag) => !tag)) return unavailable(t('missingTag'));
  const search = readPhotoSearch(
    new URLSearchParams(params),
    resolvedTags.flatMap((tag) => (tag ? [tag.tagId] : [])),
  );
  if (!search) return unavailable(t('invalidLink'));
  if (semantic && !status.data?.enabled) return unavailable(t('disabled'));
  if (semantic && search.query.q && status.data?.error) return unavailable(t('unavailable'));
  const term = search.query.q ?? (tagNames.length ? tagNames.join(', ') : undefined);
  return <PhotoGallery search={search} title={term ? t('results', { term }) : t('title')} />;
}

export default function SearchPage() {
  return (
    <Suspense fallback={<PhotoGridSkeleton />}>
      <SearchResults />
    </Suspense>
  );
}
