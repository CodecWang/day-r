'use client';

import { History, RotateCcw, Upload } from 'lucide-react';
import { hasLocale, useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useEffect, useState, type ReactNode } from 'react';

import { EmptyState, EmptyText, ErrorNotice, ErrorState, MediaError } from '@/components/feedback';
import { SelectField } from '@/components/form-controls';
import {
  ActionButton,
  AlbumGridSkeleton,
  InlineLoading,
  PeopleSkeleton,
  PhotoGridSkeleton,
  SectionSkeleton,
} from '@/components/loading';
import { PhotoViewerLoading } from '@/components/photo-viewer/photo-viewer-loading';
import { TaskProgress } from '@/components/tasks/tasks';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useNotify } from '@/components/ui/sonner';
import { localeNames, locales } from '@/i18n/config';
import { ApiError, NetworkError } from '@/lib/api/client';
import { useAppStore } from '@/lib/store';
import labels from '@/messages/feedback-playground.json';
import { tagNameSchema } from '@day-r/dto';

function RetrySample({ children }: { children: (retry: () => void) => ReactNode }) {
  const [recovered, setRecovered] = useState(false);
  const t = useTranslations();
  const copy = labels[useLocale()];
  if (!recovered) return children(() => setRecovered(true));
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <output className="text-sm">{copy.recovered}</output>
      <Button variant="outline" className="rounded-full" onClick={() => setRecovered(false)}>
        <RotateCcw data-icon="inline-start" />
        {t('reset')}
      </Button>
    </div>
  );
}

function LoadingSamples() {
  const copy = labels[useLocale()];
  const t = useTranslations();
  const [duration, setDuration] = useState(600);
  const [action, setAction] = useState<'save' | 'upload' | 'done' | null>(null);
  const pending = action === 'save' || action === 'upload';
  const [sample, setSample] = useState('photos');
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setAction('done'), duration);
    return () => clearTimeout(timer);
  }, [pending, duration]);
  const samples = [
    { value: 'photos', label: t('photos'), preview: <PhotoGridSkeleton /> },
    { value: 'albums', label: t('albums'), preview: <AlbumGridSkeleton grouped /> },
    { value: 'people', label: t('people.title'), preview: <PeopleSkeleton /> },
    { value: 'card', label: copy.card, preview: <SectionSkeleton /> },
    { value: 'list', label: copy.list, preview: <SectionSkeleton variant="list" /> },
    { value: 'text', label: copy.text, preview: <SectionSkeleton variant="text" /> },
  ];
  return (
    <section className="flex flex-col gap-4" aria-labelledby="loading-samples">
      <h2 id="loading-samples" className="text-lg font-medium">
        {copy.loading}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={copy.delay}
          value={String(duration)}
          disabled={pending}
          onValueChange={(value) => setDuration(Number(value))}
          options={[80, 600, 2000].map((ms) => ({ value: String(ms), label: `${ms} ms` }))}
        />
        <SelectField
          label="Skeleton"
          value={sample}
          options={samples}
          disabled={pending}
          onValueChange={(value) => {
            setSample(value);
            setAction(null);
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ActionButton
          className="rounded-full"
          disabled={pending}
          busy={action === 'save'}
          onClick={() => setAction('save')}
        >
          {t('save')}
        </ActionButton>
        <ActionButton
          className="rounded-full"
          variant="outline"
          icon={Upload}
          busy={action === 'upload'}
          disabled={pending}
          onClick={() => setAction('upload')}
        >
          {t('upload')}
        </ActionButton>
        {pending ? <InlineLoading compact /> : <EmptyText>{copy.simulate}</EmptyText>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="h-56 overflow-auto rounded-2xl border p-3" key={action}>
          {action === 'done' ? (
            <div className="flex h-full flex-col items-center justify-center gap-3">
              <output>{copy.complete}</output>
              <Button className="rounded-full" variant="outline" onClick={() => setAction(null)}>
                {t('reset')}
              </Button>
            </div>
          ) : (
            samples.find((item) => item.value === sample)?.preview
          )}
        </div>
        <div className="dark flex h-56 flex-col items-center justify-end gap-3 rounded-2xl bg-background p-4 text-foreground">
          {pending && <PhotoViewerLoading />}
          <span className="text-sm tabular-nums">12 / 300</span>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TaskProgress task={{ status: 'running', processed: 68, total: 100 }} />
        <TaskProgress task={{ status: 'pending', processed: 0, total: 0 }} />
      </div>
    </section>
  );
}

function ToastSamples() {
  const t = useTranslations();
  const copy = labels[useLocale()];
  const notify = useNotify();
  const samples = {
    success: () => notify.success('demo-success', t('errors.coverSet')),
    info: () => notify.info('demo-info', t('scanSubmitted')),
    warning: () => notify.warning('demo-warning', t('dropImagesOnly')),
    error: () => notify.error('demo-error', t('errors.cover'), new ApiError(503, 'Demo')),
  };
  return (
    <div className="flex flex-wrap gap-2">
      {(['success', 'info', 'warning', 'error'] as const).map((tone) => (
        <Button key={tone} variant="outline" className="rounded-full" onClick={samples[tone]}>
          {copy[tone]}
        </Button>
      ))}
      <Button
        className="rounded-full"
        onClick={() => Object.values(samples).forEach((show) => show())}
      >
        {copy.burst}
      </Button>
      <Button
        variant="outline"
        className="rounded-full"
        onClick={() => {
          for (let i = 0; i < 3; i++) samples.warning();
        }}
      >
        {copy.repeat}
      </Button>
      <Button variant="ghost" className="rounded-full" onClick={() => notify.dismiss()}>
        {copy.clear}
      </Button>
    </div>
  );
}

function FieldSamples() {
  const t = useTranslations();
  const copy = labels[useLocale()];
  const [name, setName] = useState('');
  const [count, setCount] = useState('11');
  const parsed = tagNameSchema.safeParse(name);
  const error = !parsed.success
    ? t('photoAttributes.invalidTagName')
    : parsed.data.toLowerCase() === 'dayr'
      ? t('photoAttributes.tagNameExists')
      : null;
  const overLimit = !Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > 10;
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor="sample-tag">{t('photoAttributes.tagName')}</FieldLabel>
        <Input
          id="sample-tag"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? 'tag-error' : undefined}
        />
        {error && <FieldError id="tag-error">{error}</FieldError>}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => setName('DayR')}
          >
            {copy.conflict}
          </Button>
          <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setName('')}>
            {t('reset')}
          </Button>
        </div>
      </Field>
      <Field data-invalid={overLimit}>
        <FieldLabel htmlFor="sample-count">{copy.count}</FieldLabel>
        <Input
          id="sample-count"
          type="number"
          value={count}
          onChange={(event) => setCount(event.target.value)}
          aria-invalid={overLimit}
          aria-describedby={overLimit ? 'count-error' : undefined}
        />
        {overLimit && <FieldError id="count-error">{t('uploadLimit')}</FieldError>}
      </Field>
    </div>
  );
}

