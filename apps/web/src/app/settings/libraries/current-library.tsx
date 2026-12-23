import { useMutation } from '@tanstack/react-query';
import { ChevronDown, Library as LibraryIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';

import { ErrorNotice } from '@/components/feedback';
import { ActionButton, InlineLoading } from '@/components/loading';
import { useSession } from '@/components/session';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { SessionUser } from '@/lib/api';

import { changeLibrary, useLibraries } from './api';

export function allowsSettings(
  path: string,
  user: Pick<SessionUser, 'role' | 'systemAdmin' | 'demo'>,
) {
  if (user.demo && (path === '/settings/storage' || path === '/settings/trash')) return false;
  if (path === '/settings/overview/duplicates') return user.systemAdmin && user.role === 'OWNER';
  if (path === '/settings/sources') return user.systemAdmin && user.role !== 'VIEWER';
  if (path === '/settings/people') return user.demo || user.role === 'OWNER';
  if (path === '/settings/tags') return user.demo || user.role !== 'VIEWER';
  return true;
}

export function CurrentLibrary() {
  const t = useTranslations('libraries');
  const roles = useTranslations('auth.roles');
  const pathname = usePathname();
  const { user, refreshLibrary } = useSession();
  const { data, isPending, error, refetch } = useLibraries();
  const change = useMutation({
    mutationFn: (libraryId: number) => changeLibrary({ libraryId }),
    onSuccess: ({ libraryId }) => refreshLibrary(libraryId),
  });
  const current = data?.libraries.find(({ id }) => id === data.currentId);
  if (isPending) return <InlineLoading compact />;
  if (!current || !data || error) return <ErrorNotice error={error} retry={() => void refetch()} />;
  const label = t('switchCurrent', { name: current.name });
  if (data.libraries.length === 1 || pathname?.startsWith('/settings/tasks/')) {
    return (
      <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <LibraryIcon aria-hidden className="size-4 shrink-0" />
        <span className="sr-only">{t('current')}</span>
        <span className="truncate" title={current.name}>
          {current.name}
        </span>
      </div>
    );
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ActionButton
            icon={LibraryIcon}
            busy={change.isPending}
            aria-label={label}
            title={label}
            variant="outline"
            size="sm"
            className="max-w-full self-start rounded-full"
          >
            <span className="truncate">{current.name}</span>
            <ChevronDown data-icon="inline-end" />
          </ActionButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-w-[calc(100vw-2rem)] min-w-52">
          <DropdownMenuRadioGroup
            value={String(current.id)}
            onValueChange={(value) => {
              const id = Number(value);
              if (id !== current.id && !change.isPending) change.mutate(id);
            }}
          >
            {data.libraries.map(({ id, name, role }) => (
              <DropdownMenuRadioItem
                key={id}
                value={String(id)}
                disabled={!allowsSettings(pathname, { role, systemAdmin: user.systemAdmin })}
              >
                <span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
                <span className="text-xs text-muted-foreground">{roles(role)}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ErrorNotice error={change.error} />
    </>
  );
}
