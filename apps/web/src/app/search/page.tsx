'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { EmptyState, ErrorNotice, Loading } from '@/components/feedback';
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
  if (!parsedNames.success)
    return (
      <EmptyState title={t('invalidLink')}>
        <SearchExitButton />
      </EmptyState>
    );
  if (tagNames.length && tags.isPending) return <Loading />;
  if (tagNames.length && tags.isError)
    return (
      <div className="p-4">
        <SearchExitButton />
        <ErrorNotice error={tags.error} retry={() => void tags.refetch()} />
      </div>
    );
  const resolvedTags = tagNames.map((name) =>
    tags.data?.tags.find((tag) => tag.name.normalize('NFC').toLowerCase() === name.toLowerCase()),
  );
  if (resolvedTags.some((tag) => !tag))
    return (
      <EmptyState title={t('missingTag')}>
        <SearchExitButton />
      </EmptyState>
    );
  const search = readPhotoSearch(
    new URLSearchParams(params),
    resolvedTags.flatMap((tag) => (tag ? [tag.tagId] : [])),
  );
  if (!search)
    return (
      <EmptyState title={t('invalidLink')}>
        <SearchExitButton />
      </EmptyState>
    );
  const term = search.query.q ?? (tagNames.length ? tagNames.join(', ') : undefined);
  return <PhotoGallery search={search} title={term ? t('results', { term }) : t('title')} />;
}

export default function SearchPage() {
  return (
    <Suspense fallback={<Loading />}>
      <SearchResults />
    </Suspense>
  );
}
