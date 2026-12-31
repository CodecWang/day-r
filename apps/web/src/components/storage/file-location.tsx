import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { cn } from '@/lib/utils';
import type { PhotoDetailDto } from '@day-r/dto';

import { CopyButton } from '../copy-button';
import { Alert } from '../ui/alert';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';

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
  const [copyFailed, setCopyFailed] = useState(false);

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
        <CopyButton
          text={fullPath}
          label={t('copyFilePath')}
          copiedLabel={t('filePathCopied')}
          onFailureChange={setCopyFailed}
        />
      </div>
      {copyFailed && <Alert>{t('filePathCopyFailed')}</Alert>}
      {(expanded || copyFailed) && (
        <code className="block wrap-anywhere select-all">{fullPath}</code>
      )}
    </div>
  );
}
