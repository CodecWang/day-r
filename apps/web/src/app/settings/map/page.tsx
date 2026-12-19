'use client';

import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { useSession } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { useLocalMap } from '@/hooks/use-library';
import {
  type MapSource,
  streets,
  terrain,
  validTileProvider,
  type TileProvider,
} from '@/lib/map-source';
import { useAppStore } from '@/lib/store';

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
  return (
    <section aria-labelledby="map-settings" className="flex flex-col gap-5">
      <h2 id="map-settings" className="text-xl font-medium">
        {common('places.map')}
      </h2>
      <MapSourcePicker key={JSON.stringify(source)} source={source} />
      {user.systemAdmin && user.role === 'OWNER' && (
        <>
          <Separator />
          <MapPackagesPanel />
        </>
      )}
    </section>
  );
}

function MapSourcePicker({ source }: { source: MapSource }) {
  const t = useTranslations('mapSettings');
  const common = useTranslations();
  const save = useAppStore((state) => state.setPreferences);
  const local = useLocalMap();
  const online = typeof source === 'object' ? source : null;
  const [mode, setMode] = useState(typeof source === 'string' ? source : 'online');
  const [service, setService] = useState(
    online
      ? (providers.find(
          ({ value }) => value.url === online.url && value.attribution === online.attribution,
        )?.id ?? 'custom')
      : providers[0].id,
  );
  const [url, setUrl] = useState(service === 'custom' ? (online?.url ?? '') : '');
  const [credit, setCredit] = useState(service === 'custom' ? (online?.attribution ?? '') : '');
  const candidate = providers.find(({ id }) => id === service)?.value ?? {
    url: url.trim(),
    attribution: credit.trim(),
  };
  const valid = validTileProvider(candidate);
  const unchanged = online?.url === candidate.url && online.attribution === candidate.attribution;
  const current = online
    ? new URL(online.url).host
    : source === 'offline' && local.data
      ? local.data.name
      : common('places.offline');

  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="map-mode">{t('source')}</FieldLabel>
        <Select
          value={mode}
          onValueChange={(value) => {
            setMode(value);
            if (value === 'overview' || value === 'offline') save({ mapSource: value });
          }}
        >
          <SelectTrigger id="map-mode" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="overview">{t('overview')}</SelectItem>
              <SelectItem value="offline">{t('tiles')}</SelectItem>
              <SelectItem value="online">{t('online')}</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <FieldDescription>{t('personal', { current })}</FieldDescription>
        {mode === 'offline' && local.data === null && (
          <FieldDescription>{t('fallback')}</FieldDescription>
        )}
        <ErrorNotice error={local.error} retry={() => void local.refetch()} />
      </Field>
      {mode === 'online' && (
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
              <Field>
                <FieldLabel htmlFor="tile-url">{t('url')}</FieldLabel>
                <Input
                  id="tile-url"
                  type="url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://tiles.example.org/{z}/{x}/{y}.png"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                />
                <FieldDescription>{t('urlHint')}</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="tile-credit">{t('credit')}</FieldLabel>
                <Input
                  id="tile-credit"
                  maxLength={500}
                  value={credit}
                  onChange={(event) => setCredit(event.target.value)}
                />
              </Field>
            </>
          )}
          {valid ? (
            <div className="flex flex-col items-start gap-3 text-sm">
              <p className="wrap-anywhere">{candidate.attribution}</p>
              {!unchanged && (
                <p className="wrap-anywhere text-muted-foreground">
                  {t('onlineConsent', { host: new URL(candidate.url).host })}
                </p>
              )}
              <Button
                className="rounded-full"
                disabled={unchanged}
                onClick={() => save({ mapSource: candidate })}
              >
                {t(unchanged ? 'active' : 'enableOnline')}
              </Button>
            </div>
          ) : (
            <output className="text-sm text-muted-foreground">
              {t('invalidSource', { z: '{z}', x: '{x}', y: '{y}' })}
            </output>
          )}
        </>
      )}
    </FieldGroup>
  );
}
