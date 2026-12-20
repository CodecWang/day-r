'use client';

import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { ActionButton, InlineLoading } from '@/components/loading';
import { useSession } from '@/components/session';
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { ApiError } from '@/lib/api';

import { librariesQuery } from '../libraries/api';
import { SignOutButton } from '../sign-out-button';

const fields = {
  username: ['newUsername', 'currentPassword'],
  password: ['currentPassword', 'newPassword', 'confirmPassword'],
} as const;
type AccountField = (typeof fields)[keyof typeof fields][number];

function AccountDialog({ kind }: { kind: keyof typeof fields }) {
  const t = useTranslations('auth');
  const common = useTranslations();
  const { user, changePassword, changeUsername } = useSession();
  const rename = kind === 'username';
  const title = t(rename ? 'changeUsername' : 'changePassword');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [invalid, setInvalid] = useState<{
    field: AccountField;
    message: string;
    dependsOn?: AccountField;
  } | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get('currentPassword'));
    const newUsername = String(data.get('newUsername'));
    const newPassword = String(data.get('newPassword'));

    function reject(field: AccountField, message: string, dependsOn?: AccountField) {
      setInvalid({ field, message, dependsOn });
      form.querySelector<HTMLInputElement>(`#${field}`)?.focus();
    }

    setError(null);
    setInvalid(null);
    for (const field of fields[kind]) {
      if (!data.get(field)) return reject(field, t('required', { field: t(field) }));
    }
    if (rename) {
      if (!/^[A-Za-z0-9_.]{3,32}$/.test(newUsername))
        return reject('newUsername', t('usernameHint'));
      if (newUsername === user.username) return reject('newUsername', t('differentUsername'));
    } else {
      if (newPassword.length < 12 || newPassword.length > 128)
        return reject('newPassword', t('passwordHint'));
      if (currentPassword === newPassword)
        return reject('newPassword', t('differentPassword'), 'currentPassword');
      if (data.get('confirmPassword') !== newPassword)
        return reject('confirmPassword', t('passwordMismatch'), 'newPassword');
    }
    if (currentPassword.length < 12 || currentPassword.length > 128)
      return reject('currentPassword', t('invalidCurrentPassword'));

    setBusy(true);
    try {
      if (rename) await changeUsername(currentPassword, newUsername);
      else await changePassword(currentPassword, newPassword);
      setOpen(false);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === 'INVALID_CURRENT_PASSWORD') {
        reject('currentPassword', t('invalidCurrentPassword'));
      } else if (rename && reason instanceof ApiError && reason.status === 409) {
        reject('newUsername', t('usernameTaken'));
      } else {
        setError(reason as Error);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      dismissDisabled={busy}
      onOpenChange={(next) => {
        setInvalid(null);
        setError(null);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" className="rounded-full">
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent morphFrom="shell" className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t(rename ? 'usernameChangeHint' : 'changeHint')}</DialogDescription>
        </DialogHeader>
        <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-5">
          {!rename && (
            <input hidden readOnly name="username" autoComplete="username" value={user.username} />
          )}
          <FieldGroup>
            {fields[kind].map((field) => {
              const isInvalid = invalid?.field === field;
              const username = field === 'newUsername';
              const hint = username
                ? t('usernameHint')
                : field === 'newPassword'
                  ? t('passwordHint')
                  : null;
              return (
                <Field key={field} data-invalid={isInvalid}>
                  <FieldLabel htmlFor={field}>{t(field)}</FieldLabel>
                  <Input
                    id={field}
                    name={field}
                    required
                    readOnly={busy}
                    onChange={() => {
                      if (isInvalid || invalid?.dependsOn === field) setInvalid(null);
                      setError(null);
                    }}
                    type={username ? 'text' : 'password'}
                    defaultValue={username ? user.username : undefined}
                    autoCapitalize="none"
                    spellCheck={false}
                    autoComplete={
                      username
                        ? 'username'
                        : field === 'currentPassword'
                          ? 'current-password'
                          : 'new-password'
                    }
                    aria-invalid={isInvalid}
                    aria-describedby={
                      isInvalid ? 'account-error' : hint ? 'account-hint' : undefined
                    }
                  />
                  {hint && !isInvalid && (
                    <FieldDescription id="account-hint">{hint}</FieldDescription>
                  )}
                  {isInvalid && <FieldError id="account-error">{invalid.message}</FieldError>}
                </Field>
              );
            })}
          </FieldGroup>
          <ErrorNotice error={error} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy} className="rounded-full">
                {common('cancel')}
              </Button>
            </DialogClose>
            <ActionButton type="submit" busy={busy} className="rounded-full">
              {common('save')}
            </ActionButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AccountPage() {
  const t = useTranslations('auth');
  const libraries = useTranslations('libraries');
  const { user } = useSession();
  const query = useQuery(librariesQuery);
  const current = query.data?.libraries.find(({ id }) => id === query.data?.currentId);

  return (
    <section aria-labelledby="account-title" className="flex flex-col gap-6">
      <h2 id="account-title" className="text-xl font-medium">
        {t('account')}
      </h2>
      <div className="flex flex-col gap-5 rounded-2xl border p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <dl className="flex min-w-0 flex-col gap-1 text-sm">
            <dt className="font-medium">{t('username')}</dt>
            <dd className="wrap-anywhere text-muted-foreground">{user.username}</dd>
          </dl>
          <AccountDialog kind="username" />
        </div>
        <Separator />
        <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
          <div className="flex flex-col gap-1">
            <span className="font-medium">{t('password')}</span>
            <span aria-hidden className="tracking-wider text-muted-foreground">
              ••••••••
            </span>
          </div>
          <AccountDialog kind="password" />
        </div>
        <Separator />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            <span className="font-medium">{libraries('current')}</span>
            <div className="wrap-anywhere text-muted-foreground">
              {query.isPending ? <InlineLoading compact /> : current?.name}
            </div>
          </div>
          <Button asChild variant="outline" className="rounded-full">
            <Link href="/settings/libraries">{libraries('manage')}</Link>
          </Button>
        </div>
        <ErrorNotice error={query.error} retry={() => query.refetch()} busy={query.isFetching} />
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-3 text-sm">
          <dt className="text-muted-foreground">{t('role')}</dt>
          <dd>{t(`roles.${user.role}`)}</dd>
          <dt className="text-muted-foreground">{t('systemAdmin')}</dt>
          <dd>{t(user.systemAdmin ? 'yes' : 'no')}</dd>
        </dl>
        <div>
          <SignOutButton />
        </div>
      </div>
    </section>
  );
}
