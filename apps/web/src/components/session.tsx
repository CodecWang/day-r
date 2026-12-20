'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { localeNames } from '@/i18n/config';
import { api, ApiError, sessionExpiredEvent, type Session, type SessionUser } from '@/lib/api';
import { resetPrivateState, useAppStore } from '@/lib/store';

import { ErrorNotice, ErrorState } from './feedback';
import { ActionButton, InlineLoading } from './loading';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from './ui/field';
import { Input } from './ui/input';
import { useNotify } from './ui/sonner';

const signedOut: Session = { setupRequired: false, user: null, expiresAt: null };
const SessionContext = createContext<{
  user: SessionUser;
  logout: () => Promise<void>;
  changeUsername: (currentPassword: string, newUsername: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
} | null>(null);

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Sign-in required');
  return session;
}

export function SessionGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (
    process.env.NODE_ENV === 'development' &&
    (pathname === '/dev/feedback' || pathname === '/dev/tasks' || pathname === '/dev/navigation')
  ) {
    return children;
  }
  return <SessionBoundary>{children}</SessionBoundary>;
}

function SessionBoundary({ children }: { children: ReactNode }) {
  const t = useTranslations('auth');
  const { dismiss, success } = useNotify();
  const client = useQueryClient();
  const router = useRouter();
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const applySession = useCallback(
    (next: Session) => {
      if (next.user && Date.parse(next.expiresAt) <= Date.now()) next = signedOut;
      const owner = next.user?.username ?? null;
      if (!owner || useAppStore.getState().sessionOwner !== owner) {
        client.clear();
        dismiss();
        resetPrivateState(owner);
      }
      setSession(next);
    },
    [client, dismiss],
  );

  useEffect(() => {
    const controller = new AbortController();
    api
      .session(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) applySession(next);
      })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        if (reason instanceof ApiError && (reason.status === 401 || reason.status === 403)) {
          applySession(signedOut);
          return;
        }
        setError(reason);
      });
    return () => controller.abort();
  }, [applySession, attempt]);

  const leave = useCallback(() => {
    applySession(signedOut);
    router.replace('/photos');
  }, [applySession, router]);

  useEffect(() => {
    if (!session?.user) return;
    const deadline = Date.parse(session.expiresAt);
    let timeout: ReturnType<typeof setTimeout>;
    function checkExpiry() {
      clearTimeout(timeout);
      const remaining = deadline - Date.now();
      if (remaining <= 0) leave();
      else timeout = setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647));
    }
    checkExpiry();
    window.addEventListener(sessionExpiredEvent, leave);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener(sessionExpiredEvent, leave);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [session, leave]);

  useEffect(() => {
    // Cookies are shared across tabs; never keep the former user's library mounted.
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('dayr-session');
    channelRef.current = channel;
    channel.onmessage = () => window.location.replace('/photos');
    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

  function changed(next: Session) {
    if (next.user) applySession(next);
    else leave();
    channelRef.current?.postMessage('changed');
  }

  async function logout() {
    try {
      await api.logout();
    } catch (reason) {
      if (!(reason instanceof ApiError && reason.status === 401)) throw reason;
    }
    changed(signedOut);
  }

  async function changeUsername(currentPassword: string, newUsername: string) {
    try {
      const next = await api.changeUsername({ currentPassword, newUsername });
      if (next.user && useAppStore.getState().sessionOwner === session?.user?.username) {
        useAppStore.setState({ sessionOwner: next.user.username });
      }
      changed(next);
      if (next.user) success('username-changed', t('usernameChanged'));
    } catch (reason) {
      if (!(reason instanceof ApiError && reason.status === 401)) throw reason;
      leave();
    }
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    try {
      await api.changePassword({ currentPassword, newPassword });
    } catch (reason) {
      if (!(reason instanceof ApiError && reason.status === 401)) throw reason;
      leave();
      return;
    }
    changed(signedOut);
    success('password-changed', t('passwordChanged'), 4000);
  }

  if (session?.user) {
    return (
      <SessionContext value={{ user: session.user, logout, changeUsername, changePassword }}>
        {children}
      </SessionContext>
    );
  }
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <title>{session ? `${t(session.setupRequired ? 'setup' : 'login')} · DayR` : 'DayR'}</title>
      {error ? (
        <ErrorState
          error={error}
          retry={() => {
            setError(null);
            setAttempt((value) => value + 1);
          }}
        />
      ) : !session ? (
        <InlineLoading />
      ) : (
        <SignIn setup={session.setupRequired} onSuccess={changed} />
      )}
    </main>
  );
}

