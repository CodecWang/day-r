'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { Tabs } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { ApiError, queryString, request } from '@/lib/api';
import { formatFileSize } from '@/lib/file-size';
import {
  mapPackagesSchema,
  type MapPackageAction,
  type MapPackages,
  type MapFile,
} from '@day-r/dto';

type Operation = MapPackageAction | { action: 'import'; file: File; meta: MapFile };
const categories = ['tiles', 'boundaries'] as const;
type Confirmation =
  | { action: 'download'; item: MapPackages['catalog'][number] }
  | { action: 'remove'; item: MapPackages['installed'][number] };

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

export function MapPackagesPanel() {
  const t = useTranslations('mapSettings');
  const common = useTranslations();
  const format = useFormatter();
  const size = (bytes: number) => formatFileSize(bytes, format);
  const client = useQueryClient();
  const [confirm, setConfirm] = useState<Confirmation>();
  const [file, setFile] = useState<File>();
  const [credit, setCredit] = useState('');
  const [category, setCategory] = useState<MapFile['kind']>('tiles');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(10);
  function showCategory(kind: MapFile['kind']) {
    setCategory(kind);
    setSearch('');
    setLimit(10);
  }
  const fileRef = useRef<HTMLInputElement>(null);
  const query = useQuery({
    queryKey: ['map-packages'],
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
      if (operation.action === 'import') {
        showCategory(operation.meta.kind);
        if (fileRef.current) fileRef.current.value = '';
        setFile(undefined);
        setCredit('');
      }
    },
    onError: () => void query.refetch(),
  });
  const job = data?.job;
  const busy = mutation.isPending || (!!job && job.state !== 'failed');
  const installed = data?.installed.filter((item) => item.kind === category) ?? [];
  const active = installed.some((item) => item.active);
  const catalog = data?.catalog.filter((item) => item.kind === category) ?? [];
  const available = catalog.filter(
    (entry) => !installed.some((item) => item.id === entry.id && item.sha256 === entry.sha256),
  );
  const term = search.trim().toLowerCase();
  const matches = available.filter((entry) =>
    `${entry.name} ${entry.id} ${t(entry.kind)} ${entry.id.startsWith('cn-') ? '中国大陆 China' : ''}`
      .toLowerCase()
      .includes(term),
  );
  const importKind = file?.name.toLowerCase().endsWith('.pmtiles') ? 'tiles' : 'boundaries';
  const invalidFile = file && (!/\.(pmtiles|geojson)$/i.test(file.name) || !file.size);
  const error = (
    <ErrorNotice
      error={mutation.error}
      message={
        mutation.error instanceof ApiError && mutation.error.status === 400
          ? mutation.error.message
          : undefined
      }
    />
  );
  return (
    <section aria-labelledby="map-packages" className="flex flex-col gap-5">
      <h3 id="map-packages" className="font-medium">
        {t('packages')}
      </h3>
      <p className="text-sm text-muted-foreground">{t('privacy')}</p>
      {query.isPending && <SectionSkeleton />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {!confirm && error}
      {data && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm tabular-nums">
              {t('storage', {
                used: size(data.installed.reduce((sum, item) => sum + item.bytes, 0)),
                free: size(data.freeBytes),
              })}
            </p>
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
          {job &&
            (job.state === 'failed' ? (
              <Alert>
                {t('failure', { id: job.id })} {job.error}
              </Alert>
            ) : (
              <div className="flex flex-col items-start gap-2 text-sm">
                <output>
                  {t(job.state, { id: job.id })} · {size(job.received)} / {size(job.bytes)}
                </output>
                <Progress
                  value={job.received}
                  max={job.bytes}
                  aria-label={t(job.state, { id: job.id })}
                />
                <Button
                  className="rounded-full"
                  variant="outline"
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate({ action: 'cancel' })}
                >
                  {common('cancel')}
                </Button>
              </div>
            ))}
          <Separator />
          <Tabs.Root
            value={category}
            onValueChange={(value) => {
              if (value === 'tiles' || value === 'boundaries') showCategory(value);
            }}
            className="flex flex-col gap-4"
          >
            <Tabs.List
              aria-labelledby="map-packages"
              className="flex w-fit max-w-full rounded-full bg-muted p-1"
            >
              {categories.map((kind) => (
                <Tabs.Trigger key={kind} value={kind} asChild>
                  <Button
                    variant="ghost"
                    className="h-auto min-h-9 rounded-full whitespace-normal data-[state=active]:bg-background data-[state=active]:shadow-xs"
                  >
                    {t(kind === 'tiles' ? 'tiles' : 'recognition')}
                  </Button>
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <Tabs.Content key={category} value={category} className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                {t(category === 'tiles' ? 'tileGuide' : 'boundaryGuide')}
              </p>
              <h3 className="font-medium">{t('installed')}</h3>
              {category === 'tiles' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>{common('places.offline')} · Natural Earth</span>
                  {!active ? (
                    <span>{t('active')}</span>
                  ) : (
                    <Button
                      variant="outline"
                      className="rounded-full"
                      disabled={busy}
                      onClick={() => mutation.mutate({ action: 'select', id: null })}
                    >
                      {t('use')}
                    </Button>
                  )}
                </div>
              )}
              {category === 'boundaries' && !installed.length && (
                <p className="text-sm text-muted-foreground">{t('noBoundaries')}</p>
              )}
              {installed.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-medium">
                      {item.name} · {t(item.kind)} {item.active && `· ${t('active')}`}
                    </p>
                    <p className="text-muted-foreground">
                      {item.version} · {size(item.bytes)} · {item.attribution}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    {!item.active && (
                      <Button
                        variant="outline"
                        className="rounded-full"
                        disabled={busy}
                        onClick={() => mutation.mutate({ action: 'select', id: item.id })}
                      >
                        {t('use')}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      className="rounded-full"
                      disabled={busy}
                      onClick={() => {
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
                <h3 className="font-medium">{t('catalog')}</h3>
                <p className="text-xs wrap-anywhere text-muted-foreground">
                  <span aria-hidden>* </span>
                  {data.catalogSource === 'custom'
                    ? t('customCatalogNote')
                    : `${t(category === 'tiles' ? 'tileSources' : 'boundarySources')} ${t('catalogNote')}`}
                </p>
              </div>
              {!!available.length && (
                <>
                  <Input
                    type="search"
                    aria-label={t('find')}
                    placeholder={t('find')}
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setLimit(10);
                    }}
                  />
                  {!matches.length && (
                    <p className="text-sm text-muted-foreground">{t('noResults')}</p>
                  )}
                </>
              )}
              {!available.length && (
                <p className="text-sm text-muted-foreground">
                  {t(catalog.length ? 'current' : 'empty')}
                </p>
              )}
              {matches.slice(0, limit).map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-medium">
                      {item.name} · {t(item.kind)}
                    </p>
                    <p className="text-muted-foreground">
                      {item.version} · {size(item.bytes)} · {new URL(item.url).host}
                    </p>
                    {item.bytes > data.freeBytes && <p>{t('space')}</p>}
                  </div>
                  <Button
                    variant="outline"
                    className="rounded-full"
                    disabled={busy || item.bytes > data.freeBytes}
                    onClick={() => {
                      mutation.reset();
                      setConfirm({ action: 'download', item });
                    }}
                  >
                    {job?.id === item.id && job.state === 'failed'
                      ? common('retry')
                      : t(data.installed.some(({ id }) => id === item.id) ? 'update' : 'install')}
                  </Button>
                </div>
              ))}
              {matches.length > limit && (
                <Button
                  className="self-start rounded-full"
                  variant="ghost"
                  onClick={() => setLimit(limit + 30)}
                >
                  {t('more', { count: matches.length - limit })}
                </Button>
              )}
            </Tabs.Content>
          </Tabs.Root>
          <Separator />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!file || busy || invalidFile || !credit.trim() || file.size > data.freeBytes)
                return;
              mutation.mutate({
                action: 'import',
                file,
                meta: {
                  id: `local-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`,
                  kind: importKind,
                  name: file.name.slice(0, 100),
                  bytes: file.size,
                  version: new Date(file.lastModified).toISOString().slice(0, 10),
                  attribution: credit.trim(),
                },
              });
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="map-file">{t('local')}</FieldLabel>
                <Input
                  ref={fileRef}
                  id="map-file"
                  type="file"
                  accept=".pmtiles,.geojson"
                  disabled={busy}
                  onChange={(event) => setFile(event.target.files?.[0])}
                />
                <FieldDescription>{t('formats')}</FieldDescription>
              </Field>
              {file &&
                (invalidFile || file.size > data.freeBytes ? (
                  <Alert>{t(invalidFile ? 'invalid' : 'space')}</Alert>
                ) : (
                  <Field>
                    <FieldLabel htmlFor="map-credit">{t('credit')}</FieldLabel>
                    <Input
                      id="map-credit"
                      required
                      maxLength={500}
                      value={credit}
                      disabled={busy}
                      onChange={(event) => setCredit(event.target.value)}
                    />
                    <FieldDescription>
                      {file.name} · {t(importKind)} · {size(file.size)}
                    </FieldDescription>
                    <ActionButton
                      type="submit"
                      className="self-start rounded-full"
                      disabled={busy || !credit.trim()}
                      busy={mutation.isPending && mutation.variables.action === 'import'}
                    >
                      {t('import')}
                    </ActionButton>
                  </Field>
                ))}
            </FieldGroup>
          </form>
          <Dialog
            open={!!confirm}
            onOpenChange={(open) => {
              if (!open && !mutation.isPending) setConfirm(undefined);
            }}
          >
            {confirm && (
              <DialogContent morphFrom="shell">
                <DialogHeader>
                  <DialogTitle className="wrap-anywhere">
                    {t(confirm.action)} · {confirm.item.name}
                  </DialogTitle>
                  <DialogDescription className="wrap-anywhere">
                    {confirm.action === 'download'
                      ? t('consent', {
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
                    <Button className="rounded-full" variant="ghost" disabled={mutation.isPending}>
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
}
