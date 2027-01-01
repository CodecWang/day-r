'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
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

import {
  type Session,
  type SessionUser,
  getSession,
  signOut,
  updateUsername,
  updatePassword,
} from '@/lib/api/auth';
import { ApiError, sessionExpiredEvent, setRequestLibrary } from '@/lib/api/client';
import { resetPrivateState, selectAccountPreferences, useAppStore } from '@/lib/store';

import { NoLibrary } from './auth/no-library';
import { SignIn } from './auth/sign-in';
import { ErrorState } from './feedback';
import { InlineLoading } from './loading';
import { useNotify } from './ui/sonner';

const signedOut: Session = { setupRequired: false, user: null, expiresAt: null };

const SessionContext = createContext<{
  user: SessionUser;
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
      selectAccountPreferences(next.user?.userId, localStorage.getItem('theme') ?? 'system');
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
    getSession(controller.signal)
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
      await signOut();
    } catch (reason) {
      if (!(reason instanceof ApiError && reason.status === 401)) throw reason;
    }
    changed(signedOut);
  }

  async function changeUsername(currentPassword: string, newUsername: string) {
    try {
      const next = await updateUsername({ currentPassword, newUsername });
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
      await updatePassword({ currentPassword, newPassword });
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
      ) : 'unassigned' in session ? (
        <NoLibrary username={session.unassigned} onCreated={libraryChanged} logout={logout} />
      ) : (
        <SignIn setup={session.setupRequired} onSuccess={changed} />
      )}
    </main>
  );
}
