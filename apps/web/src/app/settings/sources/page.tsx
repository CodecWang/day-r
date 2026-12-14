'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Folder, RefreshCw, ScanLine, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/album-dialogs';
import { DirectoryPicker } from '@/components/directory-picker';
import { EmptyState, ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionButton, ActionIcon, SectionSkeleton } from '@/components/loading';
import { useTaskActivity } from '@/components/tasks';
import { Alert } from '@/components/ui/alert';
import { useNotify } from '@/components/ui/sonner';
import { api } from '@/lib/api';
import { errorKey } from '@/lib/error-message';
import type { SettingsDto } from '@day-r/dto';

function DirectorySettings({ settings }: { settings: SettingsDto }) {
  const notify = useNotify();
  const t = useTranslations();
  const client = useQueryClient();
  const activity = useTaskActivity();
  const initial = settings.photoDirs;
  const directories =
    Array.isArray(initial) && initial.every((item) => typeof item === 'string')
      ? initial
      : undefined;
  const paths = directories ?? [];
  const [removing, setRemoving] = useState<string | null>(null);
  const [cleanupPending, setCleanupPending] = useState(0);
  const [cleanupError, setCleanupError] = useState<Error | null>(null);
  const sourcesHeadingRef = useRef<HTMLHeadingElement>(null);
  const removeTriggerRef = useRef<HTMLButtonElement | null>(null);

  const save = useMutation({
    mutationFn: (photoDirs: string[]) => api.saveSettings({ photoDirs }),
    onMutate: () => client.cancelQueries({ queryKey: ['settings'] }),
    onSuccess: async (data) => {
      setCleanupPending(data.cleanupPending);
      setCleanupError(null);
      await client.cancelQueries({ queryKey: ['settings'] });
      client.setQueryData<SettingsDto>(['settings'], (previous) => ({
        ...previous,
        ...data.settings,
      }));
      await Promise.all(
        ['photos', 'photo', 'albums', 'album'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });

  const scan = useMutation({
    mutationFn: (photoDirs: string[] | undefined) => api.scan(photoDirs),
    onSuccess: () => {
      notify.info('scan', t('scanSubmitted'));
      return client.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
  const refresh = useMutation({
    mutationFn: api.refreshMetadata,
    onSuccess: () => {
      notify.info('metadata', t('metadataRefreshSubmitted'));
      return client.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
  const refreshing = activity.data?.tasks.some((task) => task.type === 'metadata-refresh');
  if (initial !== undefined && !directories) return <Alert>{t('invalidDirectories')}</Alert>;
  const busy = save.isPending || scan.isPending || refresh.isPending;

  return (
    <section
      aria-labelledby="directories-title"
      className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          ref={sourcesHeadingRef}
          tabIndex={-1}
          id="directories-title"
          className="text-lg font-medium"
        >
          {t('sourceCount', { count: paths.length })}
        </h3>
        <DirectoryPicker
          selectedPaths={paths}
          disabled={busy}
          onSelect={(path, replacePaths) =>
            save.mutateAsync([...paths.filter((source) => !replacePaths.includes(source)), path])
          }
        />
      </div>
      <p className="text-sm text-muted-foreground">{t('sourcesHint')}</p>
      {paths.length >= 100 && <p className="text-sm text-muted-foreground">{t('sourceLimit')}</p>}
      {paths.length === 0 ? (
        <EmptyState icon={Folder} title={t('emptySources')} description={t('emptySourcesHint')} />
      ) : (
        <ul aria-label={t('configuredSources')} className="flex flex-col divide-y">
          {paths.map((path) => (
            <li key={path} className="flex items-center gap-3 py-3">
              <Folder aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 font-mono text-sm break-all">{path}</span>
              <div className="flex shrink-0 gap-1">
                <IconButton
                  label={t('scanSourceLabel', { path })}
                  aria-busy={scan.isPending && scan.variables?.[0] === path}
                  disabled={busy}
                  onClick={() => scan.mutate([path])}
                >
                  <ActionIcon
                    busy={scan.isPending && scan.variables?.[0] === path}
                    icon={ScanLine}
                  />
                </IconButton>
                <IconButton
                  label={t('removeSourceLabel', { path })}
                  disabled={busy}
                  onClick={(event) => {
                    removeTriggerRef.current = event.currentTarget;
                    setRemoving(path);
                  }}
                >
                  <Trash2 />
                </IconButton>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        <ActionButton
          variant="outline"
          icon={ScanLine}
          busy={scan.isPending && !scan.variables}
          className="rounded-full"
          disabled={busy || paths.length === 0}
          onClick={() => scan.mutate(undefined)}
        >
          {t('scanAllSources')}
        </ActionButton>
      </div>
      <ErrorNotice error={scan.error} />
      <div className="flex flex-col items-start gap-3">
        <p id="metadata-refresh-hint" className="text-sm text-muted-foreground">
          {t('metadataRefreshTaskHint')}
        </p>
        <ActionButton
          variant="outline"
          icon={RefreshCw}
          busy={refresh.isPending}
          className="rounded-full"
          aria-describedby="metadata-refresh-hint"
          disabled={busy || refreshing || paths.length === 0}
          onClick={() => refresh.mutate()}
        >
          {t('metadataRefreshAction')}
        </ActionButton>
        <ErrorNotice error={refresh.error} />
      </div>
      {cleanupPending > 0 && (
        <Alert
          variant={cleanupError ? 'error' : 'warning'}
          action={
            <ActionButton
              type="button"
              busy={save.isPending && save.variables === paths}
              variant="outline"
              size="sm"
              className="rounded-full"
              disabled={busy}
              onClick={() =>
                save.mutate(paths, {
                  onError: setCleanupError,
                })
              }
            >
              {t('retry')}
            </ActionButton>
          }
        >
          {t('cleanupPending', { count: cleanupPending })}
          {cleanupError && <p>{t(errorKey(cleanupError))}</p>}
        </Alert>
      )}
      {removing !== null && (
        <ConfirmDialog
          label={t('removeSource')}
          description={
            <span className="break-all">{t('removeSourceHint', { path: removing })}</span>
          }
          defaultOpen
          hideTrigger
          morphFrom="shell"
          action={() => save.mutateAsync(paths.filter((path) => path !== removing))}
          onClose={() => {
            setRemoving(null);
            if (removeTriggerRef.current?.isConnected) removeTriggerRef.current.focus();
            else sourcesHeadingRef.current?.focus();
            removeTriggerRef.current = null;
          }}
        />
      )}
    </section>
  );
}

export default function SourcesPage() {
  const t = useTranslations();
  const query = useQuery({ queryKey: ['settings'], queryFn: api.settings });

  return (
    <section aria-labelledby="sources-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id="sources-title" className="text-xl font-medium">
          {t('contentSources')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('contentSourcesHint')}</p>
      </header>
      {query.isPending && <SectionSkeleton variant="list" />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data && <DirectorySettings settings={query.data} />}
    </section>
  );
}
