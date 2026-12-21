import { useMutation } from '@tanstack/react-query';
import { Download, Ellipsis } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode, RefObject } from 'react';

import { api, ApiError } from '@/lib/api';
import { timestampFormatter } from '@/lib/date-time';
import { maxDownloadBytes, maxDownloadPhotos } from '@day-r/dto';

import { IconButton } from './icon-button';
import { ActionIcon } from './loading';
import { useSession } from './session';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { useNotify } from './ui/sonner';

function save(url: string) {
  // Content-Disposition starts the native download. Keep late HTTP errors
  // from replacing the current gallery or being saved as JSON attachments.
  let frame = document.querySelector<HTMLIFrameElement>('iframe[data-photo-download]');
  if (!frame) {
    frame = document.createElement('iframe');
    frame.dataset.photoDownload = '';
    frame.hidden = true;
    document.body.append(frame);
  }
  frame.src = url;
}

async function prepare({ photoIds, albumId }: { photoIds: string[]; albumId?: string }) {
  if (photoIds.length === 1) {
    return { url: await api.checkOriginal(photoIds[0]), available: 1, unavailable: 0 };
  }
  if (photoIds.length > maxDownloadPhotos) throw new ApiError(413, 'Too many photos');
  const { full } = timestampFormatter()(new Date());
  const { downloadId, available, unavailable, expiresAt } = await api.prepareDownload({
    photoIds,
    albumId,
    timestamp: full.replace(/[-:]/g, '').replace(' ', '-'),
  });
  if (!downloadId || !available) throw new ApiError(404, 'No originals available');
  return { url: `/api/v1/downloads/${downloadId}/file`, available, unavailable, expiresAt };
}

export function usePhotoDownload() {
  const t = useTranslations('downloads');
  const notify = useNotify();
  const mutation = useMutation({ mutationFn: prepare, networkMode: 'always' });
  const warning = (error: Error) => {
    if (error instanceof ApiError) {
      if (error.status === 413)
        return t('limit', { count: maxDownloadPhotos, gib: maxDownloadBytes / 1024 ** 3 });
      if (error.status === 404) return t('unavailable');
    }
    return undefined;
  };
  return {
    isPending: mutation.isPending,
    error: mutation.error,
    errorPhotoId: mutation.variables?.photoIds[0],
    errorMessage: mutation.error ? (warning(mutation.error) ?? t('failed')) : undefined,
    partial: mutation.data?.unavailable ? mutation.data : null,
    reset: mutation.reset,
    start: (photoIds: string[], albumId?: string, feedback: 'inline' | 'toast' = 'inline') =>
      mutation.mutate(
        { photoIds, albumId },
        {
          onSuccess: ({ unavailable, url }) => {
            if (feedback === 'toast') notify.dismiss('download');
            if (!unavailable) save(url);
          },
          onError: (error) => {
            if (feedback === 'inline') return;
            const message = warning(error);
            if (message) notify.warning('download', message);
            else notify.error('download', t('prepareError'), error);
          },
        },
      ),
  };
}

export function PhotoSelectionMenu({
  photoIds,
  albumId,
  triggerRef,
  dialogOpen,
  onOpen,
  children,
}: {
  photoIds: string[];
  albumId?: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  dialogOpen: boolean;
  onOpen: () => void;
  children: ReactNode;
}) {
  const t = useTranslations();
  const notify = useNotify();
  const download = usePhotoDownload();
  const { user } = useSession();
  const { partial } = download;
  const start = () => download.start(photoIds, albumId, 'toast');
  return (
    <>
      <DropdownMenu
        modal={false}
        onOpenChange={(open) => {
          if (open) onOpen();
        }}
      >
        <DropdownMenuTrigger asChild>
          <IconButton ref={triggerRef} label={t('more')} aria-busy={download.isPending}>
            <ActionIcon busy={download.isPending} icon={Ellipsis} />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (dialogOpen || partial) event.preventDefault();
          }}
        >
          {!user.demo && (
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={!photoIds.length || download.isPending} onSelect={start}>
                <Download />
                {t('downloads.action')}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          )}
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!partial} onOpenChange={() => download.reset()}>
        <DialogContent
          morphFrom="toolbar"
          alignToolbar
          placement="bottom"
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('downloads.partial')}</DialogTitle>
            <DialogDescription>
              {partial &&
                t('downloads.counts', {
                  available: partial.available,
                  unavailable: partial.unavailable,
                })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button className="rounded-full" variant="outline" onClick={() => download.reset()}>
              {t('cancel')}
            </Button>
            <Button
              className="rounded-full"
              onClick={() => {
                if (!partial) return;
                if (partial.expiresAt && Date.parse(partial.expiresAt) <= Date.now()) {
                  notify.warning('download', t('downloads.expired'));
                } else save(partial.url);
                download.reset();
              }}
            >
              {t('downloads.continue')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
