'use client';

import { useMutation } from '@tanstack/react-query';
import { ChevronDown, Folder, Library as LibraryIcon, ScanLine, UserRound } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { Avatar } from 'radix-ui';
import { useId, useState } from 'react';

import { ErrorNotice, ErrorState } from '@/components/feedback';
import { ActionButton, SectionSkeleton } from '@/components/loading';
import { useSession } from '@/components/session';
import { useScanAvailability, useScanMutation } from '@/components/tasks/tasks';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { CardDisclosure } from '@/components/ui/card-disclosure';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

import { changeLibrary, useLibraries, type Library } from './api';
import { CreateLibrary } from './create-library';
import { DefaultLocation } from './default-location';
import { LibraryActions } from './library-actions';
import { Members } from './members';

function MemberAvatars({ library }: { library: Library }) {
  const initials = library.memberInitials ?? [''];
  const remaining = library.memberCount - initials.length;
  return (
    <span aria-hidden="true" className="flex items-center [&>*+*]:-ml-1.5">
      {initials.map((text, index) => (
        <Avatar.Root
          key={index}
          data-slot="member-avatar"
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-medium ring-2 ring-card',
            index % 2 === 0
              ? 'bg-secondary text-secondary-foreground'
              : 'bg-primary text-primary-foreground',
          )}
        >
          <Avatar.Fallback>{text || <UserRound className="size-4" />}</Avatar.Fallback>
        </Avatar.Root>
      ))}
      {remaining > 0 && (
        <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-muted px-1 text-xs text-muted-foreground ring-2 ring-card">
          +{remaining}
        </span>
      )}
    </span>
  );
}

function StartScan() {
  const t = useTranslations();
  const { activity, sources, canScan, scanning } = useScanAvailability();
  const scan = useScanMutation();
  return (
    <>
      <ActionButton
        className="rounded-full"
        variant="outline"
        icon={ScanLine}
        busy={scanning}
        disabled={!canScan}
        onClick={() => scan.mutate(undefined)}
      >
        {t(scanning ? 'scanRunning' : 'startScan')}
      </ActionButton>
      <ErrorNotice error={sources.error} retry={() => void sources.refetch()} />
      <ErrorNotice error={activity.error} retry={() => void activity.refetch()} />
      <ErrorNotice error={scan.error} />
    </>
  );
}

