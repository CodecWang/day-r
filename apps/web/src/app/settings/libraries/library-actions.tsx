import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { ErrorNotice } from '@/components/feedback';
import { ActionButton, InlineLoading } from '@/components/loading';
import { useSession } from '@/components/session';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

import {
  deleteLibrary,
  leaveLibrary,
  librariesQuery,
  membersQuery,
  previewDeletion,
  renameLibrary,
  type Library,
} from './api';

function OwnerDialog({ library, deleting = false }: { library: Library; deleting?: boolean }) {
  const t = useTranslations('libraryActions');
  const common = useTranslations();
  const client = useQueryClient();
  const { libraryChanged } = useSession();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [move, setMove] = useState(false);
  const query = useQuery({
    queryKey: ['library-deletion-preview', library.id],
    queryFn: ({ signal }) => previewDeletion(signal),
    enabled: deleting && open,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const preview = deleting && query.isSuccess && !query.isFetching ? query.data : undefined;
  const invalid = !deleting && !!name && !name.trim();
  const ready = deleting
    ? preview && !preview.busy && name === preview.name
    : name.trim() && name.trim() !== library.name;
  const mutation = useMutation<{ ok: true; cleanupPending?: boolean }>({
    mutationFn: () =>
      deleting ? deleteLibrary(name, !!preview?.managed && move) : renameLibrary(name.trim()),
    onSuccess: async (result) => {
      if (deleting) {
        if (!result.cleanupPending) libraryChanged();
        return;
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: librariesQuery.queryKey }),
        client.invalidateQueries({ queryKey: membersQuery(library.id).queryKey }),
      ]);
      setOpen(false);
    },
  });
  const busy = mutation.isPending || (deleting && mutation.isSuccess);
  const cleanup = mutation.data?.cleanupPending;
  const label = t(deleting ? 'delete' : 'rename');

  return (
    <Dialog
      open={open}
      dismissDisabled={busy}
      onOpenChange={(value) => {
        if (value) {
          mutation.reset();
          setName(deleting ? '' : library.name);
          setMove(false);
        }
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" className="rounded-full">
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent
        morphFrom="shell"
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        {cleanup ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('deleted')}</DialogTitle>
              <Alert variant="warning">
                <DialogDescription>{t('cleanup')}</DialogDescription>
              </Alert>
            </DialogHeader>
            <DialogFooter>
              <Button className="rounded-full" onClick={libraryChanged}>
                {t('continue')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="flex min-w-0 flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (ready && !busy) mutation.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>{label}</DialogTitle>
              <DialogDescription>
                {t(deleting ? 'deleteHint' : 'renameHint', { name: preview?.name ?? library.name })}
              </DialogDescription>
            </DialogHeader>
            {deleting &&
              !preview &&
              (query.isError ? (
                <ErrorNotice
                  error={query.error}
                  retry={() => query.refetch()}
                  busy={query.isFetching}
                />
              ) : (
                <InlineLoading />
              ))}
            {preview && (
              <p className="text-sm tabular-nums">
                {t('counts', {
                  photos: preview.photos,
                  albums: preview.albums,
                  members: preview.members,
                })}
              </p>
            )}
            {preview?.busy && (
              <Alert
                variant="warning"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => query.refetch()}
                  >
                    {common('retry')}
                  </Button>
                }
              >
                {t('busy')}
              </Alert>
            )}
            {(!deleting || (preview && !preview.busy)) && (
              <FieldGroup>
                {preview?.managed && (
                  <Field orientation="horizontal" data-disabled={busy}>
                    <FieldContent>
                      <FieldLabel htmlFor="move-directory">{t('move')}</FieldLabel>
                      <FieldDescription id="move-hint">{t('keep')}</FieldDescription>
                    </FieldContent>
                    <Switch
                      id="move-directory"
                      aria-describedby="move-hint"
                      checked={move}
                      onCheckedChange={setMove}
                      disabled={busy}
                    />
                  </Field>
                )}
                <Field data-invalid={invalid}>
                  <FieldLabel className="wrap-anywhere" htmlFor="action-name">
                    {preview ? t('confirm', { name: preview.name }) : t('name')}
                  </FieldLabel>
                  <Input
                    id="action-name"
                    required
                    autoComplete="off"
                    maxLength={64}
                    readOnly={busy}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    aria-invalid={invalid}
                    aria-describedby={invalid ? 'action-name-error' : undefined}
                  />
                  {invalid && (
                    <FieldError id="action-name-error">
                      {common('auth.required', { field: t('name') })}
                    </FieldError>
                  )}
                </Field>
              </FieldGroup>
            )}
            <ErrorNotice error={mutation.error} />
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" className="rounded-full" disabled={busy}>
                  {common('cancel')}
                </Button>
              </DialogClose>
              <ActionButton
                type="submit"
                variant={deleting ? 'destructive' : 'default'}
                className="rounded-full"
                disabled={!ready}
                busy={busy}
              >
                {label}
              </ActionButton>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function LibraryActions({ library }: { library: Library }) {
  const t = useTranslations('libraryActions');
  const { libraryChanged } = useSession();
  if (library.role !== 'OWNER') {
    return (
      <ConfirmDialog
        morphFrom="shell"
        label={t('leave')}
        description={t('leaveHint', { name: library.name })}
        action={leaveLibrary}
        onDone={libraryChanged}
      />
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <OwnerDialog library={library} />
      {library.id !== 1 && <OwnerDialog library={library} deleting />}
    </div>
  );
}