function SignIn({ setup, onSuccess }: { setup: boolean; onSuccess: (session: Session) => void }) {
  const t = useTranslations('auth');
  const language = useAppStore((state) => state.language);
  const alternate = language === 'en' ? 'zh' : 'en';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const status = error instanceof ApiError ? error.status : null;
  const [claimed, setClaimed] = useState(false);
  const isSetup = setup && !claimed;
  const [invalid, setInvalid] = useState<{ field: string; empty: boolean } | null>(null);

  function guidance(field: 'code' | 'username' | 'password') {
    const hint = t(`${field}Hint`);
    if (invalid?.field === field)
      return (
        <FieldError id={`${field}-hint`}>
          {invalid.empty ? t('required', { field: t(field) }) : hint}
        </FieldError>
      );
    return isSetup && <FieldDescription id={`${field}-hint`}>{hint}</FieldDescription>;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    const firstInvalid = event.currentTarget.querySelector<HTMLInputElement>('input:invalid');
    if (firstInvalid) {
      setInvalid({ field: firstInvalid.name, empty: firstInvalid.validity.valueMissing });
      firstInvalid.focus();
      return;
    }
    setInvalid(null);
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const next = await api.signIn({
        username: String(data.get('username')),
        password: String(data.get('password')),
        ...(isSetup && { code: String(data.get('code')) }),
      });
      if (!next.user) throw new Error('Sign-in failed');
      onSuccess(next);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) setClaimed(true);
      setError(reason as Error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h1>DayR</h1>
        </CardTitle>
        <CardDescription>{t(isSetup ? 'setupHint' : 'loginHint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          id="signin"
          method="post"
          noValidate
          onSubmit={submit}
          onChange={(event) => {
            if (event.target instanceof HTMLInputElement && invalid?.field === event.target.name)
              setInvalid(null);
            if (status !== 409) setError(null);
          }}
        >
          <FieldGroup>
            {isSetup && (
              <Field data-invalid={invalid?.field === 'code'}>
                <FieldLabel htmlFor="code">{t('code')}</FieldLabel>
                <Input
                  id="code"
                  name="code"
                  required
                  readOnly={busy}
                  aria-invalid={invalid?.field === 'code'}
                  type="password"
                  autoComplete="off"
                  pattern="[0-9a-fA-F]{32}"
                  aria-describedby="code-hint"
                />
                {guidance('code')}
              </Field>
            )}
            <Field data-invalid={invalid?.field === 'username'}>
              <FieldLabel htmlFor="username">{t('username')}</FieldLabel>
              <Input
                id="username"
                name="username"
                required
                readOnly={busy}
                aria-invalid={invalid?.field === 'username'}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                pattern="[A-Za-z0-9_.]{3,32}"
                title={t('usernameHint')}
                aria-describedby={
                  isSetup || invalid?.field === 'username' ? 'username-hint' : undefined
                }
              />
              {guidance('username')}
            </Field>
            <Field data-invalid={invalid?.field === 'password'}>
              <FieldLabel htmlFor="password">{t('password')}</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                required
                readOnly={busy}
                aria-invalid={invalid?.field === 'password'}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                minLength={12}
                maxLength={128}
                aria-describedby={
                  isSetup || invalid?.field === 'password' ? 'password-hint' : undefined
                }
              />
              {guidance('password')}
            </Field>
            <ErrorNotice
              error={error}
              message={
                status === 409
                  ? t('claimed')
                  : status === 401
                    ? t(isSetup ? 'invalidCode' : 'invalidLogin')
                    : undefined
              }
            />
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter className="flex flex-wrap justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          className="rounded-full"
          lang={alternate}
          onClick={() => useAppStore.getState().setPreferences({ language: alternate })}
        >
          {localeNames[alternate]}
        </Button>
        <ActionButton type="submit" form="signin" busy={busy} className="rounded-full">
          {t(isSetup ? 'setup' : 'login')}
        </ActionButton>
      </CardFooter>
    </Card>
  );
}
