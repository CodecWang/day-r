import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionButton } from '@/components/loading';
import {
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function OfflineModelSetup({
  description,
  files,
  source,
  error,
  disabled,
  busy,
  onVerify,
}: {
  description: string;
  files: { name: string; size: string; href: string }[];
  source: string;
  error: Error | null;
  disabled: boolean;
  busy: boolean;
  onVerify: () => void;
}) {
  const t = useTranslations('recognition');
  return (
    <DialogContent morphFrom="shell">
      <DialogHeader>
        <DialogTitle>{t('manual')}</DialogTitle>
        <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
      </DialogHeader>
      <div className="flex min-w-0 flex-col items-start gap-2 text-sm">
        {files.map(({ name, size, href }) => (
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
              <a href={href} target="_blank" rel="noopener noreferrer">
                <Download aria-hidden />
              </a>
            </IconButton>
          </div>
        ))}
        <p className="text-muted-foreground">
          {t('source')}: {source}
        </p>
      </div>
      <ErrorNotice error={error} />
      <DialogFooter>
        <ActionButton
          className="h-auto min-h-9 max-w-full rounded-full whitespace-normal"
          disabled={disabled}
          busy={busy}
          onClick={onVerify}
        >
          {t('verify')}
        </ActionButton>
      </DialogFooter>
    </DialogContent>
  );
}
