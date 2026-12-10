'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import type { SettingsDto } from '@day-r/dto';
import { api } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { ErrorNotice, Loading } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

function DirectorySettings({ settings }: { settings: SettingsDto }) {
  const t = useTranslations();
  const client = useQueryClient();
  const track = useAppStore((state) => state.trackTask);
  const initial = settings.photoDirs;
  const [value, setValue] = useState(
    Array.isArray(initial) && initial.every((item) => typeof item === 'string')
      ? initial.join('\n')
      : '',
  );
  const save = useMutation({
    mutationFn: async () => {
      const directories = value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      if (
        !directories.length ||
        directories.length > 100 ||
        directories.some((dir) => !dir.startsWith('/') && !/^[a-zA-Z]:[\\/]/.test(dir))
      ) {
        throw new Error(t('invalidDirectories'));
      }
      return api.saveSettings({ photoDirs: directories });
    },
    onSuccess: (data) => client.setQueryData(['settings'], data),
  });
  const scan = useMutation({
    mutationFn: api.scan,
    onSuccess: (task) => track({ taskId: task.taskId, type: 'scan' }),
  });
  return (
    <section
      aria-labelledby="directories-title"
      className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6"
    >
      <h3 id="directories-title" className="text-lg font-medium">
        {t('directories')}
      </h3>
      <Label htmlFor="photo-dirs">{t('directoriesHint')}</Label>
      <Textarea
        id="photo-dirs"
        disabled={save.isPending}
        value={value}
        rows={5}
        spellCheck={false}
        className="font-mono text-sm"
        onChange={(event) => {
          setValue(event.target.value);
          save.reset();
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button className="rounded-full" disabled={save.isPending} onClick={() => save.mutate()}>
          {t('save')}
        </Button>
        <Button
          variant="outline"
          className="rounded-full"
          disabled={scan.isPending || save.isPending}
          onClick={() => scan.mutate()}
        >
          {t('scan')}
        </Button>
        {save.isSuccess && <output className="text-sm text-primary">{t('saved')}</output>}
      </div>
      <ErrorNotice error={save.error || scan.error} />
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
