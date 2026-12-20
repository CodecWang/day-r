'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { ErrorNotice, ErrorState } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';

import { changeLibrary, librariesQuery } from './api';
import { CreateLibrary } from './create-library';
import { LibraryActions } from './library-actions';
import { Members } from './members';

export default function LibrariesPage() {
  const t = useTranslations('libraries');
  const auth = useTranslations('auth');
  const shared = useTranslations();
  const { libraryChanged } = useSession();
  const query = useQuery(librariesQuery);
  const change = useMutation({ mutationFn: changeLibrary, onSuccess: () => libraryChanged() });
  const current = query.data?.libraries.find(({ id }) => id === query.data?.currentId);
  const { isPending: busy, variables: target } = change;

  if (query.isPending) return <SectionSkeleton variant="list" />;
  if (!query.data)
    return <ErrorState error={query.error} retry={() => query.refetch()} busy={query.isFetching} />;

  return (
    <section aria-labelledby="libraries-title" className="flex flex-col gap-6">
      <h2 id="libraries-title" className="text-xl font-medium">
        {t('title')}
      </h2>
      <ErrorNotice error={query.error} retry={() => query.refetch()} busy={query.isFetching} />
      <div className="flex flex-col gap-5 rounded-2xl border p-4 sm:p-6">
        <ul className="flex flex-col gap-3">
          {query.data.libraries.map(({ id, name, role, memberCount, sources }) => (
            <li key={id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="font-medium wrap-anywhere">{name}</span>
                <span className="text-muted-foreground">
                  {auth(`roles.${role}`)} ·{' '}
                  {shared('storageSettings.members', { count: memberCount })}
                </span>
                {!sources.length && (
                  <span className="text-xs text-muted-foreground">{shared('emptySources')}</span>
                )}
                {sources.map(({ label, managed, enabled }, index) => (
                  <span
                    key={index}
                    className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
                  >
                    <span className="wrap-anywhere">{label}</span>
                    {managed && (
                      <Badge variant="secondary">{shared('storageSettings.managed')}</Badge>
                    )}
                    {!enabled && (
                      <Badge variant="outline">{shared('storageSettings.disabled')}</Badge>
                    )}
                  </span>
                ))}
              </div>
              {id === current?.id ? (
                <>
                  <Badge variant="secondary">{t('current')}</Badge>
                  <fieldset disabled={busy} className="min-w-0 basis-full">
                    <LibraryActions key={current.id} library={current} />
                  </fieldset>
                </>
              ) : (
                <ActionButton
                  variant="outline"
                  className="rounded-full"
                  disabled={busy}
                  busy={busy && 'libraryId' in target && target.libraryId === id}
                  aria-label={t('switchTo', { name })}
                  onClick={() => change.mutate({ libraryId: id })}
                >
                  {t('switch')}
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
        <Separator />
        <CreateLibrary
          disabled={busy}
          creating={busy && 'name' in target}
          onCreate={change.mutate}
        />
        <ErrorNotice error={change.error} />
      </div>
      {current?.role === 'OWNER' && <Members key={current.id} library={current} disabled={busy} />}
    </section>
  );
}
