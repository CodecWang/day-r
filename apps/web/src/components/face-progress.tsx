import { useTranslations } from 'next-intl';

import { scanning, useFaceAction } from '@/hooks/use-people';
import type { FaceSettings } from '@day-r/dto';

import { ErrorNotice } from './feedback';
import { ActionButton } from './loading';
import { Alert } from './ui/alert';

export function FaceProgress({
  settings,
  readOnly = false,
}: {
  settings: FaceSettings;
  readOnly?: boolean;
}) {
  const t = useTranslations('recognition');
  const common = useTranslations();
  const retry = useFaceAction();
  const working = scanning(settings);
  const preparing =
    settings.enabled && settings.busy && !settings.installed.includes(settings.model);
  const progress = t('progress', {
    done: settings.processed,
    total: settings.total,
    empty: settings.empty,
    failed: settings.failed,
  });
  const status = preparing ? t('preparing', { model: t(settings.model) }) : progress;
  return (
    <div className="flex min-w-0 flex-auto flex-col items-start gap-3 text-sm">
      <output className="tabular-nums">
        {t(working ? 'working' : settings.enabled ? 'enabled' : 'disabled')}
        {settings.active && ` · ${t('active', { model: t(settings.active) })}`}
      </output>
      <p className="text-muted-foreground">{status}</p>
      {settings.error && !retry.error && <Alert>{common('errors.recognition')}</Alert>}
      <ErrorNotice error={retry.error} />
      {!readOnly && settings.enabled && (settings.error || settings.failed > 0) && (
        <ActionButton
          busy={retry.isPending}
          variant="outline"
          className="rounded-full"
          disabled={settings.busy}
          onClick={() => retry.mutate({ action: 'retry' })}
        >
          {common('retry')}
        </ActionButton>
      )}
    </div>
  );
}
