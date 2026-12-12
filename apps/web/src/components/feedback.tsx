'use client';

import { LoaderCircle } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from './ui/button';

export function Loading() {
  const t = useTranslations();
  return (
    <output className="flex items-center gap-2 py-8 text-muted-foreground">
      <LoaderCircle className="size-4 animate-spin" />
      {t('loading')}
    </output>
  );
}

export function ErrorNotice({ error, retry }: { error: Error | null; retry?: () => void }) {
  const t = useTranslations();
  if (!error) return null;
  return (
    <div
      role="alert"
      className="my-4 flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm"
    >
      <span>
        {t('error')}: {error.message}
      </span>
      {retry && (
        <Button className="rounded-full" variant="outline" size="sm" onClick={retry}>
          {t('retry')}
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-64 flex-col items-center justify-center gap-4 rounded-2xl border border-dashed p-8 text-center">
      <h2 className="text-xl font-medium">{title}</h2>
      {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      <div className="flex gap-2">{children}</div>
    </div>
  );
}
