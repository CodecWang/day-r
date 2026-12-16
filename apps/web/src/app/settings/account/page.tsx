'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { ActionButton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';

import { SignOutButton } from '../sign-out-button';

const fields = ['currentPassword', 'newPassword', 'confirmPassword'] as const;
type PasswordField = (typeof fields)[number];

function ChangePasswordForm() {
  const t = useTranslations('auth');
  const { user, changePassword } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [invalid, setInvalid] = useState<{ field: PasswordField; message: string } | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get('currentPassword'));
    const newPassword = String(data.get('newPassword'));

    function reject(field: PasswordField, message: string) {
      setInvalid({ field, message });
      form.querySelector<HTMLInputElement>(`#${field}`)?.focus();
    }

    setError(null);
    setInvalid(null);
    if (newPassword.length < 12 || newPassword.length > 128)
      return reject('newPassword', t('passwordHint'));
    if (currentPassword === newPassword) return reject('newPassword', t('differentPassword'));
    if (data.get('confirmPassword') !== newPassword)
      return reject('confirmPassword', t('passwordMismatch'));

    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === 'INVALID_CURRENT_PASSWORD') {
        reject('currentPassword', t('invalidCurrentPassword'));
      } else {
        setError(reason as Error);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      method="post"
      onSubmit={submit}
      onChange={() => setInvalid(null)}
      aria-labelledby="password-title"
      className="flex flex-col gap-5"
    >
      <header className="flex flex-col gap-2">
        <h3 id="password-title" className="font-medium">
          {t('changePassword')}
        </h3>
        <p className="text-sm text-muted-foreground">{t('changeHint')}</p>
      </header>
      <input hidden readOnly name="username" autoComplete="username" value={user.username} />
      <FieldGroup>
        {fields.map((field) => {
          const isInvalid = invalid?.field === field;
          const isNew = field === 'newPassword';
          return (
            <Field key={field} data-invalid={isInvalid}>
              <FieldLabel htmlFor={field}>{t(field)}</FieldLabel>
              <Input
                id={field}
                name={field}
                required
                readOnly={busy}
                type="password"
                autoComplete={field === 'currentPassword' ? 'current-password' : 'new-password'}
                aria-invalid={isInvalid}
                aria-describedby={
                  isInvalid ? 'password-error' : isNew ? 'password-hint' : undefined
                }
              />
              {isNew && !isInvalid && (
                <FieldDescription id="password-hint">{t('passwordHint')}</FieldDescription>
              )}
              {isInvalid && <FieldError id="password-error">{invalid.message}</FieldError>}
            </Field>
          );
        })}
      </FieldGroup>
      <ErrorNotice error={error} />
      <ActionButton type="submit" busy={busy} className="self-start rounded-full">
        {t('changePassword')}
      </ActionButton>
    </form>
  );
}

export default function AccountPage() {
  const t = useTranslations('auth');
  const { user } = useSession();

  return (
    <section aria-labelledby="account-title" className="flex max-w-md flex-col gap-6">
      <h2 id="account-title" className="text-xl font-medium">
        {t('account')}
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t('username')}</dt>
        <dd className="wrap-anywhere">{user.username}</dd>
        <dt className="text-muted-foreground">{t('role')}</dt>
        <dd>{t(`roles.${user.role}`)}</dd>
        <dt className="text-muted-foreground">{t('systemAdmin')}</dt>
        <dd>{t(user.systemAdmin ? 'yes' : 'no')}</dd>
      </dl>
      <div>
        <SignOutButton />
      </div>
      <ChangePasswordForm />
    </section>
  );
}
