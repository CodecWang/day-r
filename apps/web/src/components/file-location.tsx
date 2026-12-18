import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { cn } from '@/lib/utils';
import type { PhotoDetailDto } from '@day-r/dto';

import { IconButton } from './icon-button';
import { Alert } from './ui/alert';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

export type LocatedFile = Pick<
  PhotoDetailDto['files'][number],
  'name' | 'directory' | 'fullPath' | 'sourceLabel'
>;

export function fileLocationLabel(file: LocatedFile) {
  const { directory, sourceLabel } = file;
  return directory && sourceLabel
    ? [sourceLabel, ...directory.split('/').filter(Boolean)].join(' › ')
    : null;
}

export function FileWithLocation({ file }: { file: LocatedFile }) {
  return (
    <FileLocation file={file}>
      <span className="min-w-0 flex-1 truncate text-foreground select-text">{file.name}</span>
    </FileLocation>
  );
}

export function FileLocation({
  file,
  children,
}: {
  file: LocatedFile;
  children?: React.ReactNode;
}) {
  const t = useTranslations();
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus('idle'), 1800);
    return () => clearTimeout(timer);
  }, [status]);

  const { fullPath } = file;
  const location = fileLocationLabel(file);
  if (!location || !fullPath) return <div className="flex min-w-0">{children ?? '—'}</div>;
  return (
    <div className="min-w-0 text-left text-sm text-muted-foreground">
      <div className="flex min-w-0 items-center justify-between gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={`${t(expanded ? 'hideFullPath' : 'showFullPath')}: ${location}${children ? ` › ${file.name}` : ''}`}
              className={cn(
                'min-w-0 text-left hover:underline',
                children ? 'max-w-[45%] truncate' : 'wrap-anywhere',
              )}
              onClick={() => setExpanded(!expanded)}
            >
              {location}
            </button>
          </TooltipTrigger>
          {!expanded && (
            <TooltipContent className="max-w-[min(24rem,calc(100vw-2rem))] font-mono wrap-anywhere">
              {fullPath}
            </TooltipContent>
          )}
        </Tooltip>
        {children && (
          <>
            <span aria-hidden className="shrink-0">
              ›
            </span>
            {children}
          </>
        )}
        <IconButton
          size="icon-xs"
          label={t(status === 'copied' ? 'filePathCopied' : 'copyFilePath')}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(fullPath);
              setStatus('copied');
            } catch {
              setStatus('failed');
            }
          }}
        >
          {status === 'copied' ? <Check /> : <Copy />}
        </IconButton>
      </div>
      {status === 'failed' && <Alert>{t('filePathCopyFailed')}</Alert>}
      {(expanded || status === 'failed') && (
        <code className="block wrap-anywhere select-all">{fullPath}</code>
      )}
    </div>
  );
}
