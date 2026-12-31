'use client';

import { Images, LayoutGrid, Settings2 } from 'lucide-react';
import { hasLocale, useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useState } from 'react';

import { ConfirmationFooter } from '@/components/confirmation-footer';
import { SelectField } from '@/components/form-controls';
import { ShortcutReference } from '@/components/shell/shortcut-help';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { locales, localeNames } from '@/i18n/config';
import { interfaceDefaults, useAppStore } from '@/lib/store';

function MaterialSettings() {
  const t = useTranslations();
  const material = useAppStore((state) => state.material);
  const setPreferences = useAppStore((state) => state.setPreferences);

  return (
    <FieldSet className="min-w-0 gap-3" aria-describedby="material-hint">
      <FieldLegend variant="label">{t('material')}</FieldLegend>
      <FieldDescription id="material-hint">{t('materialHint')}</FieldDescription>
      <FieldGroup className="flex-row gap-3">
        {(['glass', 'solid'] as const).map((value) => (
          <label
            key={value}
            className="max-w-58 min-w-0 flex-1 cursor-pointer rounded-2xl border p-2 hover:bg-muted/50 has-checked:bg-muted has-checked:font-medium has-focus-visible:ring-2 has-focus-visible:ring-ring motion-safe:transition-colors"
          >
            <div
              data-material={value}
              aria-hidden="true"
              className="pointer-events-none relative isolate h-28 overflow-hidden rounded-xl bg-linear-to-br from-sky-300 via-violet-300 to-rose-300"
            >
              <div className="absolute -bottom-6 -left-2 size-28 rounded-full bg-amber-300" />
              <div className="absolute -top-4 -right-4 size-24 rounded-full bg-emerald-500" />
              <div className="glass absolute inset-x-2 bottom-4 flex items-center justify-around py-2">
                <Images className="size-4" />
                <LayoutGrid className="size-4" />
                <Settings2 className="size-4" />
              </div>
            </div>
            <span className="flex items-center gap-2 px-1 pt-3 pb-1 text-sm wrap-anywhere">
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
      </FieldGroup>
    </FieldSet>
  );
}

function PreferenceSwitch({
  name,
}: {
  name:
    | 'immersiveBrowsing'
    | 'showPhotoTimeline'
    | 'showDateGrouping'
    | 'showFavoriteIndicators'
    | 'keyboardShortcuts';
}) {
  const t = useTranslations();
  const checked = useAppStore((state) => state[name]);
  const setPreferences = useAppStore((state) => state.setPreferences);
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={name}>{t(name)}</FieldLabel>
        <FieldDescription id={`${name}-hint`}>{t(`${name}Hint`)}</FieldDescription>
      </FieldContent>
      <Switch
        id={name}
        aria-describedby={`${name}-hint`}
        checked={checked}
        onCheckedChange={(value) => setPreferences({ [name]: value })}
      />
    </Field>
  );
}

export default function AppearancePage() {
  const t = useTranslations();
  const locale = useLocale();
  const { theme, setTheme } = useTheme();
  const [resetOpen, setResetOpen] = useState(false);
  const setPreferences = useAppStore((state) => state.setPreferences);

  return (
    <section aria-labelledby="preferences-title" className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id="preferences-title" className="text-xl font-medium">
          {t('interfacePreferences')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('interfacePreferencesHint')}</p>
      </header>
      <section
        aria-labelledby="appearance-title"
        className="flex flex-col gap-5 rounded-2xl border p-4 sm:p-6"
      >
        <h3 id="appearance-title" className="text-lg font-medium">
          {t('appearance')}
        </h3>
        <SelectField
          label={t('theme')}
          value={theme ?? 'system'}
          onValueChange={(value) => {
            setTheme(value);
            setPreferences({ preferredTheme: value });
          }}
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
      <section
        aria-labelledby="photo-browsing-title"
        className="flex flex-col gap-5 rounded-2xl border p-4 sm:p-6"
      >
        <h3 id="photo-browsing-title" className="text-lg font-medium">
          {t('photoBrowsing')}
        </h3>
        <PreferenceSwitch name="immersiveBrowsing" />
        <PreferenceSwitch name="showPhotoTimeline" />
        <PreferenceSwitch name="showDateGrouping" />
        <PreferenceSwitch name="showFavoriteIndicators" />
      </section>
      <section
        aria-labelledby="keyboard-title"
        className="flex flex-col gap-5 rounded-2xl border p-4 sm:p-6"
      >
        <h3 id="keyboard-title" className="text-lg font-medium">
          {t('keyboard')}
        </h3>
        <PreferenceSwitch name="keyboardShortcuts" />
        <ShortcutReference />
      </section>
      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" className="self-start rounded-full">
            {t('restoreDefaults')}
          </Button>
        </DialogTrigger>
        <DialogContent morphFrom="shell" placement="bottom" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t('restoreDefaults')}</DialogTitle>
            <DialogDescription>{t('restoreDefaultsHint')}</DialogDescription>
          </DialogHeader>
          <ConfirmationFooter
            label={t('restoreDefaults')}
            busy={false}
            destructive={false}
            onConfirm={() => {
              setPreferences(interfaceDefaults);
              setTheme(interfaceDefaults.preferredTheme);
              setResetOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </section>
  );
}
