import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';

import { EmptyText, ErrorNotice } from '@/components/feedback';
import { ActionButton } from '@/components/loading';
import { Badge } from '@/components/ui/badge';
import { formatFileSize } from '@/lib/file-size';

import { canWrite, locationsQuery, updateStorage } from './storage-api';

export function DefaultLocation() {
  const t = useTranslations('storageSettings');
  const shared = useTranslations();
  const format = useFormatter();
  const client = useQueryClient();
  const query = useQuery(locationsQuery);
  const change = useMutation({
    mutationFn: updateStorage,
    onSuccess: () => client.invalidateQueries({ queryKey: locationsQuery.queryKey }),
  });
  if (query.isPending) return null;
  const roots = query.data?.roots ?? [];
  const defaultRoot = query.data?.defaultRoot;
  if (
    query.isSuccess &&
    roots.length === 1 &&
    canWrite(roots[0]) &&
    (!defaultRoot || defaultRoot === roots[0].path)
  )
    return null;

  return (
    <section
      id="default-location"
      aria-labelledby="storage-title"
      className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6"
    >
      <header className="flex flex-col gap-2">
        <h3 id="storage-title" className="text-lg font-medium">
          {t('title')}
        </h3>
        <p className="text-sm text-muted-foreground">{t('hint')}</p>
      </header>
      <ErrorNotice error={query.error} retry={() => query.refetch()} busy={query.isFetching} />
      {query.isSuccess && !roots.length && <EmptyText>{shared('noStorageRoots')}</EmptyText>}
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
                disabled={change.isPending || !canWrite(root)}
                busy={change.isPending && change.variables === root.path}
                onClick={() => change.mutate(root.path)}
              >
                {t('choose')}
              </ActionButton>
            )}
          </li>
        ))}
      </ul>
      <ErrorNotice error={change.error} />
    </section>
  );
}
