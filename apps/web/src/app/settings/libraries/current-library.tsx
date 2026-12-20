import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

import { Button } from '@/components/ui/button';

import { librariesQuery } from './api';

export function CurrentLibrary() {
  const t = useTranslations('libraries');
  const { data } = useQuery(librariesQuery);
  const current = data?.libraries.find(({ id }) => id === data.currentId);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-xs text-muted-foreground">{t('current')}</span>
        <span className="font-medium wrap-anywhere">{current?.name ?? '—'}</span>
      </div>
      <Button asChild variant="outline" className="rounded-full">
        <Link href="/settings/libraries">{t('switch')}</Link>
      </Button>
    </div>
  );
}
