'use client';

import { useQuery } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { DateTime } from '@/components/date-time';
import { DeletionDialog, DeletionResults, EmptyTrashDialog } from '@/components/deletion-dialog';
import { EmptyState, ErrorNotice, ErrorState } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { useSession } from '@/components/session';
import { Alert } from '@/components/ui/alert';
import { useLibraryMutation } from '@/hooks/use-library';
import { api, ApiError } from '@/lib/api';

export default function TrashPage() {
  const t = useTranslations();
  const { user } = useSession();
  return (
    <>
      <PageHeader title={t('trash.title')} backHref="/photos" />
      <div className="mx-auto max-w-4xl px-4 py-6">
        {user.role === 'VIEWER' ? <Alert>{t('errors.denied')}</Alert> : <TrashContent />}
      </div>
    </>
  );
}

function TrashContent() {
  const t = useTranslations('trash');
  const { user } = useSession();
  const query = useQuery({
    queryKey: ['trash'],
    staleTime: 0,
    queryFn: ({ signal }) => api.trash(signal),
  });
  const restore = useLibraryMutation(api.restore);
  const owner = user.role === 'OWNER';

  return (
    <section aria-label={t('title')} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">{t('hint')}</p>
        {owner && !!query.data?.items.length && (
          <EmptyTrashDialog disabled={restore.isPending || query.isFetching || query.isError} />
        )}
      </div>
      {query.isPending && <SectionSkeleton variant="list" />}
      {query.data ? (
        <ErrorNotice error={query.error} retry={query.refetch} busy={query.isFetching} />
      ) : (
        <ErrorState error={query.error} retry={query.refetch} busy={query.isFetching} />
      )}
      {query.data?.items.length === 0 && <EmptyState icon={Trash2} title={t('empty')} />}
      {!!query.data?.items.length && (
        <ul className="flex flex-col divide-y">
          {query.data.items.map(({ photoId, fileName, trashedAt, available }) => (
            <li key={photoId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1 text-sm">
                <span className="font-medium wrap-anywhere">{fileName || photoId}</span>
                <span className="text-muted-foreground">
                  <DateTime value={trashedAt} />
                </span>
                {!available && <span>{t('missing')}</span>}
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionButton
                  size="sm"
                  className="rounded-full"
                  busy={restore.isPending && restore.variables === photoId}
                  disabled={!available || restore.isPending}
                  onClick={() => restore.mutate(photoId)}
                >
                  {t('restore')}
                </ActionButton>
                {owner && <DeletionDialog photoId={photoId} fileName={fileName} />}
              </div>
              {restore.variables === photoId && (
                <ErrorNotice
                  error={restore.error}
                  message={
                    restore.error instanceof ApiError && restore.error.status === 409
                      ? t('missing')
                      : undefined
                  }
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {owner && user.systemAdmin && <DeletionResults />}
    </section>
  );
}
