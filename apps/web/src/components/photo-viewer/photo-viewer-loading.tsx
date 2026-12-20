'use client';

import { useTranslations } from 'next-intl';

import { useLoadingDelay } from '../loading';
import { useTaskActivity } from '../tasks/tasks';
import { Spinner } from '../ui/spinner';

export function PreviewStatus() {
  const t = useTranslations();
  const activity = useTaskActivity();
  const running =
    activity.isSuccess &&
    activity.data.tasks.some((task) => task.type === 'preview' && task.status === 'running');
  return (
    <output className="glass mx-4 flex items-center gap-2 text-center text-sm text-foreground">
      {running && <Spinner />}
      {t(running ? 'viewerPreparingPreview' : 'viewerBasicPreview')}
    </output>
  );
}

export function PhotoViewerLoading() {
  const t = useTranslations();
  const visible = useLoadingDelay();

  if (!visible) return null;

  return (
    <output
      data-slot="viewer-loading"
      className="glass grid place-items-center p-1.5 text-foreground"
    >
      <Spinner />
      <span className="sr-only">{t('loading')}</span>
    </output>
  );
}
