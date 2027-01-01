import { ImageOff, RotateCw, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { DeletionTaskError } from '@/lib/api/trash';
import { errorKey } from '@/lib/error-message';

import { EmptyIllustration, type Illustration } from './empty-illustration';
import { IconButton } from './icon-button';
import { ActionButton } from './loading';
import { Alert } from './ui/alert';
import { Button } from './ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './ui/empty';

type FailureProps = { error: Error | null; retry?: () => void; busy?: boolean };

export function ErrorNotice({ error, retry, busy, message }: FailureProps & { message?: string }) {
  const t = useTranslations();
  if (!error) return null;
  return (
    <Alert
      action={
        retry && (
          <ActionButton
            type="button"
            className="rounded-full"
            variant="outline"
            size="sm"
            onClick={retry}
            busy={!!busy}
          >
            {t('retry')}
          </ActionButton>
        )
      }
    >
      {message ??
        (error instanceof DeletionTaskError
          ? error.failed === null
            ? t('trash.statusUnknown')
            : t('trash.failedCount', { count: error.failed })
          : t(errorKey(error)))}
    </Alert>
  );
}

export function ErrorState({ error, retry, busy }: FailureProps) {
  const t = useTranslations();
  if (!error) return null;
  const reason = errorKey(error);
  const missing = reason === 'errors.missing';
  return (
    <EmptyState
      illustration={missing ? 'broken-link' : 'offline'}
      title={missing ? t(reason) : t('errors.load')}
      description={missing ? undefined : t(reason)}
    >
      {!missing && retry && (
        <ActionButton
          type="button"
          className="rounded-full"
          busy={!!busy}
          icon={RotateCw}
          onClick={retry}
        >
          {t('retry')}
        </ActionButton>
      )}
    </EmptyState>
  );
}

export function MediaError({
  retry,
  thumbnail = false,
}: {
  retry: () => void;
  thumbnail?: boolean;
}) {
  const t = useTranslations();
  if (thumbnail) {
    return (
      <span className="@container pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1 bg-muted text-xs text-muted-foreground">
        <span className="hidden @[8rem]:inline">{t('imageError')}</span>
        <IconButton
          type="button"
          size="icon-sm"
          className="pointer-events-auto"
          label={t('retry')}
          onClick={(event) => {
            event.stopPropagation();
            retry();
          }}
        >
          <RotateCw />
        </IconButton>
      </span>
    );
  }
  return (
    <div
      role="alert"
      className="mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-3 rounded-2xl border bg-card p-3 text-sm text-card-foreground"
    >
      <ImageOff aria-hidden className="size-5" />
      {t('imageError')}
      <Button type="button" className="rounded-full" variant="outline" size="sm" onClick={retry}>
        {t('retry')}
      </Button>
    </div>
  );
}

export function EmptyText({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

type EmptyStateProps = {
  heading?: 'h1' | 'h2';
  title: string;
  description?: string;
  children?: React.ReactNode;
} & ({ illustration: Illustration; icon?: never } | { icon?: LucideIcon; illustration?: never });

export function EmptyState({
  heading,
  title,
  description,
  children,
  illustration,
  icon: Icon,
}: EmptyStateProps) {
  return (
    <Empty
      className={illustration ? 'flex-auto px-2 py-6 md:px-4 md:py-8' : 'gap-3 px-2 py-5 md:p-5'}
    >
      <EmptyHeader
        role={illustration === 'offline' || illustration === 'broken-link' ? 'alert' : undefined}
      >
        {illustration && (
          <EmptyMedia>
            <EmptyIllustration name={illustration} />
          </EmptyMedia>
        )}
        {Icon && (
          <EmptyMedia variant="icon">
            <Icon />
          </EmptyMedia>
        )}
        <EmptyTitle as={heading} className={Icon && 'text-sm tracking-normal'}>
          {title}
        </EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  );
}
