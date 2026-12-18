'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Ellipsis,
  SquareDashedMousePointer,
  SquareDashedXCorner,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { DeletionDialog, DeletionResults, EmptyTrashDialog } from '@/components/deletion-dialog';
import { EmptyState, ErrorNotice, ErrorState } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionIcon, PhotoGridSkeleton } from '@/components/loading';
import { PageHeader } from '@/components/page-header';
import { PhotoList } from '@/components/photo-list';
import { useSession } from '@/components/session';
import { ActionToolbar } from '@/components/ui/action-toolbar';
import { Alert } from '@/components/ui/alert';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useLibraryMutation } from '@/hooks/use-library';
import { useButtonShortcut } from '@/hooks/use-shortcut';
import { api, ApiError } from '@/lib/api';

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
  const owner = user.role === 'OWNER';
  const query = useQuery({
    queryKey: ['trash'],
    staleTime: 0,
    queryFn: ({ signal }) => api.trash(signal),
  });
  const items = query.data?.items ?? [];
  const [selection, setSelection] = useState(new Set<string>());
  const [purging, setPurging] = useState(false);
  const purgeRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const selected = items.filter(({ photoId }) => selection.has(photoId));
  const ids = selected.map(({ photoId }) => photoId);
  const missing = selected.some((item) => !item.available);
  const overLimit = ids.length > 1000;
  const clearShortcut = useButtonShortcut('selection', 'Escape');
  const clear = () => setSelection(new Set());
  const restore = useLibraryMutation(api.restore, clear);
  const busy = restore.isPending || query.isFetching;
  const disabled = busy || overLimit || query.isError;
  const allDisabled = items.length > 1000 || ids.length === items.length;
  const selectAll = () => {
    restore.reset();
    setSelection(new Set(items.map(({ photoId }) => photoId)));
  };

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
        {items.length > 0 && (
          <ActionToolbar disabled={restore.isPending}>
            <IconButton
              label={t('selectAll')}
              className={ids.length ? 'hidden sm:@min-[38rem]/header:inline-flex' : undefined}
              disabled={allDisabled}
              onClick={selectAll}
            >
              <SquareDashedMousePointer />
            </IconButton>
            <IconButton
              label={t('clear')}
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
                {owner && (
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
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <IconButton
                      ref={moreRef}
                      className="sm:@min-[38rem]/header:hidden"
                      label={t('more')}
                    >
                      <Ellipsis />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={(event) => {
                      if (purging) event.preventDefault();
                    }}
                  >
                    <DropdownMenuGroup>
                      <DropdownMenuItem disabled={allDisabled} onSelect={selectAll}>
                        <SquareDashedMousePointer />
                        {t('selectAll')}
                      </DropdownMenuItem>
                      {owner && (
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={disabled}
                          onSelect={() => setPurging(true)}
                        >
                          <Trash2 />
                          {t('trash.purge')}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
                {owner && purging && (
                  <DeletionDialog
                    key={ids.join(',')}
                    photoIds={ids}
                    fileName={selected[0].fileName}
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
              owner && <EmptyTrashDialog disabled={busy || query.isError} />
            )}
          </ActionToolbar>
        )}
      </PageHeader>
      <section aria-label={t('trash.title')} className="flex flex-col gap-4 px-3 pb-6 sm:px-4">
        <div className="flex flex-col gap-1 text-sm text-muted-foreground">
          <p>{t('trash.hint')}</p>
          {missing && <p className="text-warning">{t('trash.missing')}</p>}
          {overLimit && <p className="text-warning">{t('trash.limit')}</p>}
        </div>
        {query.isPending && <PhotoGridSkeleton fixedSquareSize={trashPhotoSize} />}
        {query.data ? (
          <ErrorNotice error={query.error} retry={query.refetch} busy={query.isFetching} />
        ) : (
          <ErrorState error={query.error} retry={query.refetch} busy={query.isFetching} />
        )}
        <ErrorNotice
          error={restore.error}
          message={
            restore.error instanceof ApiError && restore.error.status === 409
              ? t('trash.missing')
              : undefined
          }
        />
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
            onSelect={({ photoId }) => {
              restore.reset();
              const next = new Set(ids);
              if (next.has(photoId)) next.delete(photoId);
              else next.add(photoId);
              setSelection(next);
            }}
          />
        )}
        {owner && user.systemAdmin && <DeletionResults />}
      </section>
    </>
  );
}
