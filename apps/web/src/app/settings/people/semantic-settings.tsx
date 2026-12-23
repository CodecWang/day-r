import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ConfirmationFooter } from '@/components/confirmation-footer';
import { EmptyState, ErrorNotice } from '@/components/feedback';
import { ActionButton, InlineLoading, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { FieldDescription } from '@/components/ui/field';
import { Separator } from '@/components/ui/separator';
import { useSemanticAction, useSemanticStatus } from '@/hooks/use-semantic';
import { api, ApiError } from '@/lib/api';
import { SEMANTIC_MODEL_BYTES, type SemanticAction } from '@day-r/dto';

import { OfflineModelSetup } from './offline-model-setup';

const files = [
  ['image.onnx', '153.6 MB'],
  ['text.onnx', '154.7 MB'],
  ['vocab.txt', '110 KB'],
].map(([name, size]) => ({
  name,
  size,
  href: `https://github.com/CodecWang/day-r/releases/download/model-rn50-v1/${name}`,
}));

export function SemanticSettings() {
  const t = useTranslations('semantic');
  const model = useTranslations('recognition');
  const { systemAdmin, demo } = useSession().user;
  const status = useSemanticStatus({ watchProgress: true });
  const mutation = useSemanticAction();
  const [dialog, setDialog] = useState<'manual' | 'disable' | 'reset'>();
  const [invalid, setInvalid] = useState(false);
  const preview = useQuery({
    queryKey: ['semantic-clear-preview'],
    queryFn: ({ signal }) => api.semanticStatus(signal),
    enabled: dialog === 'reset',
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const settings = status.data;
  if (status.isPending) return <SectionSkeleton />;
  if (!settings) return <ErrorNotice error={status.error} retry={status.refetch} />;
  const { enabled, paused, indexed, total, failed, error, downloadBytes, records } = settings;
  const downloading = downloadBytes !== undefined;
  const repair = invalid || error === 'model' || (enabled && !settings.installed);
  const installed = settings.installed && !repair;
  const empty = !installed && !enabled && !downloading && !records && !error;
  const busy = mutation.isPending;
  const pending = busy ? mutation.variables : undefined;

  function apply(action: SemanticAction) {
    mutation.mutate(action, {
      onSuccess: () => {
        setDialog(undefined);
        setInvalid(false);
      },
      onError: (failure) => {
        if (failure instanceof ApiError && failure.code === 'INVALID_SEMANTIC_MODEL')
          setInvalid(true);
      },
    });
  }
  function toggle(name: NonNullable<typeof dialog>, open: boolean) {
    mutation.reset();
    setDialog(open ? name : undefined);
  }
  function confirmation(action: 'disable' | 'reset') {
    const reset = action === 'reset';
    const count = preview.isSuccess && !preview.isFetching ? preview.data.records : undefined;
    const ready = count !== undefined;
    return (
      <Dialog
        open={dialog === action}
        dismissDisabled={busy}
        onOpenChange={(open) => toggle(action, open)}
      >
        <DialogTrigger asChild>
          <Button
            className="rounded-full"
            variant={reset ? 'destructive' : 'outline'}
            disabled={busy}
          >
            {t(action)}
          </Button>
        </DialogTrigger>
        <DialogContent morphFrom="shell">
          <DialogHeader>
            <DialogTitle>{t(action)}</DialogTitle>
            <DialogDescription>{t(reset ? 'resetHint' : 'retention')}</DialogDescription>
          </DialogHeader>
          {reset && (
            <>
              {preview.isFetching && <InlineLoading />}
              <ErrorNotice
                error={preview.error}
                retry={preview.refetch}
                busy={preview.isFetching}
              />
              {ready && <p className="text-sm font-medium">{t('resetCount', { count })}</p>}
            </>
          )}
          <ErrorNotice error={mutation.error} />
          <ConfirmationFooter
            label={t(action)}
            busy={pending === action}
            destructive={reset}
            requireDelete={reset}
            disabled={busy || (reset && !ready)}
            onConfirm={() => apply(action)}
          />
        </DialogContent>
      </Dialog>
    );
  }

  const setup = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {(systemAdmin || installed) && (
        <ActionButton
          className="rounded-full"
          icon={installed ? undefined : Download}
          busy={!dialog && (pending === 'enable' || pending === 'download')}
          disabled={busy}
          onClick={() => apply(installed ? 'enable' : 'download')}
        >
          {installed ? t('enable') : model(repair ? 'redownload' : 'download')}
        </ActionButton>
      )}
      {!installed && (
        <Dialog
          open={dialog === 'manual'}
          dismissDisabled={busy}
          onOpenChange={(open) => toggle('manual', open)}
        >
          <DialogTrigger asChild>
            <Button variant="outline" className="rounded-full" disabled={busy}>
              {model('manual')}
            </Button>
          </DialogTrigger>
          <OfflineModelSetup
            description={t('offline')}
            files={files}
            source="GitHub Releases · Chinese-CLIP RN50 v1 (Apache-2.0)"
            disabled={busy}
            busy={pending === 'enable'}
            error={mutation.error}
            onVerify={() => apply('enable')}
          />
        </Dialog>
      )}
    </div>
  );
  const details = (
    <FieldDescription>
      Chinese-CLIP RN50 · 308 MB · {model('platform')} · GitHub Releases v1
      {!downloading && ` · ${model(repair ? 'invalid' : installed ? 'installed' : 'missing')}`}
    </FieldDescription>
  );
  const progress = t('progress', { indexed, total, failed });
  if (demo)
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p className="font-medium">Chinese-CLIP RN50</p>
        <output>{t(!enabled ? 'disabled' : paused ? 'paused' : 'enabled')}</output>
        <p className="text-muted-foreground tabular-nums">{progress}</p>
        {error && <Alert>{t(error === 'download' ? 'downloadError' : error)}</Alert>}
        <ErrorNotice error={status.error} retry={status.refetch} />
      </div>
    );
  return (
    <>
      <ErrorNotice error={status.error} retry={status.refetch} busy={status.isFetching} />
      {empty ? (
        <EmptyState illustration="ai" title={t('setupTitle')} description={t('setup')}>
          <div className="flex min-w-0 flex-col items-center gap-5">
            {details}
            {setup}
          </div>
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-muted/50 p-4">
            <div className="flex min-w-0 flex-auto flex-col items-start gap-3 text-sm">
              <output className="tabular-nums">
                {downloading
                  ? t('downloading', {
                      percent: Math.floor((downloadBytes * 100) / SEMANTIC_MODEL_BYTES),
                    })
                  : t(!enabled ? 'disabled' : paused ? 'paused' : 'enabled')}
              </output>
              <p className="text-muted-foreground tabular-nums">{progress}</p>
              {error && <Alert>{t(error === 'download' ? 'downloadError' : error)}</Alert>}
              {enabled && !repair && (
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    className="rounded-full"
                    variant="outline"
                    busy={pending === 'pause' || pending === 'resume'}
                    disabled={busy}
                    onClick={() => apply(paused ? 'resume' : 'pause')}
                  >
                    {t(paused ? 'resume' : 'pause')}
                  </ActionButton>
                  {(error || failed > 0) && (
                    <ActionButton
                      className="rounded-full"
                      variant="outline"
                      busy={pending === 'retry'}
                      disabled={busy}
                      onClick={() => apply('retry')}
                    >
                      {t('retry')}
                    </ActionButton>
                  )}
                </div>
              )}
            </div>
            {downloading ? (
              <ActionButton
                className="rounded-full"
                variant="outline"
                busy={busy}
                disabled={busy}
                onClick={() => apply('disable')}
              >
                {t('cancel')}
              </ActionButton>
            ) : enabled ? (
              confirmation('disable')
            ) : (
              setup
            )}
          </div>
          {details}
          {enabled && repair && <div className="flex">{setup}</div>}
        </>
      )}
      {!dialog && <ErrorNotice error={mutation.error} />}
      {!!records && !downloading && (
        <>
          <Separator />
          <div>{confirmation('reset')}</div>
        </>
      )}
    </>
  );
}
