'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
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

import { changeLibrary } from '@/app/settings/libraries/api';
import { localeNames } from '@/i18n/config';
import {
  api,
  ApiError,
  sessionExpiredEvent,
  setRequestLibrary,
  type Session,
  type SessionUser,
} from '@/lib/api';
import { streets } from '@/lib/map-source';
import { resetPrivateState, selectAccountPreferences, useAppStore } from '@/lib/store';

import { CopyButton } from './copy-button';
import { DayRLogo, DayRWordmark } from './dayr-logo';
import { ErrorNotice, ErrorState } from './feedback';
import { ActionButton, InlineLoading } from './loading';
import { ProjectLinks } from './project-links';
import { Button } from './ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from './ui/field';
import { Input } from './ui/input';
import { useNotify } from './ui/sonner';

const signedOut = { setupRequired: false, user: null, expiresAt: null } satisfies Session;

function SetupCodeHelp() {
  const t = useTranslations('auth');
  const [copyFailed, setCopyFailed] = useState(false);
  return (
    <Collapsible className="min-w-0 text-foreground">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="group h-auto min-h-9 max-w-full rounded-full text-left whitespace-normal"
        >
          {t('codeHelp')}
          <ChevronDown
            aria-hidden="true"
            data-icon="inline-end"
            className="transition-transform duration-200 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-3 pt-2 text-sm">
          <p className="text-muted-foreground">{t('codeRenew')}</p>
          {[
            {
              label: t('dockerSetup'),
              command: 'docker compose exec api node apps/api/dist/setup.js',
            },
            { label: t('sourceSetup'), command: 'pnpm auth:setup' },
          ].map(({ label, command }) => (
            <div key={command} className="flex flex-col gap-1">
              <p className="font-medium">{label}</p>
              <div className="flex items-start gap-2 rounded-lg bg-muted p-2">
                <code className="min-w-0 flex-1 text-xs leading-6 wrap-anywhere select-all">
                  {command}
                </code>
                <CopyButton
                  text={command}
                  label={t('copyCommand', { label })}
                  copiedLabel={t('commandCopied')}
                  onFailureChange={setCopyFailed}
                />
              </div>
            </div>
          ))}
          {copyFailed && <FieldError>{t('commandCopyFailed')}</FieldError>}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

const SessionContext = createContext<{
  user: SessionUser;
  expiresAt: string;
  libraryChanged: () => void;
  refreshLibrary: (libraryId: number) => void;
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
  if (pathname === '/invite' || (pathname === '/shared' && !window.location.search))
    return children;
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
  const { setTheme } = useTheme();
  const router = useRouter();
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const applySession = useCallback(
    (next: Session) => {
      if (next.expiresAt && Date.parse(next.expiresAt) <= Date.now()) next = signedOut;
      const owner = next.user?.userId
        ? `${next.user.userId}:${next.user.libraryId}`
        : (next.user?.username ?? null);
      setRequestLibrary(next.user?.libraryId);
      if (!owner && useAppStore.getState().sessionOwner) resetPrivateState(null);
      // Temporary guest IDs change on every visit. Keep preferences on this browser.
      selectAccountPreferences(
        next.user?.demo ? undefined : next.user?.userId,
        localStorage.getItem('theme') ?? 'system',
      );
      if (next.user?.userId) setTheme(useAppStore.getState().preferredTheme);
      if (!owner || useAppStore.getState().sessionOwner !== owner) {
        client.clear();
        dismiss();
        resetPrivateState(owner);
      }
      setSession(next);
    },
    [client, dismiss, setTheme],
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
    applySession(session?.user?.demo ? { ...signedOut, demo: true } : signedOut);
    router.replace('/photos');
  }, [applySession, router, session?.user?.demo]);

  useEffect(() => {
    if (!session?.expiresAt) return;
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
    if (next.expiresAt) applySession(next);
    else leave();
    channelRef.current?.postMessage('changed');
  }

  function libraryChanged() {
    channelRef.current?.postMessage('changed');
    window.location.replace('/photos');
  }

  function refreshLibrary(libraryId: number) {
    channelRef.current?.postMessage('changed');
    setRequestLibrary(libraryId);
    // Unmount the old library before refreshing permissions and scoped queries.
    setSession(undefined);
    setAttempt((value) => value + 1);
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
      <SessionContext
        value={{
          user: session.user,
          expiresAt: session.expiresAt,
          libraryChanged,
          refreshLibrary,
          logout,
          changeUsername,
          changePassword,
        }}
      >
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
      ) : 'demo' in session && session.demo ? (
        <DemoEntry onSuccess={changed} />
      ) : 'unassigned' in session ? (
        <NoLibrary username={session.unassigned} onCreated={libraryChanged} logout={logout} />
      ) : (
        <SignIn setup={session.setupRequired} onSuccess={changed} />
      )}
    </main>
  );
}

function LanguageSwitch() {
  const alternate = useLocale() === 'en' ? 'zh' : 'en';
  return (
    <Button
      type="button"
      variant="ghost"
      className="rounded-full"
      lang={alternate}
      onClick={() => useAppStore.getState().setPreferences({ language: alternate })}
    >
      {localeNames[alternate]}
    </Button>
  );
}