export default function LibrariesPage() {
  const t = useTranslations('libraries');
  const auth = useTranslations('auth');
  const shared = useTranslations();
  const { libraryChanged, user } = useSession();
  const query = useLibraries();
  const membersId = useId();
  const [showMembers, setShowMembers] = useState(false);
  const change = useMutation({ mutationFn: changeLibrary, onSuccess: () => libraryChanged() });
  const current = query.data?.libraries.find(({ id }) => id === query.data?.currentId);
  const { isPending: busy, variables: target } = change;

  if (query.isPending) return <SectionSkeleton variant="list" />;
  if (!query.data)
    return <ErrorState error={query.error} retry={() => query.refetch()} busy={query.isFetching} />;

  if (user.demo)
    return (
      <section aria-labelledby="libraries-title" className="flex flex-col gap-6">
        <h2 id="libraries-title" className="text-xl font-medium">
          {t('title')}
        </h2>
        <Card>
          <CardHeader>
            <CardTitle>{current?.name}</CardTitle>
            <CardDescription>
              {auth('guest')} · {auth('roles.VIEWER')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">{auth('demoPrivacy')}</p>
            <Button asChild variant="link">
              <Link href="/settings/overview">{shared('overview')}</Link>
            </Button>
          </CardContent>
        </Card>
        <ErrorNotice error={query.error} retry={() => query.refetch()} />
      </section>
    );

  return (
    <section aria-labelledby="libraries-title" className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="libraries-title" className="text-xl font-medium">
          {t('title')}
        </h2>
        <CreateLibrary disabled={busy} />
      </header>
      <ErrorNotice error={query.error} retry={() => query.refetch()} busy={query.isFetching} />
      <ErrorNotice error={change.error} />
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] items-start gap-4">
        {query.data.libraries.map((library) => {
          const { id, name, role, memberCount, sources } = library;
          const active = id === current?.id;
          const canManage = active && role === 'OWNER';
          const expanded = canManage && showMembers;
          return (
            <li key={id} className="min-w-0">
              <Card
                className={cn(
                  'gap-0 overflow-clip rounded-2xl py-0 motion-safe:transition-shadow',
                  !expanded && 'shadow-none',
                )}
              >
                <CardHeader className="p-5">
                  <CardTitle>
                    <h3 className="flex flex-wrap items-center gap-2">
                      <LibraryIcon
                        aria-hidden
                        className="size-4.5 shrink-0 text-muted-foreground"
                      />
                      <span className="min-w-0 wrap-anywhere">{name}</span>
                      {active && <Badge variant="success">{t('current')}</Badge>}
                    </h3>
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {auth(`roles.${role}`)} ·{' '}
                    {shared('storageSettings.members', { count: memberCount })}
                  </CardDescription>
                  {!active && (
                    <CardAction>
                      <ActionButton
                        variant="outline"
                        className="rounded-full"
                        disabled={busy}
                        busy={busy && 'libraryId' in target && target.libraryId === id}
                        aria-label={t('switchTo', { name })}
                        onClick={() => change.mutate({ libraryId: id })}
                      >
                        {t('switch')}
                      </ActionButton>
                    </CardAction>
                  )}
                </CardHeader>
                <CardContent className="flex flex-col gap-3 px-5 pb-5">
                  {!sources.length && (
                    <span className="text-xs text-muted-foreground">{shared('emptySources')}</span>
                  )}
                  {sources.map(({ label, managed, enabled }, index) => (
                    <span
                      key={index}
                      className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
                    >
                      <Folder aria-hidden="true" className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
                      {managed && (
                        <Badge variant="secondary">{shared('storageSettings.managed')}</Badge>
                      )}
                      {!enabled && (
                        <Badge variant="outline">{shared('storageSettings.disabled')}</Badge>
                      )}
                    </span>
                  ))}
                  <Separator />
                  {canManage ? (
                    <Button
                      variant="ghost"
                      className="-ml-2 h-auto w-fit max-w-full flex-wrap rounded-full px-2 py-1"
                      disabled={busy}
                      aria-expanded={expanded}
                      aria-controls={expanded ? membersId : undefined}
                      onClick={() => setShowMembers(!expanded)}
                    >
                      <MemberAvatars library={library} />
                      {t('manageMembers')}
                      <ChevronDown
                        data-icon="inline-end"
                        className={cn('motion-safe:transition-transform', expanded && 'rotate-180')}
                      />
                    </Button>
                  ) : (
                    <MemberAvatars library={library} />
                  )}
                </CardContent>
                {canManage && (
                  <CardDisclosure id={membersId} open={expanded}>
                    <div className="flex min-w-0 flex-col gap-4 px-5 pb-5">
                      <Members library={library} disabled={busy} />
                    </div>
                  </CardDisclosure>
                )}
                {active && (
                  <CardFooter className="mt-auto border-t px-3 py-3 sm:px-5">
                    <fieldset
                      disabled={busy}
                      className="flex min-w-0 basis-full flex-wrap items-center gap-2"
                    >
                      {role === 'OWNER' && <StartScan />}
                      {user.systemAdmin && role !== 'VIEWER' && (
                        <Button asChild variant="ghost" className="rounded-full">
                          <Link href="/settings/sources" prefetch={false}>
                            {t('manageSources')}
                          </Link>
                        </Button>
                      )}
                      <LibraryActions library={library} />
                    </fieldset>
                  </CardFooter>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      {user.systemAdmin && <DefaultLocation />}
    </section>
  );
}
