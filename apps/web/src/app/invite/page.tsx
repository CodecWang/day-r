'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';

import { SignIn } from '@/components/auth/sign-in';
import { ErrorNotice } from '@/components/feedback';
import { ActionButton, InlineLoading } from '@/components/loading';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { getInvitation, getSession, acceptInvitation } from '@/lib/api/auth';
import { ApiError } from '@/lib/api/client';

function subscribe(callback: () => void) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

function finish() {
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('dayr-session');
    channel.postMessage('changed');
    channel.close();
  }
  window.location.replace('/photos');
}

export default function InvitePage() {
  const token = useSyncExternalStore(
    subscribe,
    () => window.location.hash.slice(1),
    () => '',
  );
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <Invitation key={token} token={token} />
    </div>
  );
}

function Invitation({ token }: { token: string }) {
  const t = useTranslations('auth');
  const libraries = useTranslations('libraries');
  const valid = /^[a-f0-9]{64}$/.test(token);
  const preview = useQuery({
    queryKey: ['invitation', token],
    enabled: valid,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const [invite, session] = await Promise.all([getInvitation(token), getSession()]);
      return { invite, session };
    },
  });
  const join = useMutation({ mutationFn: () => acceptInvitation(token), onSuccess: finish });
  const error = preview.error ?? join.error;
  const invalid = !valid || (error instanceof ApiError && error.status === 404);
  const data = preview.data;
  const label =
    data &&
    t('invitation', {
      name: data.invite.primary ? libraries('primary') : data.invite.name,
      role: t(`roles.${data.invite.role}`),
    });
  if (valid && preview.isPending) return <InlineLoading />;
  if (data && label && !data.session.expiresAt) {
    return (
      <SignIn
        setup={false}
        invitation={{ token, label }}
        onSuccess={(_session, registered) => {
          if (registered) finish();
          else void preview.refetch();
        }}
      />
    );
  }
  const username =
    data && ('unassigned' in data.session ? data.session.unassigned : data.session.user?.username);
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="wrap-anywhere">{label ?? 'DayR'}</CardTitle>
        {username && <CardDescription>{t('joinAs', { username })}</CardDescription>}
      </CardHeader>
      <CardContent>
        {invalid ? (
          <p role="alert">{t('invitationInvalid')}</p>
        ) : (
          <ErrorNotice
            error={error}
            message={
              error instanceof ApiError && error.code === 'ALREADY_MEMBER'
                ? t('alreadyMember')
                : undefined
            }
          />
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap justify-between gap-2">
        <Button asChild variant="outline" className="rounded-full">
          <Link href="/photos">DayR</Link>
        </Button>
        {username && !invalid && (
          <ActionButton
            busy={join.isPending}
            className="rounded-full"
            onClick={() => join.mutate()}
          >
            {t('accept')}
          </ActionButton>
        )}
      </CardFooter>
    </Card>
  );
}
