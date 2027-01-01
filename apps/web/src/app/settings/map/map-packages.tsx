'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import Link from 'next/link';
import { Tabs } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@/components/ui/combobox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { ApiError, queryString, request } from '@/lib/api/client';
import { formatFileSize } from '@/lib/file-size';
import {
  mapPackagesSchema,
  type MapPackageAction,
  type MapPackages,
  type MapFile,
} from '@day-r/dto';

import { SettingsTabList } from '../settings-tab-list';
import { useSettingsAnchor } from '../use-settings-anchor';

type Operation = MapPackageAction | { action: 'import'; file: File; meta: MapFile };
type CatalogItem = MapPackages['catalog'][number];
type Confirmation =
  | { action: 'download'; item: CatalogItem }
  | { action: 'remove'; item: MapPackages['installed'][number] };

function packageErrorKey(message?: string) {
  switch (message) {
    case 'Map package checksum mismatch':
    case 'Incomplete map package':
    case 'Map package exceeds declared size':
    case 'Incomplete map layer':
    case 'Oversized map layer':
      return 'verificationFailed';
    case 'Invalid PMTiles v3 file':
    case 'Invalid administrative GeoJSON file':
    case 'Invalid map package metadata':
    case 'Expected a map file':
      return 'invalidPackage';
    default:
      return undefined;
  }
}

async function run(operation: Operation) {
  if (operation.action === 'import') {
    return request(`/map/import?${queryString(operation.meta)}`, mapPackagesSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: operation.file,
    });
  }
  return request('/map/packages', mapPackagesSchema, {
    method: 'POST',
    body: JSON.stringify(operation),
  });
}

