import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { CopyButton } from '@/components/copy-button';
import { DateTime } from '@/components/date-time';
import { EmptyText, ErrorNotice } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

import { ChoiceGroup } from '../choice-group';
import {
  invite,
  librariesQuery,
  membersQuery,
  revoke,
  transferLibrary,
  updateMember,
  type GuestRole,
  type Library,
} from './api';

function RoleChoice({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: GuestRole;
  onChange: (role: GuestRole) => void;
  disabled: boolean;
}) {
  const t = useTranslations('auth.roles');
  return (
    <ChoiceGroup<GuestRole>
      label={label}
      options={[
        { value: 'VIEWER', label: t('VIEWER') },
        { value: 'EDITOR', label: t('EDITOR') },
      ]}
      value={value}
      onChange={onChange}
      disabled={disabled}
    />
  );
}

function InvitationDialog({ disabled, refresh }: { disabled: boolean; refresh: () => void }) {
  const t = useTranslations('libraries');
  const common = useTranslations();
  const [role, setRole] = useState<GuestRole>('VIEWER');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [link, setLink] = useState('');

  async function create() {
    setBusy(true);
    setError(null);
    try {
      // Keep the one-time token out of the query and mutation caches.
      const { token } = await invite(role);
      setLink(`${window.location.origin}/invite#${token}`);
      refresh();
    } catch (reason) {
      setError(reason as Error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      dismissDisabled={busy}
      onOpenChange={(open) => {
        if (open) return;
        setLink('');
        setCopyFailed(false);
        setRole('VIEWER');
        setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" className="rounded-full" disabled={disabled}>
          {t('invite')}
        </Button>
      </DialogTrigger>
      <DialogContent morphFrom="shell" className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t(link ? 'link' : 'invite')}</DialogTitle>
          <DialogDescription>{t(link ? 'once' : 'inviteHint')}</DialogDescription>
        </DialogHeader>
        {link ? (
          <>
            <div className="flex min-w-0 items-center gap-2">
              <Input
                aria-label={t('link')}
                readOnly
                value={link}
                onFocus={(event) => event.currentTarget.select()}
              />
              <CopyButton
                text={link}
                label={t('copy')}
                copiedLabel={t('copied')}
                onFailureChange={setCopyFailed}
              />
            </div>
            {copyFailed && <Alert>{t('copyFailed')}</Alert>}
          </>
        ) : (
          <FieldGroup>
            <Field>
              <FieldLabel asChild>
                <span>{common('auth.role')}</span>
              </FieldLabel>
              <RoleChoice
                label={common('auth.role')}
                value={role}
                onChange={setRole}
                disabled={busy}
              />
            </Field>
          </FieldGroup>
        )}
        <ErrorNotice error={error} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant={link ? 'default' : 'outline'} className="rounded-full" disabled={busy}>
              {common(link ? 'close' : 'cancel')}
            </Button>
          </DialogClose>
          {!link && (
            <ActionButton busy={busy} className="rounded-full" onClick={create}>
              {t('invite')}
            </ActionButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Members({ library, disabled }: { library: Library; disabled: boolean }) {
  const t = useTranslations('libraries');
  const actions = useTranslations('libraryActions');
  const { libraryChanged } = useSession();
  const client = useQueryClient();
  const roles = useTranslations('auth.roles');
  const query = useQuery(membersQuery(library.id));
  const { data, refetch } = query;
  const change = useMutation({
    mutationFn: ({ id, role }: { id: number; role: GuestRole }) => updateMember(id, role),
    onSuccess: () => refetch(),
  });
  const busy = disabled || change.isPending;

  if (query.isPending) return <SectionSkeleton variant="list" />;
  return (
    <>
      <section className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6">
        <h3 className="text-lg font-medium wrap-anywhere">
          {t('members', { name: library.name })}
        </h3>
        <ErrorNotice error={query.error} retry={() => refetch()} busy={query.isFetching} />
        <ErrorNotice error={change.error} />
        <ul className="flex flex-col gap-3">
          {data?.members.map(({ userId, username, role }) => (
            <li key={userId} className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-medium wrap-anywhere">{username}</span>
                {userId === data.userId && <Badge variant="secondary">{t('you')}</Badge>}
              </div>
              {role !== 'OWNER' && userId !== data.userId ? (
                <div className="flex flex-wrap items-center gap-2">
                  <RoleChoice
                    label={t('role', { name: username })}
                    value={role}
                    disabled={busy}
                    onChange={(role) => change.mutate({ id: userId, role })}
                  />
                  {library.role === 'OWNER' && library.id !== 1 && (
                    <ConfirmDialog
                      morphFrom="shell"
                      label={actions('transfer')}
                      description={actions('transferHint', { name: library.name, username })}
                      disabled={busy}
                      action={() => transferLibrary(userId)}
                      onDone={libraryChanged}
                    />
                  )}
                  <ConfirmDialog
                    morphFrom="shell"
                    label={t('remove')}
                    description={t('removeHint', { name: username })}
                    disabled={busy}
                    action={() => updateMember(userId)}
                    onDone={() => {
                      void refetch();
                      void client.invalidateQueries({ queryKey: librariesQuery.queryKey });
                    }}
                  />
                </div>
              ) : (
                <span className="text-muted-foreground">{roles(role)}</span>
              )}
            </li>
          ))}
        </ul>
      </section>
      {data && (
        <section className="flex flex-col gap-4 rounded-2xl border p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-lg font-medium">{t('invitations')}</h3>
            <InvitationDialog disabled={busy} refresh={() => refetch()} />
          </div>
          {!data.invitations.length && <EmptyText>{t('none')}</EmptyText>}
          <ul className="flex flex-col gap-3">
            {data.invitations.map(({ id, role, expiresAt }) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="flex flex-col gap-1">
                  <span className="font-medium">{roles(role)}</span>
                  <span className="text-xs text-muted-foreground">
                    {t('expires')} <DateTime value={expiresAt} />
                  </span>
                </div>
                <ConfirmDialog
                  morphFrom="shell"
                  label={t('revoke')}
                  description={t('revokeHint')}
                  disabled={busy}
                  action={() => revoke(id)}
                  onDone={() => refetch()}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
