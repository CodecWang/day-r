import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, ChevronDown, UserMinus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { ConfirmDialog } from '@/components/confirm-dialog';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';

import { ChoiceGroup } from '../choice-group';
import { invite, revoke, transferLibrary, updateMember, type GuestRole, type Library } from './api';
import { librariesQuery, membersQuery } from './queries';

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
  const [open, setOpen] = useState(false);

  function changeOpen(value: boolean) {
    setOpen(value);
    if (value) return;
    setLink('');
    setCopyFailed(false);
    setRole('VIEWER');
    setError(null);
  }

  async function copyAndClose() {
    setBusy(true);
    try {
      await navigator.clipboard.writeText(link);
      changeOpen(false);
    } catch {
      setCopyFailed(true);
    } finally {
      setBusy(false);
    }
  }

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
    <Dialog open={open} dismissDisabled={busy} onOpenChange={changeOpen}>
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
            <Input
              aria-label={t('link')}
              readOnly
              value={link}
              onFocus={(event) => event.currentTarget.select()}
            />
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
          {link ? (
            <ActionButton busy={busy} className="rounded-full" onClick={copyAndClose}>
              {t('copyAndClose')}
            </ActionButton>
          ) : (
            <>
              <DialogClose asChild>
                <Button variant="outline" className="rounded-full" disabled={busy}>
                  {common('cancel')}
                </Button>
              </DialogClose>
              <ActionButton busy={busy} className="rounded-full" onClick={create}>
                {t('invite')}
              </ActionButton>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MemberMenu({
  userId,
  username,
  role,
  library,
  disabled,
  onChange,
  onRemoved,
}: {
  userId: number;
  username: string;
  role: GuestRole;
  library: Library;
  disabled: boolean;
  onChange: (role: GuestRole) => void;
  onRemoved: () => void;
}) {
  const t = useTranslations('libraries');
  const actions = useTranslations('libraryActions');
  const roles = useTranslations('auth.roles');
  const { libraryChanged } = useSession();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [action, setAction] = useState<'remove' | 'transfer' | null>(null);
  const transfer = action === 'transfer';
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            size="sm"
            variant="ghost"
            className="rounded-full"
            aria-label={`${t('role', { name: username })}: ${roles(role)}`}
            disabled={disabled}
          >
            {roles(role)}
            <ChevronDown data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (action) event.preventDefault();
          }}
        >
          <DropdownMenuRadioGroup
            value={role}
            onValueChange={(value) => {
              if (value !== role && (value === 'VIEWER' || value === 'EDITOR')) onChange(value);
            }}
          >
            <DropdownMenuRadioItem value="VIEWER">{roles('VIEWER')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="EDITOR">{roles('EDITOR')}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {library.role === 'OWNER' && library.id !== 1 && (
              <DropdownMenuItem onSelect={() => setAction('transfer')}>
                <ArrowRightLeft />
                {actions('transfer')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onSelect={() => setAction('remove')}>
              <UserMinus />
              {t('remove')}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {action && (
        <ConfirmDialog
          defaultOpen
          hideTrigger
          morphFrom="shell"
          label={transfer ? actions('transfer') : t('remove')}
          description={
            transfer
              ? actions('transferHint', { name: library.name, username })
              : t('removeHint', { name: username })
          }
          action={() => (transfer ? transferLibrary(userId) : updateMember(userId))}
          onDone={transfer ? libraryChanged : onRemoved}
          onClose={() => {
            setAction(null);
            triggerRef.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}

export function Members({ library, disabled }: { library: Library; disabled: boolean }) {
  const t = useTranslations('libraries');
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
      <section className="flex min-w-0 flex-col gap-4">
        <ErrorNotice error={query.error} retry={() => refetch()} busy={query.isFetching} />
        <ErrorNotice error={change.error} />
        <ul className="flex flex-col gap-3">
          {data?.members.map(({ userId, username, role }) => (
            <li key={userId} className="flex items-center justify-between gap-2 text-sm">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-medium wrap-anywhere">{username}</span>
                {userId === data.userId && <Badge variant="secondary">{t('you')}</Badge>}
              </div>
              {role !== 'OWNER' && userId !== data.userId ? (
                <MemberMenu
                  userId={userId}
                  username={username}
                  role={role}
                  library={library}
                  disabled={busy}
                  onChange={(role) => change.mutate({ id: userId, role })}
                  onRemoved={() => {
                    void refetch();
                    void client.invalidateQueries({ queryKey: librariesQuery.queryKey });
                  }}
                />
              ) : (
                <span className="text-muted-foreground">{roles(role)}</span>
              )}
            </li>
          ))}
        </ul>
      </section>
      {data && (
        <section className="flex min-w-0 flex-col gap-4">
          <Separator />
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
