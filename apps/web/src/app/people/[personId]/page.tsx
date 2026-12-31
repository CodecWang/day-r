'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Suspense, use } from 'react';

import { EmptyState, ErrorState } from '@/components/feedback';
import { PhotoGallery } from '@/components/gallery/photo-gallery';
import { PhotoGridSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { PersonActions } from '@/components/people/person-actions';
import { usePerson } from '@/hooks/use-people';
import { navigateBackFromCollection, returnFromCollection } from '@/lib/photo-search';

export default function PersonPage({ params }: { params: Promise<{ personId: string }> }) {
  const { personId } = use(params);
  const t = useTranslations('people');
  const router = useRouter();
  const query = usePerson(personId);
  const person = query.data;
  if (!person)
    return (
      <div className="empty-page">
        <PageHeader
          title={t('title')}
          backHref="/explore"
          onBackNavigate={navigateBackFromCollection}
        />
        {query.isPending && <PhotoGridSkeleton />}
        <ErrorState
          error={query.error}
          busy={query.isFetching}
          retry={() => void query.refetch()}
        />
        {query.isSuccess && <EmptyState illustration="broken-link" title={t('missing')} />}
      </div>
    );
  return (
    <Suspense fallback={<PhotoGridSkeleton />}>
      <PhotoGallery
        collection={{ scopePersonId: person.personId }}
        title={person.name ?? t('unnamed')}
        actions={(selectionItem) => (
          <PersonActions
            selectionItem={selectionItem}
            face={person.cover}
            morphFrom="toolbar"
            onHidden={() => {
              if (!returnFromCollection()) router.replace('/explore');
            }}
          />
        )}
      />
    </Suspense>
  );
}
