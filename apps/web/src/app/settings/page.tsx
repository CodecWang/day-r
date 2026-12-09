'use client';

import { useState } from 'react';
import { useTheme } from 'next-themes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SettingsDto } from '@day-r/dto';
import { api } from '@/lib/api';
import { useAppStore } from '@/lib/store';
import { hasLocale, useLocale, useTranslations } from 'next-intl';
import { locales, localeNames } from '@/i18n/config';
import { SelectField } from '@/components/form-controls';
import { ErrorNotice, Loading } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/page-header';
import { Images, LayoutGrid, Settings2 } from 'lucide-react';

function MaterialSettings() {
  const t = useTranslations();
  const material = useAppStore((state) => state.material);
  const setPreferences = useAppStore((state) => state.setPreferences);
  return (
    <fieldset className="space-y-3" aria-describedby="material-hint">
      <legend className="text-sm font-medium">{t('material')}</legend>
      <p id="material-hint" className="text-sm text-muted-foreground">{t('materialHint')}</p>
      <div className="grid grid-cols-2 gap-3">
        {(['glass', 'solid'] as const).map((value) => (
          <label
            key={value}
            className="min-w-0 cursor-pointer rounded-2xl border p-2 transition-colors has-checked:border-primary has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <div
              data-material={value}
              aria-hidden="true"
              className="pointer-events-none relative isolate h-28 overflow-hidden rounded-xl bg-gradient-to-br from-sky-300 via-violet-300 to-rose-300"
            >
              <div className="absolute -bottom-6 -left-2 size-28 rounded-full bg-amber-300" />
              <div className="absolute -right-4 -top-4 size-24 rounded-full bg-emerald-500" />
              <div className="glass absolute inset-x-2 bottom-4 flex items-center justify-around py-2">
                <Images className="size-4" />
                <LayoutGrid className="size-4" />
                <Settings2 className="size-4" />
              </div>
            </div>
            <span className="flex items-center gap-2 px-1 pt-3 pb-1 text-sm">
              <input
                type="radio"
                name="material"
                value={value}
                checked={material === value}
                onChange={() => setPreferences({ material: value })}
                className="size-4 shrink-0 accent-primary"
              />
              {t(value === 'glass' ? 'materialGlass' : 'materialSolid')}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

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
    <section className="space-y-4 rounded-2xl border p-6">
      <h2 className="text-lg font-medium">{t('directories')}</h2>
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
        <Button disabled={save.isPending} onClick={() => save.mutate()}>
          {t('save')}
        </Button>
        <Button
          variant="outline"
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

export default function SettingsPage() {
  const t = useTranslations();
  const locale = useLocale();
  const { theme, setTheme } = useTheme();
  const setPreferences = useAppStore((state) => state.setPreferences);
  const query = useQuery({ queryKey: ['settings'], queryFn: api.settings });
  return (
    <>
      <PageHeader title={t('settings')} />
      <div className="max-w-3xl space-y-6 p-4">
        <section className="space-y-5 rounded-2xl border p-6">
          <h2 className="text-lg font-medium">{t('appearance')}</h2>
          <SelectField
            label={t('theme')}
            value={theme ?? 'system'}
            onValueChange={setTheme}
            options={(['system', 'light', 'dark'] as const).map((value) => ({
              value,
              label: t(value),
            }))}
          />
          <SelectField
            label={t('language')}
            value={locale}
            onValueChange={(value) => {
              if (hasLocale(locales, value)) setPreferences({ language: value });
            }}
            options={locales.map((value) => ({ value, label: localeNames[value] }))}
          />
          <MaterialSettings />
        </section>
        {query.isPending && <Loading />}
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        {query.data && <DirectorySettings settings={query.data} />}
      </div>
    </>
  );
}
