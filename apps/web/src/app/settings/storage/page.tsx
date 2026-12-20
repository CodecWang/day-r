'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';

import { EmptyText, ErrorNotice, ErrorState } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Badge } from '@/components/ui/badge';
import { formatFileSize } from '@/lib/file-size';

import { canWrite, locationsQuery, updateStorage } from './api';

export default function StoragePage() {
  const t = useTranslations('storageSettings');
  const shared = useTranslations();
  const format = useFormatter();
  const { libraryChanged } = useSession();
  const client = useQueryClient();
  const query = useQuery(locationsQuery);
  const change = useMutation({
    mutationFn: updateStorage,
    onSuccess: (result) => {
      if ('libraryId' in result) return libraryChanged();
      return client.invalidateQueries({ queryKey: locationsQuery.queryKey });
    },
  });
  const { variables: target, isPending: busy } = change;
  if (query.isPending) return <SectionSkeleton variant="list" />;
  if (!query.data)
    return <ErrorState error={query.error} retry={() => query.refetch()} busy={query.isFetching} />;

  const { defaultRoot, roots, retained } = query.data;
  return (
    <section aria-labelledby="storage-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id="storage-title" className="text-xl font-medium">
          {t('title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('hint')}</p>
      </header>
      <ErrorNotice error={query.error} retry={() => query.refetch()} busy={query.isFetching} />
      <div className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6">
        {!roots.length && <EmptyText>{shared('noStorageRoots')}</EmptyText>}
        <ul className="flex flex-col divide-y">
          {roots.map((root) => (
            <li
              key={root.path}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <code className="wrap-anywhere select-all">{root.displayPath}</code>
                <span className="text-muted-foreground tabular-nums">
                  {t(root.available ? 'available' : 'unavailable')} ·{' '}
                  {t(root.writable ? 'writable' : 'readOnly')} ·{' '}
                  {root.freeBytes === null
                    ? t('unknownSpace')
                    : t('space', { size: formatFileSize(root.freeBytes, format) })}
                </span>
              </div>
              {root.path === defaultRoot ? (
                <Badge variant="secondary">{t('default')}</Badge>
              ) : (
                <ActionButton
                  variant="outline"
                  className="rounded-full"
                  aria-label={t('choosePath', { path: root.displayPath })}
                  disabled={busy || !canWrite(root)}
                  busy={busy && 'path' in target && target.path === root.path}
                  onClick={() => change.mutate({ path: root.path })}
                >
                  {t('choose')}
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
        {target && 'path' in target && <ErrorNotice error={change.error} />}
      </div>
      <section className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6">
        <h3 className="text-lg font-medium">{t('retained')}</h3>
        {!retained.length ? (
          <EmptyText>{t('none')}</EmptyText>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t('restoreHint')}</p>
            <ul className="flex flex-col divide-y">
              {retained.map(({ id, name, path }) => (
                <li
                  key={id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="font-medium wrap-anywhere">{name}</span>
                    <code className="wrap-anywhere text-muted-foreground select-all">{path}</code>
                  </div>
                  <ActionButton
                    variant="outline"
                    className="rounded-full"
                    aria-label={t('restoreName', { name })}
                    disabled={busy}
                    busy={busy && 'id' in target && target.id === id}
                    onClick={() => change.mutate({ id })}
                  >
                    {t('restore')}
                  </ActionButton>
                </li>
              ))}
            </ul>
          </>
        )}
        {target && 'id' in target && <ErrorNotice error={change.error} />}
      </section>
    </section>
  );
}
