'use client';

import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useState, useSyncExternalStore } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { InlineLoading } from '@/components/loading';
import { useSession } from '@/components/session';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useLocalMap } from '@/hooks/use-library';
import {
  type MapSource,
  streets,
  terrain,
  tileUrlError,
  type TileProvider,
} from '@/lib/map-source';
import { useAppStore } from '@/lib/store';

import { ChoiceGroup } from '../choice-group';

const MapPackagesPanel = dynamic(() =>
  import('./map-packages').then((module) => module.MapPackagesPanel),
);

const providers: { id: string; label: string; value: TileProvider }[] = [
  { id: 'streets', label: 'OpenStreetMap', value: streets },
  { id: 'terrain', label: 'OpenTopoMap', value: terrain },
];

export default function MapSettings() {
  const common = useTranslations();
  const { user } = useSession();
  const source = useAppStore((state) => state.mapSource);
  const canManage = user.systemAdmin && user.role === 'OWNER';
  return (
    <section aria-labelledby="map-settings" className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h2 id="map-settings" className="text-xl font-medium">
          {common('places.map')}
        </h2>
        <p className="text-sm text-muted-foreground">{common('mapSettings.hint')}</p>
      </header>
      <MapSourcePicker source={source} canManage={canManage} />
    </section>
  );
}

function subscribeToHashChange(update: () => void) {
  window.addEventListener('hashchange', update);
  return () => window.removeEventListener('hashchange', update);
}

function MapSourcePicker({ source, canManage }: { source: MapSource; canManage: boolean }) {
  const t = useTranslations('mapSettings');
  const save = useAppStore((state) => state.setPreferences);
  const local = useLocalMap(source === 'offline');
  const online = typeof source === 'object' ? source : null;
  const [draftSource, setDraftSource] = useState<MapSource>();
  const fromDashboard = useSyncExternalStore(
    subscribeToHashChange,
    () => window.location.hash === '#map-packages',
    () => false,
  );
  if (draftSource !== undefined && draftSource !== source) setDraftSource(undefined);
  const mode = typeof source === 'object' || draftSource === source ? 'online' : source;
  function currentSource() {
    if (online) return `${t('online')} · ${new URL(online.url).host}`;
    if (source === 'overview') return t('overview');
    if (local.isPending) return <InlineLoading compact />;
    if (local.isError) return '—';
    return local.data ? `${t('tiles')} · ${local.data.name}` : t('fallback');
  }

  const picker = (
    <FieldGroup>
      <FieldSet className="min-w-0 gap-3">
        <FieldLegend variant="label" className={canManage ? 'sr-only' : undefined}>
          {t('source')}
        </FieldLegend>
        <ChoiceGroup
          label={t('source')}
          options={[
            { value: 'overview', label: t('overview') },
            { value: 'offline', label: t('tiles') },
            { value: 'online', label: t('online') },
          ]}
          value={mode}
          onChange={(value) => {
            if (fromDashboard) {
              window.history.replaceState(
                null,
                '',
                window.location.pathname + window.location.search,
              );
            }
            if (value === 'online') setDraftSource(source);
            else {
              setDraftSource(undefined);
              save({ mapSource: value });
            }
          }}
        />
        <FieldDescription>{t(`description.${mode}`)}</FieldDescription>
        <dl className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm" aria-live="polite">
          <dt className="text-muted-foreground">{t('currentSource')}</dt>
          <dd className="min-w-0 font-medium wrap-anywhere">{currentSource()}</dd>
        </dl>
        {source === 'offline' && (
          <ErrorNotice error={local.error} retry={() => void local.refetch()} />
        )}
      </FieldSet>
      {mode === 'online' && <OnlineProvider key={JSON.stringify(online)} online={online} />}
    </FieldGroup>
  );
  return canManage ? (
    <MapPackagesPanel showTiles={mode === 'offline' || fromDashboard}>{picker}</MapPackagesPanel>
  ) : (
    picker
  );
}

function OnlineProvider({ online }: { online: TileProvider | null }) {
  const t = useTranslations('mapSettings');
  const save = useAppStore((state) => state.setPreferences);
  const [service, setService] = useState(
    online
      ? (providers.find(
          ({ value }) => value.url === online.url && value.attribution === online.attribution,
        )?.id ?? 'custom')
      : providers[0].id,
  );
  const [url, setUrl] = useState(service === 'custom' ? (online?.url ?? '') : '');
  const [credit, setCredit] = useState(service === 'custom' ? (online?.attribution ?? '') : '');
  const [urlTouched, setUrlTouched] = useState(false);
  const [creditTouched, setCreditTouched] = useState(false);
  const candidate = providers.find(({ id }) => id === service)?.value ?? {
    url: url.trim(),
    attribution: credit.trim(),
  };
  const urlError = tileUrlError(candidate.url);
  const invalidUrl = urlTouched && !!urlError;
  const invalidCredit = creditTouched && !candidate.attribution;
  const valid = !urlError && !!candidate.attribution;
  const unchanged = online?.url === candidate.url && online.attribution === candidate.attribution;
  return (
    <>
      <Field>
        <FieldLabel htmlFor="map-service">{t('service')}</FieldLabel>
        <Select value={service} onValueChange={setService}>
          <SelectTrigger id="map-service" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {providers.map(({ id, label }) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
              <SelectItem value="custom">{t('custom')}</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      {service === 'custom' && (
        <>
          <Field data-invalid={invalidUrl}>
            <FieldLabel htmlFor="tile-url">{t('url')}</FieldLabel>
            <Input
              id="tile-url"
              type="url"
              required
              aria-invalid={invalidUrl}
              aria-describedby={invalidUrl ? 'tile-url-error tile-url-hint' : 'tile-url-hint'}
              autoComplete="off"
              spellCheck={false}
              placeholder="https://tiles.example.org/{z}/{x}/{y}.png"
              value={url}
              onBlur={() => setUrlTouched(true)}
              onChange={(event) => {
                setUrl(event.target.value);
                setUrlTouched(true);
              }}
            />
            {urlTouched && urlError && (
              <FieldError id="tile-url-error">
                {t(urlError, { z: '{z}', x: '{x}', y: '{y}' })}
              </FieldError>
            )}
            <FieldDescription id="tile-url-hint">{t('urlHint')}</FieldDescription>
          </Field>
          <Field data-invalid={invalidCredit}>
            <FieldLabel htmlFor="tile-credit">{t('credit')}</FieldLabel>
            <Input
              id="tile-credit"
              required
              aria-invalid={invalidCredit}
              aria-describedby={invalidCredit ? 'tile-credit-error' : undefined}
              maxLength={500}
              value={credit}
              onBlur={() => setCreditTouched(true)}
              onChange={(event) => {
                setCredit(event.target.value);
                setCreditTouched(true);
              }}
            />
            {invalidCredit && <FieldError id="tile-credit-error">{t('creditRequired')}</FieldError>}
          </Field>
        </>
      )}
      <div className="flex flex-col items-start gap-3 text-sm">
        {valid && <p className="wrap-anywhere">{candidate.attribution}</p>}
        {valid && !unchanged && (
          <p className="wrap-anywhere text-muted-foreground">
            {t('onlineConsent', { host: new URL(candidate.url).host })}
          </p>
        )}
        <Button
          className="rounded-full"
          variant={unchanged ? 'outline' : 'default'}
          disabled={!valid || unchanged}
          onClick={() => save({ mapSource: candidate })}
        >
          {t(unchanged ? 'active' : 'enableOnline')}
        </Button>
      </div>
    </>
  );
}