export default function Playground() {
  const t = useTranslations();
  const locale = useLocale();
  const copy = labels[locale];
  const { theme, setTheme } = useTheme();
  const material = useAppStore((state) => state.material);
  const setPreferences = useAppStore((state) => state.setPreferences);
  const [revision, setRevision] = useState(0);
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-8 sm:px-8">
      <header className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Feedback Playground</h1>
        <p className="text-sm text-muted-foreground">{copy.hint}</p>
        <div className="material-surface grid gap-4 rounded-2xl border p-4 md:grid-cols-3 md:gap-8">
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
          <SelectField
            label={t('material')}
            value={material}
            onValueChange={(value) => {
              if (value === 'glass' || value === 'solid') setPreferences({ material: value });
            }}
            options={[
              { value: 'glass', label: t('materialGlass') },
              { value: 'solid', label: t('materialSolid') },
            ]}
          />
        </div>
      </header>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Toast</h2>
        <ToastSamples />
      </section>
      <LoadingSamples />
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">{copy.alerts}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Alert variant="success">{t('saved')}</Alert>
          <Alert variant="info">{t('scanSubmitted')}</Alert>
          <Alert variant="warning">{t('cleanupPending', { count: 3 })}</Alert>
          <Alert>{t('errors.denied')}</Alert>
        </div>
        <RetrySample>
          {(retry) => <ErrorNotice error={new ApiError(503, 'Demo')} retry={retry} />}
        </RetrySample>
      </section>
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-medium">{copy.states}</h2>
          <Button
            className="rounded-full"
            variant="outline"
            onClick={() => setRevision((value) => value + 1)}
          >
            <RotateCcw data-icon="inline-start" />
            {copy.replay}
          </Button>
        </div>
        <div key={revision} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <EmptyState
            illustration="photos"
            title={t('emptyPhotos')}
            description={t('emptyPhotosHint')}
          />
          <EmptyState
            illustration="albums"
            title={t('emptyAlbums')}
            description={t('emptyAlbumsHint')}
          />
          <EmptyState
            illustration="search"
            title={t('photoSearch.empty')}
            description={t('photoSearch.emptyHint')}
          />
          <EmptyState
            illustration="cat"
            title={t('emptyExplore')}
            description={t('emptyExploreHint')}
          />
          <EmptyState
            illustration="ai"
            title={t('recognition.setupTitle')}
            description={t('recognition.privacy')}
          />
          <RetrySample>
            {(retry) => <ErrorState error={new NetworkError('Demo')} retry={retry} />}
          </RetrySample>
          <ErrorState error={new ApiError(404, 'Demo')} />
          <div className="lg:col-span-2">
            <EmptyState
              illustration="not-found"
              title={t('errors.pageMissing')}
              description={t('errors.pageMissingHint')}
            />
          </div>
        </div>
        <div className="grid items-center gap-3 rounded-2xl border p-4 text-center sm:grid-cols-3">
          <EmptyState icon={History} title={t('noTasks')} />
          <EmptyText>{t('noSubdirectories')}</EmptyText>
          <span className="text-sm text-muted-foreground">{t('noExif')}</span>
        </div>
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">{copy.fields}</h2>
        <FieldSamples />
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">{copy.media}</h2>
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <div className="relative grid size-40 place-items-center overflow-hidden rounded-2xl border">
            <RetrySample>{(retry) => <MediaError thumbnail retry={retry} />}</RetrySample>
          </div>
          <div className="dark grid min-h-40 place-items-center rounded-2xl bg-background p-4 text-foreground">
            <RetrySample>{(retry) => <MediaError retry={retry} />}</RetrySample>
          </div>
        </div>
      </section>
    </div>
  );
}
