'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Suspense, use } from 'react';

import { EmptyState, ErrorState } from '@/components/feedback';
import { PhotoGallery } from '@/components/gallery/photo-gallery';
import { PhotoGridSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { TagActions } from '@/components/tags/tag-management';
import { useSelectedTags } from '@/hooks/use-library';
import { navigateBackFromCollection, returnFromCollection } from '@/lib/photo-search';

export default function TagPage({ params }: { params: Promise<{ tagId: string }> }) {
  const { tagId } = use(params);
  const t = useTranslations();
  const router = useRouter();
  const query = useSelectedTags([tagId]);
  const tag = query.data?.tags.find((item) => item.tagId === tagId);
  if (!tag)
    return (
      <div className="empty-page">
        <PageHeader
          title={t('tagManagement')}
          backHref="/settings/tags"
          onBackNavigate={navigateBackFromCollection}
        />
        {query.isPending && <PhotoGridSkeleton />}
        <ErrorState
          error={query.error}
          busy={query.isFetching}
          retry={() => void query.refetch()}
        />
        {query.isSuccess && (
          <EmptyState illustration="broken-link" title={t('photoFilters.tagNameNotFound')} />
        )}
      </div>
    );
  return (
    <Suspense fallback={<PhotoGridSkeleton />}>
      <PhotoGallery
        collection={{ scopeTagId: tag.tagId }}
        title={tag.name}
        actions={(selectionItem) => (
          <TagActions
            selectionItem={selectionItem}
            tag={tag}
            onDeleted={() => {
              if (!returnFromCollection()) router.replace('/settings/tags');
            }}
          />
        )}
      />
    </Suspense>
  );
}
