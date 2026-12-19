'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Tabs } from 'radix-ui';
import { useState } from 'react';

import { ConfirmationFooter } from '@/components/confirmation-footer';
import { FaceProgress } from '@/components/face-progress';
import { EmptyState, ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionButton, InlineLoading, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { FieldDescription, FieldLegend, FieldSet } from '@/components/ui/field';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useFaceAction, useFaceSettings } from '@/hooks/use-people';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { faceModelSchema, type FaceModel, type FaceSettings } from '@day-r/dto';

const source =
  'https://media.githubusercontent.com/media/opencv/opencv_zoo/48b10fa505aeb51fbd127fc60a5c660040e823b7/models';
const files = {
  detector: ['face_detection_yunet', 'face_detection_yunet_2023mar.onnx', '233 KB'],
  standard: ['face_recognition_sface', 'face_recognition_sface_2021dec.onnx', '38.7 MB'],
  light: ['face_recognition_sface', 'face_recognition_sface_2021dec_int8.onnx', '9.9 MB'],
};

type ConfirmAction = 'disable' | 'clear' | 'uninstall';

function ModelControls({ settings }: { settings: FaceSettings }) {
  const { systemAdmin } = useSession().user;
  const t = useTranslations('recognition');
  const [selection, setSelection] = useState<FaceModel>();
  const model = selection ?? settings.model;
  const [confirm, setConfirm] = useState<ConfirmAction>();
  const preview = useQuery({
    queryKey: ['face-clear-preview'],
    queryFn: ({ signal }) => api.faceClearPreview(signal),
    enabled: confirm === 'clear',
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const [manualOpen, setManualOpen] = useState(false);
  const [invalidModels, setInvalidModels] = useState<FaceModel[]>([]);
  const mutation = useFaceAction();
  const invalid = invalidModels.includes(model);
  const installed = settings.installed.includes(model) && !invalid;
  const busy = settings.busy || mutation.isPending;
  const pending = mutation.isPending ? mutation.variables : undefined;
  const enable = (download: boolean) =>
    mutation.mutate(
      { action: 'enable', model, download },
      {
        onError: (error) => {
          if (installed && error instanceof ApiError && error.code === 'INVALID_FACE_MODEL') {
            setInvalidModels((models) => [...models, model]);
          }
        },
        onSuccess: () => {
          setInvalidModels((models) => models.filter((item) => item !== model));
          setManualOpen(false);
          setSelection(undefined);
        },
      },
    );
  const hasFaceData = settings.active !== null || settings.processed > 0;
  const empty =
    !settings.enabled &&
    !settings.installed.length &&
    !hasFaceData &&
    !settings.busy &&
    !settings.error;
  const canUninstall = systemAdmin && !settings.enabled && settings.installed.length > 0;
  const switching = settings.enabled && model !== settings.model;
  const needsSetup = !installed || !!settings.error;
  const canDownload = systemAdmin && needsSetup;
  const showApply = !settings.enabled || switching || !!settings.error;
  const selector = (
    <FieldSet className="min-w-0 gap-3">
      <FieldLegend variant="label" className={empty ? 'sr-only' : undefined}>
        {t('model')}
      </FieldLegend>
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={2}
        className={cn('max-w-full flex-wrap', empty && 'justify-center self-center')}
        aria-label={t('model')}
        value={model}
        disabled={mutation.isPending}
        onValueChange={(value) => {
          if (!value) return;
          mutation.reset();
          setSelection(faceModelSchema.parse(value));
        }}
      >
        {faceModelSchema.options.map((choice) => (
          <ToggleGroupItem
            key={choice}
            value={choice}
            className="group h-auto min-h-11 max-w-full gap-0 rounded-full px-4 whitespace-normal"
          >
            <span
              aria-hidden
              className="flex w-0 shrink-0 overflow-hidden text-success opacity-0 group-data-[state=on]:w-6 group-data-[state=on]:opacity-100 motion-safe:transition-[width,opacity] motion-safe:duration-200 motion-safe:ease-out"
            >
              <CheckCircle2 />
            </span>
            <span>{t(choice)}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FieldDescription>
        {t(invalid ? 'invalid' : installed ? 'installed' : 'missing')} · {files[model][2]} ·{' '}
        {t('platform')}
      </FieldDescription>
      {settings.active && settings.active !== model && (
        <FieldDescription>{t('rebuild')}</FieldDescription>
      )}
    </FieldSet>
  );
  function confirmation(action: ConfirmAction) {
    const clearing = action === 'clear';
    return (
      <Dialog
        open={confirm === action}
        onOpenChange={(open) => {
          if (mutation.isPending) return;
          mutation.reset();
          setConfirm(open ? action : undefined);
        }}
      >
        <DialogTrigger asChild>
          <Button
            className="rounded-full"
            variant={action === 'clear' ? 'destructive' : 'outline'}
            disabled={mutation.isPending || (action === 'uninstall' && settings.busy)}
          >
            {t(action)}
          </Button>
        </DialogTrigger>
        <DialogContent morphFrom="shell">
          <DialogHeader>
            <DialogTitle>{t(action)}</DialogTitle>
            <DialogDescription>{t(`${action}Hint`)}</DialogDescription>
          </DialogHeader>
          {clearing && (
            <>
              {preview.isFetching && <InlineLoading />}
              <ErrorNotice
                error={preview.error}
                retry={preview.refetch}
                busy={preview.isFetching}
              />
              {preview.isSuccess && !preview.isFetching && (
                <p className="text-sm font-medium">{t('clearCounts', preview.data)}</p>
              )}
            </>
          )}
          <ErrorNotice error={mutation.error} />
          <ConfirmationFooter
            label={t(action)}
            busy={pending?.action === action}
            destructive={action !== 'disable'}
            requireDelete={clearing}
            disabled={
              mutation.isPending || (clearing && (!preview.isSuccess || preview.isFetching))
            }
            onConfirm={() =>
              mutation.mutate({ action }, { onSuccess: () => setConfirm(undefined) })
            }
          />
        </DialogContent>
      </Dialog>
    );
  }
  const applyLabel = switching ? 'switch' : 'enable';
  const downloadLabel = switching
    ? 'downloadSwitch'
    : invalid || settings.enabled
      ? 'redownload'
      : 'download';
  const actions = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {(canDownload || installed) && (
        <ActionButton
          busy={!manualOpen && pending?.action === 'enable'}
          className="rounded-full"
          disabled={busy}
          onClick={() => enable(canDownload)}
          icon={canDownload ? Download : undefined}
        >
          {t(canDownload ? downloadLabel : applyLabel)}
        </ActionButton>
      )}
      {needsSetup && (
        <Dialog
          open={manualOpen}
          onOpenChange={(open) => {
            if (mutation.isPending) return;
            mutation.reset();
            setManualOpen(open);
          }}
        >
          <DialogTrigger asChild>
            <Button variant="outline" className="rounded-full" disabled={mutation.isPending}>
              {t('manual')}
            </Button>
          </DialogTrigger>
          <DialogContent morphFrom="shell">
            <DialogHeader>
              <DialogTitle>{t('manual')}</DialogTitle>
              <DialogDescription>
                {t(model)} · {t('offline')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex min-w-0 flex-col items-start gap-2 text-sm">
              {[files.detector, files[model]].map(([directory, name, size]) => (
                <div key={name} className="flex max-w-full items-center gap-1">
                  <span className="wrap-anywhere">
                    {name} · {size}
                  </span>
                  <IconButton
                    asChild
                    size="icon-xs"
                    className="pointer-coarse:size-8"
                    label={t('downloadFile', { name })}
                  >
                    <a
                      href={`${source}/${directory}/${name}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Download aria-hidden />
                    </a>
                  </IconButton>
                </div>
              ))}
              <p className="text-muted-foreground">
                {t('source')}: OpenCV Zoo @ 48b10fa · YuNet 2023mar (MIT) + SFace 2021dec
                (Apache-2.0)
              </p>
            </div>
            <ErrorNotice error={mutation.error} />
            <DialogFooter>
              <ActionButton
                className="h-auto min-h-9 max-w-full rounded-full whitespace-normal"
                disabled={busy}
                busy={pending?.action === 'enable' && !pending.download}
                onClick={() => enable(false)}
              >
                {t('verify')}
              </ActionButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
  return (
    <>
      {empty ? (
        <EmptyState illustration="cat" title={t('setupTitle')} description={t('privacy')}>
          <div className="flex min-w-0 flex-col items-center gap-5">
            {selector}
            {actions}
          </div>
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-muted/50 p-4">
            <FaceProgress settings={settings} />
            {settings.enabled ? confirmation('disable') : actions}
          </div>
          {selector}
          {settings.enabled && showApply && <div className="flex">{actions}</div>}
        </>
      )}
      {!confirm && !manualOpen && <ErrorNotice error={mutation.error} />}
      {(hasFaceData || canUninstall) && (
        <>
          <Separator />
          <div className="flex flex-wrap gap-2">
            {hasFaceData && confirmation('clear')}
            {canUninstall && confirmation('uninstall')}
          </div>
        </>
      )}
    </>
  );
}

export default function AIModelsPage() {
  const settings = useFaceSettings();
  const t = useTranslations();
  return (
    <section className="flex min-w-0 flex-col gap-6" aria-labelledby="ai-models-title">
      <header className="flex flex-col gap-2">
        <h2 id="ai-models-title" className="text-xl font-medium">
          {t('aiModels')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('aiModelsHint')}</p>
      </header>
      <Tabs.Root defaultValue="recognition" className="@container flex min-w-0 flex-col gap-5">
        <Tabs.List
          aria-labelledby="ai-models-title"
          className="flex max-w-full flex-wrap gap-x-2 border-b"
        >
          {(['recognition', 'semantic'] as const).map((value) => (
            <Tabs.Trigger
              key={value}
              value={value}
              className="min-h-11 min-w-0 flex-auto cursor-pointer border-b-2 border-transparent px-3 py-2 text-sm font-medium text-balance wrap-anywhere text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:border-foreground data-[state=active]:text-foreground motion-safe:transition-colors @md:flex-initial"
            >
              {t(value === 'recognition' ? 'recognition.title' : 'semanticUnderstanding')}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content
          value="recognition"
          forceMount
          className="flex flex-col gap-5 data-[state=inactive]:hidden"
        >
          {settings.isPending && <SectionSkeleton />}
          <ErrorNotice error={settings.error} retry={() => void settings.refetch()} />
          {settings.data && <ModelControls settings={settings.data} />}
        </Tabs.Content>
        <Tabs.Content value="semantic" />
      </Tabs.Root>
    </section>
  );
}