function DemoEntry({ onSuccess }: { onSuccess: (session: Session) => void }) {
  const t = useTranslations('auth');
  const common = useTranslations();
  const enter = useMutation({
    mutationFn: api.enterDemo,
    onSuccess: (session) => {
      onSuccess(session);
      if (session.user?.demo) useAppStore.getState().setPreferences({ mapSource: streets });
    },
  });
  return (
    <Card className="w-full max-w-sm text-center">
      <CardHeader className="justify-items-center">
        <div className="mb-2 rounded-[23%] bg-foreground p-2 text-background">
          <DayRLogo className="size-14" />
        </div>
        <CardTitle className="text-3xl">
          <h1>
            <DayRWordmark />
          </h1>
        </CardTitle>
        <CardDescription>{common('tagline')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm font-medium text-balance">{t('demoFeatures')}</p>
        <ActionButton
          className="min-h-11 w-full rounded-full"
          busy={enter.isPending}
          onClick={() => enter.mutate()}
        >
          {t('demoEnter')}
        </ActionButton>
        <ErrorNotice error={enter.error} />
        <p className="text-sm text-muted-foreground">{t('demoHint')}</p>
      </CardContent>
      <CardFooter className="flex-col gap-3">
        <p className="text-xs leading-relaxed text-pretty text-muted-foreground">
          {t('demoPrivacy')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-1">
          <ProjectLinks compact />
          <LanguageSwitch />
        </div>
      </CardFooter>
    </Card>
  );
}

function NoLibrary({
  username,
  onCreated,
  logout,
}: {
  username: string;
  onCreated: () => void;
  logout: () => Promise<void>;
}) {
  const t = useTranslations();
  const create = useMutation({ mutationFn: changeLibrary, onSuccess: onCreated });
  const signOut = useMutation({ mutationFn: logout });
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{username}</CardTitle>
        <CardDescription>{t('auth.noLibrary')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          id="create-library"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate({ name: String(new FormData(event.currentTarget).get('name')).trim() });
          }}
        >
          <Field>
            <FieldLabel htmlFor="library-name">{t('libraries.name')}</FieldLabel>
            <Input id="library-name" name="name" required maxLength={64} pattern=".*\S.*" />
          </Field>
          <ErrorNotice error={create.error ?? signOut.error} />
        </form>
      </CardContent>
      <CardFooter className="flex flex-wrap justify-between gap-2">
        <ActionButton
          variant="ghost"
          busy={signOut.isPending}
          disabled={create.isPending}
          onClick={() => signOut.mutate()}
        >
          {t('auth.logout')}
        </ActionButton>
        <ActionButton
          type="submit"
          form="create-library"
          busy={create.isPending}
          disabled={signOut.isPending}
        >
          {t('libraries.create')}
        </ActionButton>
      </CardFooter>
    </Card>
  );
}

export function SignIn({
  setup,
  onSuccess,
  invitation,
}: {
  setup: boolean;
  onSuccess: (session: Session, registered: boolean) => void;
  invitation?: { token: string; label: string };
}) {
  const t = useTranslations('auth');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const status = error instanceof ApiError ? error.status : null;
  const [claimed, setClaimed] = useState(false);
  const isSetup = setup && !claimed;
  const [register, setRegister] = useState(!!invitation);
  const creating = isSetup || register;
  const [invalid, setInvalid] = useState<{ field: string; empty: boolean } | null>(null);

  function guidance(field: 'code' | 'username' | 'password') {
    const hint = t(`${field}Hint`);
    if (invalid?.field === field)
      return (
        <FieldError id={`${field}-hint`}>
          {invalid.empty ? t('required', { field: t(field) }) : hint}
        </FieldError>
      );
    return creating && <FieldDescription id={`${field}-hint`}>{hint}</FieldDescription>;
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
      const credentials = {
        username: String(data.get('username')),
        password: String(data.get('password')),
      };
      const next =
        invitation && register
          ? await api.register(invitation.token, credentials)
          : await api.signIn({
              ...credentials,
              ...(isSetup && { code: String(data.get('code')) }),
            });
      if (!next.expiresAt) throw new Error('Sign-in failed');
      onSuccess(next, register);
    } catch (reason) {
      if (isSetup && reason instanceof ApiError && reason.status === 409) setClaimed(true);
      setError(reason as Error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h1 className="flex items-center gap-2">
            <DayRLogo className="size-5" />
            <DayRWordmark />
          </h1>
        </CardTitle>
        <CardDescription>
          {invitation?.label ?? t(isSetup ? 'setupHint' : 'loginHint')}
        </CardDescription>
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
                <SetupCodeHelp />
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
                  creating || invalid?.field === 'username' ? 'username-hint' : undefined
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
                autoComplete={creating ? 'new-password' : 'current-password'}
                minLength={12}
                maxLength={128}
                aria-describedby={
                  creating || invalid?.field === 'password' ? 'password-hint' : undefined
                }
              />
              {guidance('password')}
            </Field>
            <ErrorNotice
              error={error}
              message={
                invitation && status === 404
                  ? t('invitationInvalid')
                  : invitation && status === 409
                    ? t('usernameTaken')
                    : status === 409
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
        <LanguageSwitch />
        <ActionButton type="submit" form="signin" busy={busy} className="rounded-full">
          {t(register ? 'registerJoin' : isSetup ? 'setup' : 'login')}
        </ActionButton>
        {invitation && (
          <Button
            type="button"
            variant="link"
            disabled={busy}
            onClick={() => {
              setRegister(!register);
              setInvalid(null);
              setError(null);
            }}
          >
            {t(register ? 'existingAccount' : 'newAccount')}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
