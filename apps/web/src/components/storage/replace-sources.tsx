import { useTranslations } from 'next-intl';
import { type Ref } from 'react';

import { displayPath } from '@/lib/content-sources';

import { ErrorNotice } from '../feedback';
import { ActionButton } from '../loading';
import { Button } from '../ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import type { useDirectoryListing } from './use-directory-listing';

export function ReplaceSources({
  name,
  path,
  coveredSources,
  busy,
  error,
  titleRef,
  onCancel,
  onConfirm,
}: {
  name: string;
  path: string;
  coveredSources: ReturnType<typeof useDirectoryListing>['coveredSources'];
  busy: boolean;
  error: Error | null;
  titleRef: Ref<HTMLHeadingElement>;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations();
  return (
    <>
      <DialogHeader>
        <DialogTitle ref={titleRef} tabIndex={-1}>
          {t('replaceCoveredSources')}
        </DialogTitle>
        <DialogDescription className="break-all">
          {t('replaceCoveredSourcesHint', { path: name })}
          <code className="mt-2 block select-text">{path}</code>
        </DialogDescription>
      </DialogHeader>
      <ul aria-label={t('coveredSources')} className="flex max-h-48 flex-col gap-2 overflow-y-auto">
        {coveredSources.map((source) => (
          <li key={source.path} className="text-sm wrap-anywhere">
            {source.label}
            <code className="block text-muted-foreground select-text">{displayPath(source)}</code>
          </li>
        ))}
      </ul>
      <ErrorNotice error={error} />
      <DialogFooter>
        <Button variant="outline" className="rounded-full" disabled={busy} onClick={onCancel}>
          {t('cancel')}
        </Button>
        <ActionButton
          className="rounded-full"
          variant="destructive"
          busy={busy}
          onClick={onConfirm}
        >
          {t('replaceCoveredSources')}
        </ActionButton>
      </DialogFooter>
    </>
  );
}
