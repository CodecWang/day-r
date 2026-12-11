'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { SettingsDto } from '@day-r/dto';
import { Folder, ScanLine, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { EmptyState, ErrorNotice, Loading } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { DirectoryPicker } from '@/components/directory-picker';
import { ConfirmDialog } from '@/components/album-dialogs';
import { IconButton } from '@/components/icon-button';

function DirectorySettings({ settings }: { settings: SettingsDto }) {
  const t = useTranslations();
  const client = useQueryClient();
  const track = useAppStore((state) => state.trackTask);
  const initial = settings.photoDirs;
  const directories =
    Array.isArray(initial) && initial.every((item) => typeof item === 'string')
      ? initial
      : undefined;
  const paths = directories ?? [];
  const [removing, setRemoving] = useState<string | null>(null);
  const sourcesHeading = useRef<HTMLHeadingElement>(null);
  const removeTrigger = useRef<HTMLButtonElement | null>(null);
  const save = useMutation({
    mutationFn: (photoDirs: string[]) => api.saveSettings({ photoDirs }),
    onMutate: () => client.cancelQueries({ queryKey: ['settings'] }),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: ['settings'] });
      client.setQueryData<SettingsDto>(['settings'], (previous) => ({ ...previous, ...data.settings }));
      await Promise.all(['photos', 'photo', 'albums', 'album'].map((key) =>
        client.invalidateQueries({ queryKey: [key] })));
    },
  });
  const scan = useMutation({
    mutationFn: (photoDirs: string[] | undefined) => api.scan(photoDirs),
    onSuccess: (task) => track({ taskId: task.taskId, type: 'scan' }),
  });
  if (initial !== undefined && !directories)
    return <ErrorNotice error={new Error(t('invalidDirectories'))} />;
  const busy = save.isPending || scan.isPending;
  return (
    <section
      aria-labelledby="directories-title"
      className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3
          ref={sourcesHeading}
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
        <EmptyState title={t('emptySources')} description={t('emptySourcesHint')} />
      ) : (
        <ul aria-label={t('configuredSources')} className="flex flex-col divide-y">
          {paths.map((path) => (
            <li key={path} className="flex items-center gap-3 py-3">
              <Folder aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 break-all font-mono text-sm">{path}</span>
              <div className="flex shrink-0 gap-1">
                <IconButton
                  label={t('scanSourceLabel', { path })}
                  disabled={busy}
                  onClick={() => scan.mutate([path])}
                >
                  <ScanLine />
                </IconButton>
                <IconButton
                  label={t('removeSourceLabel', { path })}
                  disabled={busy}
                  onClick={(event) => {
                    removeTrigger.current = event.currentTarget;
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
        <Button
          variant="outline"
          className="rounded-full"
          disabled={busy || paths.length === 0}
          onClick={() => scan.mutate(undefined)}
        >
          <ScanLine data-icon="inline-start" />
          {t(scan.isPending ? 'loading' : 'scanAllSources')}
        </Button>
        {save.isSuccess && <output className="text-sm text-primary">{t('saved')}</output>}
        {scan.isSuccess && (
          <output className="text-sm text-muted-foreground">{t('scanSubmitted')}</output>
        )}
      </div>
      <ErrorNotice error={scan.error} />
      {save.data && save.data.cleanupPending > 0 && (
        <ErrorNotice
          error={new Error(t('cleanupPending', { count: save.data.cleanupPending }))}
          retry={() => save.mutate(paths)}
        />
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
            if (removeTrigger.current?.isConnected) removeTrigger.current.focus();
            else sourcesHeading.current?.focus();
            removeTrigger.current = null;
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
      {query.isPending && <Loading />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data && <DirectorySettings settings={query.data} />}
    </section>
  );
}
