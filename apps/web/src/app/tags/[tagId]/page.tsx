'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Suspense, use } from 'react';

import { EmptyState, ErrorNotice, Loading } from '@/components/feedback';
import { PageHeader } from '@/components/page-header';
import { PhotoGallery } from '@/components/photo-gallery';
import { TagActions } from '@/components/tag-management';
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
      <>
        <PageHeader
          title={t('tagManagement')}
          backHref="/settings/tags"
          onBackNavigate={navigateBackFromCollection}
        />
        {query.isPending && <Loading />}
        {query.error && <ErrorNotice error={query.error} retry={() => void query.refetch()} />}
        {query.isSuccess && <EmptyState title={t('photoFilters.tagNameNotFound')} />}
      </>
    );
  return (
    <Suspense fallback={<Loading />}>
      <PhotoGallery
        collection={{ scopeTagId: tag.tagId }}
        title={tag.name}
        actions={
          <TagActions
            tag={tag}
            onDeleted={() => {
              if (!returnFromCollection()) router.replace('/settings/tags');
            }}
          />
        }
      />
    </Suspense>
  );
}
