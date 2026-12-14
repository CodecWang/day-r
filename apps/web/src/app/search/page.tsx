'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { EmptyState, ErrorState } from '@/components/feedback';
import { PhotoGridSkeleton } from '@/components/loading';
import { PhotoGallery } from '@/components/photo-gallery';
import { SearchExitButton } from '@/components/search-exit-button';
import { useTagsByNames } from '@/hooks/use-library';
import { readPhotoSearch } from '@/lib/photo-search';
import { parseTagNameList } from '@/lib/tag-name-url';
import { tagListQuerySchema } from '@day-r/dto';

function SearchResults() {
  const t = useTranslations('photoSearch');
  const params = useSearchParams();
  const rawTagNames = params.getAll('tags');
  const parsedNames = tagListQuerySchema.shape.tagNames.safeParse(
    rawTagNames.length ? parseTagNameList(rawTagNames) : undefined,
  );
  const tagNames = parsedNames.success ? (parsedNames.data ?? []) : [];
  const tags = useTagsByNames(tagNames);
  const unavailable = (title: string) => (
    <div className="empty-page">
      <EmptyState illustration="broken-link" title={title}>
        <SearchExitButton />
      </EmptyState>
    </div>
  );
  if (!parsedNames.success) return unavailable(t('invalidLink'));
  if (tagNames.length && tags.isPending) return <PhotoGridSkeleton />;
  if (tagNames.length && tags.isError)
    return (
      <div className="empty-page">
        <SearchExitButton />
        <ErrorState error={tags.error} busy={tags.isFetching} retry={() => void tags.refetch()} />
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
