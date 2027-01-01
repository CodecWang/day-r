'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ellipsis,
  History,
  SquareDashedMousePointer,
  SquareDashedXCorner,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { DeletionResults, PurgeDialog } from '@/components/deletion-dialog';
import { EmptyState, ErrorNotice, ErrorState } from '@/components/feedback';
import { PhotoList } from '@/components/gallery/photo-list';
import { IconButton } from '@/components/icon-button';
import { ActionIcon, PhotoGridSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { useSession } from '@/components/session';
import { ActionToolbar } from '@/components/ui/action-toolbar';
import { Alert } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useLibraryMutation } from '@/hooks/use-library';
import { useButtonShortcut, useSelectAllShortcut } from '@/hooks/use-shortcut';
import { listTrash, restorePhotos } from '@/lib/api/trash';
import { invalidateLibraryQueries } from '@/lib/query-invalidation';

const trashPhotoSize = 112;

export default function TrashPage() {
  const t = useTranslations();
  const { user } = useSession();
  if (user.role !== 'VIEWER') return <TrashContent />;
  return (
    <>
      <PageHeader title={t('trash.title')} backHref="/photos" />
      <Alert>{t('errors.denied')}</Alert>
    </>
  );
}

function TrashContent() {
  const t = useTranslations();
  const { user } = useSession();
  const canPurge = user.role === 'OWNER' && (user.systemAdmin || !!user.managed);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['trash'],
    staleTime: 0,
    queryFn: ({ signal }) => listTrash(signal),
    refetchInterval: ({ state }) => (state.data?.items.some((item) => item.pending) ? 2000 : false),
  });
  const items = query.data?.items ?? [];
  const pending = items.filter((item) => item.pending).length;
  const previousPendingRef = useRef(pending);
  useEffect(() => {
    if (previousPendingRef.current > pending) {
      void client.invalidateQueries({ queryKey: ['trash'] });
    }
    previousPendingRef.current = pending;
  }, [client, pending]);
  const [selection, setSelection] = useState(new Set<string>());
  const [purging, setPurging] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [compactMenu, setCompactMenu] = useState(false);
  const purgeRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const selected = items.filter(({ photoId }) => selection.has(photoId));
  const ids = selected.map(({ photoId }) => photoId);
  const missing = selected.some((item) => !item.available);
  const overLimit = ids.length > 1000;
  const clearShortcut = useButtonShortcut('selection', 'Escape');
  const clear = () => setSelection(new Set());
  const restore = useLibraryMutation(restorePhotos, invalidateLibraryQueries, clear);
  const busy = restore.isPending || query.isFetching;
  const disabled = busy || overLimit || query.isError || selected.some((item) => item.pending);
  const allDisabled = items.length > 1000 || ids.length === items.length;
  const selectAll = () => {
    restore.reset();
    setSelection(new Set(items.map(({ photoId }) => photoId)));
  };
  const selectAllShortcut = useSelectAllShortcut(selectAll, allDisabled || restore.isPending);

  return (
    <>
      <PageHeader
        title={t('trash.title')}
        backHref="/photos"
        subtitle={
          items.length > 0 && (
            <span className="block truncate">{t('photoCount', { count: items.length })}</span>
          )
        }
      >
        {(items.length > 0 || canPurge) && (
          <ActionToolbar disabled={restore.isPending}>
            {items.length > 0 && (
              <>
                <IconButton
                  label={t('selectAll')}
                  {...selectAllShortcut}
                  className={ids.length ? 'hidden sm:@min-[38rem]/header:inline-flex' : undefined}
                  disabled={allDisabled}
                  onClick={selectAll}
                >
                  <SquareDashedMousePointer />
                </IconButton>
                <IconButton
                  label={t('clear')}
                  className={!ids.length && canPurge ? 'hidden sm:inline-flex' : undefined}
                  disabled={!ids.length}
                  {...clearShortcut}
                  onClick={() => {
                    restore.reset();
                    clear();
                  }}
                >
                  <SquareDashedXCorner />
                </IconButton>
                {ids.length ? (
                  <>
                    <span className="text-xs whitespace-nowrap tabular-nums sm:@min-[38rem]/header:px-2 sm:@min-[38rem]/header:text-sm">
                      {t('selectedCount', { count: ids.length })}
                    </span>
                    <IconButton
                      label={t('trash.restore')}
                      disabled={disabled || missing}
                      aria-busy={restore.isPending}
                      onClick={() => restore.mutate(ids)}
                    >
                      <ActionIcon icon={Undo2} busy={restore.isPending} />
                    </IconButton>
                    {canPurge && (
                      <IconButton
                        ref={purgeRef}
                        className="hidden sm:@min-[38rem]/header:inline-flex"
                        label={t('trash.purge')}
                        disabled={disabled}
                        onClick={() => setPurging(true)}
                      >
                        <Trash2 />
                      </IconButton>
                    )}
                    {canPurge && purging && (
                      <PurgeDialog
                        key={ids.join(',')}
                        photoIds={ids}
                        disabled={disabled}
                        onClose={() => {
                          setPurging(false);
                          const trigger = purgeRef.current;
                          if (trigger?.getClientRects().length) trigger.focus();
                          else moreRef.current?.focus();
                        }}
                        onDone={clear}
                      />
                    )}
                  </>
                ) : (
                  canPurge && <PurgeDialog disabled={busy || query.isError || pending > 0} />
                )}
              </>
            )}
            {(canPurge || ids.length > 0) && (
              <DropdownMenu
                modal={false}
                onOpenChange={(open) => {
                  if (open) setCompactMenu(!purgeRef.current?.getClientRects().length);
                }}
              >
                <DropdownMenuTrigger asChild>
                  <IconButton
                    ref={moreRef}
                    className={canPurge ? undefined : 'sm:@min-[38rem]/header:hidden'}
                    label={t('more')}
                  >
                    <Ellipsis />
                  </IconButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  onCloseAutoFocus={(event) => {
                    if (purging || historyOpen) event.preventDefault();
                  }}
                >
                  <DropdownMenuGroup>
                    {canPurge && (
                      <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
                        <History />
                        {t('trash.results')}
                      </DropdownMenuItem>
                    )}
                    {ids.length > 0 && compactMenu && (
                      <>
                        <DropdownMenuItem
                          {...selectAllShortcut}
                          disabled={allDisabled}
                          onSelect={selectAll}
                        >
                          <SquareDashedMousePointer />
                          {t('selectAll')}
                        </DropdownMenuItem>
                        {canPurge && (
                          <DropdownMenuItem
                            variant="destructive"
                            disabled={disabled}
                            onSelect={() => setPurging(true)}
                          >
                            <Trash2 />
                            {t('trash.purge')}
                          </DropdownMenuItem>
                        )}
                      </>
                    )}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canPurge && (
              <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
                <DialogContent
                  morphFrom="toolbar"
                  aria-describedby={undefined}
                  className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
                  onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    moreRef.current?.focus();
                  }}
                >
                  <DialogHeader>
                    <DialogTitle>{t('trash.results')}</DialogTitle>
                  </DialogHeader>
                  <DeletionResults />
                </DialogContent>
              </Dialog>
            )}
          </ActionToolbar>
        )}
      </PageHeader>
      <section aria-label={t('trash.title')} className="flex flex-col gap-4 px-3 pb-6 sm:px-4">
        <div className="flex flex-col gap-1 text-sm text-muted-foreground">
          <p aria-describedby={canPurge ? 'trash-note' : undefined}>
            {t(
              !canPurge ? 'trash.hint' : user.systemAdmin ? 'trash.diskNote' : 'trash.managedNote',
            )}
            {canPurge && <sup aria-hidden="true">*</sup>}
          </p>
          {pending > 0 && <output>{t('trash.purging', { count: pending })}</output>}
          {overLimit && <p className="text-warning">{t('trash.limit')}</p>}
        </div>
        {query.isPending && <PhotoGridSkeleton fixedSquareSize={trashPhotoSize} />}
        {query.data ? (
          <ErrorNotice error={query.error} retry={query.refetch} busy={query.isFetching} />
        ) : (
          <ErrorState error={query.error} retry={query.refetch} busy={query.isFetching} />
        )}
        <ErrorNotice error={restore.error} />
        {query.data?.items.length === 0 && <EmptyState icon={Trash2} title={t('trash.empty')} />}
        {items.length > 0 && (
          <PhotoList
            groups={[{ title: '', photos: items.map((item) => item.photo) }]}
            photoSize={trashPhotoSize}
            trash={new Set(items.filter((item) => !item.available).map((item) => item.photoId))}
            total={items.length}
            selected={ids}
            selecting
            disabled={restore.isPending}
            onRange={(next) => {
              restore.reset();
              setSelection(next);
            }}
            onSelect={({ photoId }) => {
              restore.reset();
              const next = new Set(ids);
              if (next.has(photoId)) next.delete(photoId);
              else next.add(photoId);
              setSelection(next);
            }}
          />
        )}
        {canPurge && (
          <p id="trash-note" className="text-xs text-muted-foreground">
            <span aria-hidden="true">* </span>
            {t('trash.moveHint')}
          </p>
        )}
      </section>
    </>
  );
}
