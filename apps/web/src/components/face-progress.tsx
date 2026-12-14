import { useTranslations } from 'next-intl';

import { scanning, useFaceAction } from '@/hooks/use-people';
import type { FaceSettings } from '@day-r/dto';

import { ErrorNotice } from './feedback';
import { Button } from './ui/button';

export function FaceProgress({ settings }: { settings: FaceSettings }) {
  const t = useTranslations('recognition');
  const common = useTranslations();
  const retry = useFaceAction();
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <output className="tabular-nums">
        {t(scanning(settings) ? 'working' : settings.enabled ? 'enabled' : 'disabled')}
        {settings.active && ` · ${t('active', { model: t(settings.active) })}`}
      </output>
      <p className="text-muted-foreground">
        {t('progress', {
          done: settings.processed,
          total: settings.total,
          empty: settings.empty,
          failed: settings.failed,
        })}
      </p>
      {settings.error && (
        <p role="alert" className="wrap-anywhere text-destructive">
          {settings.error}
        </p>
      )}
      <ErrorNotice error={retry.error} />
      {settings.enabled && (settings.error || settings.failed > 0) && (
        <Button
          variant="outline"
          className="rounded-full"
          disabled={retry.isPending || settings.busy}
          onClick={() => retry.mutate({ action: 'retry' })}
        >
          {common('retry')}
        </Button>
      )}
    </div>
  );
}
