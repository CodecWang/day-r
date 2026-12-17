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
import { toast } from 'sonner';

import { localeNames } from '@/i18n/config';
import { api, ApiError, sessionExpiredEvent, type Session, type SessionUser } from '@/lib/api';
import { resetPrivateState, useAppStore } from '@/lib/store';

import { ErrorNotice, ErrorState } from './feedback';
import { ActionButton, InlineLoading } from './loading';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import { Field, FieldDescription, FieldGroup, FieldLabel } from './ui/field';
import { Input } from './ui/input';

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
        toast.dismiss();
        resetPrivateState(owner);
      }
      setSession(next);
    },
    [client],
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
      if (next.user) toast.success(t('usernameChanged'));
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
    toast.success(t('passwordChanged'));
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

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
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
        <form id="signin" method="post" onSubmit={submit}>
          <FieldGroup>
            {isSetup && (
              <Field>
                <FieldLabel htmlFor="code">{t('code')}</FieldLabel>
                <Input
                  id="code"
                  name="code"
                  required
                  type="password"
                  autoComplete="off"
                  pattern="[0-9a-fA-F]{32}"
                  aria-describedby="code-hint"
                />
                <FieldDescription id="code-hint">{t('codeHint')}</FieldDescription>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="username">{t('username')}</FieldLabel>
              <Input
                id="username"
                name="username"
                required
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                pattern="[A-Za-z0-9_.]{3,32}"
                title={t('usernameHint')}
                aria-describedby={isSetup ? 'username-hint' : undefined}
              />
              {isSetup && (
                <FieldDescription id="username-hint">{t('usernameHint')}</FieldDescription>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor="password">{t('password')}</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                required
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                minLength={12}
                maxLength={128}
                aria-describedby={isSetup ? 'password-hint' : undefined}
              />
              {isSetup && (
                <FieldDescription id="password-hint">{t('passwordHint')}</FieldDescription>
              )}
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
