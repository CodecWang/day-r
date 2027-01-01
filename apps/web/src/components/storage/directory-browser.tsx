import { ArrowUp, ChevronRight, Ellipsis, Folder, FolderPlus, HardDrive } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { type Ref } from 'react';

import { relativeDirectory } from '@/lib/content-sources';

import { EmptyState, EmptyText, ErrorNotice } from '../feedback';
import { IconButton } from '../icon-button';
import { SectionSkeleton } from '../loading';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { DirectoryEntry, useDirectoryListing } from './use-directory-listing';

export function DirectoryBrowser({
  home,
  trail,
  listing,
  sourcePath,
  busy,
  navigate,
  pathRef,
  newFolderRef,
  onCreate,
}: {
  home: DirectoryEntry[];
  trail: DirectoryEntry[];
  listing: ReturnType<typeof useDirectoryListing>;
  sourcePath?: string;
  busy: boolean;
  navigate: (next: DirectoryEntry[]) => void;
  pathRef: Ref<HTMLSpanElement>;
  newFolderRef: Ref<HTMLButtonElement>;
  onCreate: () => void;
}) {
  const t = useTranslations();
  const { query, directory, entries } = listing;
  const current = trail.at(-1);
  const path = current?.path ?? null;
  const parent = trail.at(-2);
  const ancestors = trail.slice(0, -2);
  const canGoUp = trail.length > home.length;
  return (
    <>
      <div className="grid min-w-0 grid-cols-[auto_1fr_auto_auto] items-center gap-1 sm:flex">
        <nav
          aria-label={t('folderTrail')}
          className="contents text-sm sm:flex sm:min-w-0 sm:flex-1 sm:items-center sm:gap-1"
        >
          {current ? (
            <IconButton
              className="size-10"
              label={t(sourcePath !== undefined ? 'sourceRoot' : 'storageRoots')}
              onClick={() => navigate(home)}
              disabled={busy}
            >
              <HardDrive />
            </IconButton>
          ) : (
            <span className="col-span-2 flex items-center gap-2 px-3 font-medium">
              <HardDrive aria-hidden className="size-4" />
              {t('storageRoots')}
            </span>
          )}
          {ancestors.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton label={t('moreFolders')} size="icon-sm" disabled={busy}>
                  <Ellipsis />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-w-[calc(100vw-2rem)]">
                <DropdownMenuGroup>
                  {ancestors.map((entry, index) => (
                    <DropdownMenuItem
                      key={entry.path}
                      className="wrap-anywhere"
                      onSelect={() => navigate(trail.slice(0, index + 1))}
                    >
                      {entry.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {current && (
            <div className="col-span-full row-start-2 flex min-w-0 flex-1 items-center gap-1 px-3 sm:px-0">
              {parent && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="max-w-1/3 min-w-0 shrink rounded-full px-1"
                  disabled={busy}
                  onClick={() => navigate(trail.slice(0, -1))}
                >
                  <span className="truncate" title={parent.name}>
                    {parent.name}
                  </span>
                </Button>
              )}
              <ChevronRight
                aria-hidden
                className="hidden size-3 shrink-0 text-muted-foreground not-first:block sm:block"
              />
              <span
                ref={pathRef}
                tabIndex={-1}
                aria-current="location"
                aria-live="polite"
                title={current.name}
                className="min-w-0 flex-1 truncate font-medium"
              >
                {current.name}
              </span>
            </div>
          )}
        </nav>
        {sourcePath === undefined && path !== null && (
          <IconButton
            className="col-start-3 row-start-1"
            ref={newFolderRef}
            label={t('newFolder')}
            disabled={busy || !directory.isSuccess || !directory.data.writable}
            onClick={onCreate}
          >
            <FolderPlus />
          </IconButton>
        )}
        <IconButton
          className="col-start-4 row-start-1"
          label={t('parentDirectory')}
          disabled={!canGoUp || busy}
          onClick={() => navigate(trail.slice(0, -1))}
        >
          <ArrowUp />
        </IconButton>
      </div>
      {sourcePath === undefined && directory.data?.writable === false && (
        <p className="px-3 text-sm text-muted-foreground">{t('folderReadOnly')}</p>
      )}
      <div
        className="flex max-h-64 min-h-48 min-w-0 flex-col overflow-y-auto"
        aria-busy={query.isFetching}
      >
        {query.isPending && <SectionSkeleton variant="list" />}
        <ErrorNotice error={query.error} retry={() => void query.refetch()} />
        {query.isSuccess &&
          entries?.length === 0 &&
          (path === null ? (
            <EmptyState icon={HardDrive} title={t('noStorageRoots')} />
          ) : (
            <div className="px-3">
              <EmptyText>{t('noSubdirectories')}</EmptyText>
            </div>
          ))}
        {!query.isError && !!entries?.length && (
          <ul aria-label={t('availableDirectories')} className="flex min-w-0 flex-col gap-1">
            {entries.map((entry) => (
              <li key={entry.path} className="min-w-0">
                <Button
                  variant="ghost"
                  className="h-auto w-full min-w-0 justify-start rounded-full py-3 whitespace-normal"
                  disabled={
                    busy || (sourcePath !== undefined && !relativeDirectory(sourcePath, entry.path))
                  }
                  onClick={() => navigate([...trail, entry])}
                >
                  <Folder data-icon="inline-start" />
                  <span className="min-w-0 flex-1 text-left wrap-anywhere">{entry.name}</span>
                  <ChevronRight data-icon="inline-end" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