export function MapPackagesPanel({
  children,
  showTiles,
}: {
  children: React.ReactNode;
  showTiles: boolean;
}) {
  const t = useTranslations('mapSettings');
  const common = useTranslations();
  const format = useFormatter();
  const size = (bytes: number) => formatFileSize(bytes, format);
  const client = useQueryClient();
  const [confirm, setConfirm] = useState<Confirmation>();
  const confirmTriggerRef = useRef<HTMLButtonElement>(null);
  const packagesRef = useRef<HTMLElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const [credit, setCredit] = useState('');
  const [creditTouched, setCreditTouched] = useState(false);
  const invalidCredit = creditTouched && !credit.trim();
  const [category, setCategory] = useState<MapFile['kind']>('tiles');
  const [selectedId, setSelectedId] = useState<string>();
  const showPackages = category === 'boundaries' || showTiles;
  function showCategory(kind: MapFile['kind']) {
    setCategory(kind);
    setSelectedId(undefined);
  }
  function closeImport() {
    setImportOpen(false);
    setFile(undefined);
    setCredit('');
    setCreditTouched(false);
  }
  const query = useQuery<MapPackages>({
    queryKey: ['map-packages'],
    enabled: (query) => showPackages || !!query.state.data?.job,
    queryFn: async ({ signal }) => {
      const current = client.getQueryData<MapPackages>(['map-packages']);
      if (current?.job && current.job.state !== 'failed') {
        const job = await request(
          '/map/packages/progress',
          mapPackagesSchema.shape.job.unwrap().nullable(),
          { signal },
        );
        if (job) return { ...current, job };
      }
      return request('/map/packages', mapPackagesSchema, { signal });
    },
    refetchInterval: ({ state }) =>
      state.data?.job && state.data.job.state !== 'failed' ? 750 : false,
  });
  const data = query.data;
  useSettingsAnchor('map-packages', showTiles && !query.isPending);
  const signature = JSON.stringify(data?.installed);
  useEffect(() => {
    if (!signature) return;
    for (const key of ['map-source', 'photos', 'photo'])
      void client.invalidateQueries({ queryKey: [key] });
  }, [client, signature]);
  const mutation = useMutation({
    mutationFn: run,
    onSuccess: (result, operation) => {
      client.setQueryData(['map-packages'], result);
      setConfirm(undefined);
      if (operation.action === 'download') setSelectedId(undefined);
      if (operation.action === 'import') {
        showCategory(operation.meta.kind);
        closeImport();
      }
    },
    onError: () => void query.refetch(),
  });
  const job = data?.job;
  const busy = mutation.isPending || (!!job && job.state !== 'failed');
  const installed = data?.installed.filter((item) => item.kind === category) ?? [];
  const catalog = data?.catalog.filter((item) => item.kind === category) ?? [];
  const available = catalog.filter(
    (entry) => !installed.some((item) => item.id === entry.id && item.sha256 === entry.sha256),
  );
  const selected = available.find((item) => item.id === selectedId) ?? null;
  const extension = category === 'tiles' ? '.pmtiles' : '.geojson';
  const invalidFile = file && (!file.name.toLowerCase().endsWith(extension) || !file.size);
  const errorKey =
    mutation.error instanceof ApiError && mutation.error.status === 400
      ? packageErrorKey(mutation.error.message)
      : undefined;
  const error = <ErrorNotice error={mutation.error} message={errorKey && t(errorKey)} />;
  const progress =
    job &&
    (job.state === 'failed' ? (
      <Alert>
        {t('failure', { id: job.id })} {t(packageErrorKey(job.error) ?? 'installationHelp')}
      </Alert>
    ) : (
      <div className="flex flex-col items-start gap-2 text-sm">
        <output className="tabular-nums">
          {t(job.state, { id: job.id })} · {size(job.received)} / {size(job.bytes)}
        </output>
        <Progress value={job.received} max={job.bytes} aria-label={t(job.state, { id: job.id })} />
        <Button
          className="rounded-full"
          variant="outline"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate({ action: 'cancel' })}
        >
          {common('cancel')}
        </Button>
      </div>
    ));
  const packages = (
    <section
      ref={packagesRef}
      tabIndex={-1}
      id="map-packages"
      aria-label={t(category === 'tiles' ? 'tilePackages' : 'boundaries')}
      className="flex scroll-mt-20 flex-col gap-5"
    >
      {category === 'boundaries' && (
        <p className="text-sm text-muted-foreground">{t('boundaryGuide')}</p>
      )}
      {query.isPending && <SectionSkeleton />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {!confirm && !importOpen && error}
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" className="rounded-full">
          <Link href="/settings/overview#map-storage">{t('manageStorage')}</Link>
        </Button>
        <Dialog
          open={importOpen}
          dismissDisabled={mutation.isPending}
          onOpenChange={(open) => {
            mutation.reset();
            if (open) setImportOpen(true);
            else closeImport();
          }}
        >
          <DialogTrigger asChild>
            <Button variant="outline" className="rounded-full" disabled={!data || busy}>
              {t('local')}
            </Button>
          </DialogTrigger>
          {data && (
            <DialogContent morphFrom="shell">
              <DialogHeader>
                <DialogTitle>{t('local')}</DialogTitle>
                <DialogDescription>
                  {t(category === 'tiles' ? 'tileFormat' : 'boundaryFormat')}
                </DialogDescription>
              </DialogHeader>
              <form
                id="map-import"
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!file || busy || invalidFile || !credit.trim() || file.size > data.freeBytes)
                    return;
                  mutation.mutate({
                    action: 'import',
                    file,
                    meta: {
                      id: `local-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`,
                      kind: category,
                      name: file.name.slice(0, 100),
                      bytes: file.size,
                      version: new Date(file.lastModified).toISOString().slice(0, 10),
                      attribution: credit.trim(),
                    },
                  });
                }}
              >
                <FieldGroup>
                  <Field data-invalid={!!invalidFile}>
                    <FieldLabel htmlFor="map-file">{t('file')}</FieldLabel>
                    <Input
                      id="map-file"
                      type="file"
                      accept={extension}
                      aria-invalid={!!invalidFile}
                      aria-describedby={file ? 'map-file-description' : undefined}
                      required
                      disabled={busy}
                      onChange={(event) => {
                        mutation.reset();
                        setFile(event.target.files?.[0]);
                      }}
                    />
                    {file &&
                      (invalidFile ? (
                        <FieldError id="map-file-description">
                          {t('invalid', { extension })}
                        </FieldError>
                      ) : file.size > data.freeBytes ? (
                        <Alert>
                          <span id="map-file-description">{t('space')}</span>
                        </Alert>
                      ) : (
                        <FieldDescription id="map-file-description" className="wrap-anywhere">
                          {file.name} · {t(category)} · {size(file.size)}
                        </FieldDescription>
                      ))}
                  </Field>
                  <Field data-invalid={invalidCredit}>
                    <FieldLabel htmlFor="map-credit">{t('credit')}</FieldLabel>
                    <Input
                      id="map-credit"
                      required
                      aria-invalid={invalidCredit}
                      aria-describedby={invalidCredit ? 'map-credit-error' : undefined}
                      maxLength={500}
                      value={credit}
                      disabled={busy}
                      onBlur={() => setCreditTouched(true)}
                      onChange={(event) => {
                        setCredit(event.target.value);
                        setCreditTouched(true);
                        if (mutation.isError) mutation.reset();
                      }}
                    />
                    {invalidCredit && (
                      <FieldError id="map-credit-error">{t('creditRequired')}</FieldError>
                    )}
                  </Field>
                </FieldGroup>
              </form>
              {error}
              <DialogFooter>
                <DialogClose asChild>
                  <Button className="rounded-full" variant="outline" disabled={mutation.isPending}>
                    {common('cancel')}
                  </Button>
                </DialogClose>
                <ActionButton
                  type="submit"
                  form="map-import"
                  className="rounded-full"
                  disabled={
                    busy || !file || invalidFile || file.size > data.freeBytes || !credit.trim()
                  }
                  busy={mutation.isPending && mutation.variables.action === 'import'}
                >
                  {t('import')}
                </ActionButton>
              </DialogFooter>
            </DialogContent>
          )}
        </Dialog>
      </div>
      {data && (
        <>
          {progress}
          <Separator />
          <div className="flex flex-col gap-4">
            <h3 className="font-medium">{t('installed')}</h3>
            {!installed.length && (
              <p className="text-sm text-muted-foreground">
                {t(category === 'tiles' ? 'noTiles' : 'noBoundaries')}
              </p>
            )}
            {installed.map((item) => (
              <div key={item.id} className="flex items-start gap-3 text-sm">
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <p className="font-medium">
                    {item.name}
                    {item.active && ` · ${t('active')}`}
                  </p>
                  <p className="text-muted-foreground">
                    {item.version} · {size(item.bytes)} · {item.attribution}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 @md:flex-row">
                  {category === 'tiles' && (
                    <Button
                      variant="outline"
                      className="rounded-full"
                      disabled={busy}
                      onClick={() =>
                        mutation.mutate({ action: 'select', id: item.active ? null : item.id })
                      }
                    >
                      {t(item.active ? 'deactivate' : 'use')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    className="rounded-full"
                    disabled={busy}
                    onClick={(event) => {
                      confirmTriggerRef.current = event.currentTarget;
                      mutation.reset();
                      setConfirm({ action: 'remove', item });
                    }}
                  >
                    {t('remove')}
                  </Button>
                </div>
              </div>
            ))}
            <Separator />
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">{t('catalog')}</h3>
                <ActionButton
                  variant="ghost"
                  size="sm"
                  className="rounded-full"
                  busy={query.isFetching && !busy}
                  disabled={busy}
                  onClick={() => void query.refetch()}
                >
                  {common('refresh')}
                </ActionButton>
              </div>
              <p className="text-xs wrap-anywhere text-muted-foreground">
                <span aria-hidden>* </span>
                {data.catalogSource === 'custom'
                  ? t('customCatalogNote')
                  : `${t(category === 'tiles' ? 'tileSources' : 'boundarySources')} ${t('catalogNote')}`}
              </p>
            </div>
            {available.length ? (
              <Combobox<CatalogItem>
                items={available}
                value={selected}
                itemToStringLabel={(item) => item.name}
                isItemEqualToValue={(item, value) => item.id === value.id}
                filter={(item, query) =>
                  `${item.name} ${item.id} ${t(item.kind)} ${item.id.startsWith('cn-') ? '中国大陆 China' : ''}`
                    .toLowerCase()
                    .includes(query.trim().toLowerCase())
                }
                onValueChange={(item) => setSelectedId(item?.id)}
                onInputValueChange={(_, details) => {
                  if (details.reason === 'input-change') setSelectedId(undefined);
                }}
              >
                <ComboboxInput
                  aria-label={t('find')}
                  placeholder={t('find')}
                  triggerLabel={t('catalog')}
                  showClear
                />
                <ComboboxContent>
                  <ComboboxEmpty>{t('noResults')}</ComboboxEmpty>
                  <ComboboxList aria-label={t('catalog')}>
                    {(item: CatalogItem) => (
                      <ComboboxItem key={item.id} value={item}>
                        <span className="min-w-0 flex-1 wrap-anywhere">{item.name}</span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          {size(item.bytes)}
                        </span>
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </ComboboxContent>
              </Combobox>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t(catalog.length ? 'current' : 'empty')}
              </p>
            )}
            {selected && (
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="min-w-0 wrap-anywhere">
                  <p className="text-muted-foreground">
                    {selected.version} · {size(selected.bytes)} · {new URL(selected.url).host}
                  </p>
                  {selected.bytes > data.freeBytes && <p>{t('space')}</p>}
                </div>
                <Button
                  variant="outline"
                  className="rounded-full"
                  disabled={busy || selected.bytes > data.freeBytes}
                  onClick={(event) => {
                    confirmTriggerRef.current = event.currentTarget;
                    mutation.reset();
                    setConfirm({ action: 'download', item: selected });
                  }}
                >
                  {job?.id === selected.id && job.state === 'failed'
                    ? common('retry')
                    : t(data.installed.some(({ id }) => id === selected.id) ? 'update' : 'install')}
                </Button>
              </div>
            )}
          </div>
          <Dialog
            open={!!confirm}
            dismissDisabled={mutation.isPending}
            onOpenChange={(open) => {
              if (!open) {
                mutation.reset();
                setConfirm(undefined);
              }
            }}
          >
            {confirm && (
              <DialogContent
                morphFrom="shell"
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  const trigger = confirmTriggerRef.current;
                  const target =
                    trigger?.isConnected && !trigger.disabled ? trigger : packagesRef.current;
                  target?.focus({ preventScroll: true });
                }}
              >
                <DialogHeader>
                  <DialogTitle className="wrap-anywhere">
                    {t(confirm.action)} · {confirm.item.name}
                  </DialogTitle>
                  <DialogDescription className="wrap-anywhere">
                    {confirm.action === 'download'
                      ? t('consent', {
                          activation: t(
                            confirm.item.kind === 'tiles' ? 'activateTiles' : 'activateBoundaries',
                          ),
                          url:
                            confirm.item.layers?.map(({ url }) => url).join(' · ') ??
                            confirm.item.url,
                        })
                      : t('removeHint')}
                  </DialogDescription>
                </DialogHeader>
                <p className="text-sm wrap-anywhere">
                  {confirm.item.version} · {size(confirm.item.bytes)} · {confirm.item.attribution}
                </p>
                <p className="font-mono text-xs wrap-anywhere">SHA-256: {confirm.item.sha256}</p>
                {error}
                <DialogFooter>
                  <DialogClose asChild>
                    <Button
                      className="rounded-full"
                      variant="outline"
                      disabled={mutation.isPending}
                    >
                      {common('cancel')}
                    </Button>
                  </DialogClose>
                  <ActionButton
                    className="rounded-full"
                    variant={confirm.action === 'remove' ? 'destructive' : 'default'}
                    busy={mutation.isPending}
                    disabled={busy}
                    onClick={() => {
                      if (confirm.action === 'remove')
                        mutation.mutate({ action: 'remove', id: confirm.item.id });
                      else {
                        const { id, sha256, url, bytes } = confirm.item;
                        mutation.mutate({ action: 'download', id, sha256, url, bytes });
                      }
                    }}
                  >
                    {t(confirm.action)}
                  </ActionButton>
                </DialogFooter>
              </DialogContent>
            )}
          </Dialog>
        </>
      )}
    </section>
  );
  return (
    <Tabs.Root
      value={category}
      onValueChange={(value) => {
        if (value === 'tiles' || value === 'boundaries') showCategory(value);
      }}
      className="@container flex min-w-0 flex-col gap-5"
    >
      <SettingsTabList
        labelledBy="map-settings"
        tabs={[
          { value: 'tiles', label: t('source') },
          { value: 'boundaries', label: t('boundaries') },
        ]}
      />
      <Tabs.Content
        value="tiles"
        forceMount
        className="flex min-w-0 flex-col gap-5 data-[state=inactive]:hidden"
      >
        {children}
        {category === 'tiles' && (showTiles ? packages : progress)}
      </Tabs.Content>
      <Tabs.Content value="boundaries" className="min-w-0">
        {category === 'boundaries' && packages}
      </Tabs.Content>
    </Tabs.Root>
  );
}
