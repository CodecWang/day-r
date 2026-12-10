'use client';

import { useRef, useState } from 'react';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUp, ChevronRight, Folder, HardDrive, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { storagePathContains } from '@day-r/dto';
import { api } from '@/lib/api';
import { EmptyState, ErrorNotice, Loading } from './feedback';
import { IconButton } from './icon-button';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';

interface SourceSelection {
  path: string;
  replacePaths: string[];
}

export function DirectoryPicker({
  selectedPaths,
  onSelect,
  disabled,
}: {
  selectedPaths: string[];
  onSelect: (path: string, replacePaths: string[]) => Promise<unknown>;
  disabled: boolean;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState<string | null>(null);
  const [replacement, setReplacement] = useState<SourceSelection | null>(null);
  const selectButton = useRef<HTMLButtonElement>(null);
  const add = useMutation({
    mutationFn: (selection: SourceSelection) => onSelect(selection.path, selection.replacePaths),
    onSuccess: () => {
      setReplacement(null);
      setOpen(false);
    },
  });
  const roots = useQuery({
    queryKey: ['storage', 'roots'],
    queryFn: ({ signal }) => api.storageRoots(signal),
    enabled: open && path === null,
  });
  const directory = useQuery({
    queryKey: ['storage', 'directories', path],
    queryFn: path === null ? skipToken : ({ signal }) => api.storageDirectories(path, signal),
    enabled: open && path !== null,
  });
  const query = path === null ? roots : directory;
  const entries =
    path === null
      ? roots.data?.roots.map(({ path }) => ({ path, name: path }))
      : directory.data?.directories;
  const coveringSource =
    path === null ? undefined : selectedPaths.find((source) => storagePathContains(source, path));
  const alreadyAdded =
    path !== null && coveringSource !== undefined && storagePathContains(path, coveringSource);
  const coveredSources =
    path === null ? [] : selectedPaths.filter((source) => storagePathContains(path, source));
  const exceedsLimit = selectedPaths.length - coveredSources.length + 1 > 100;

  function navigate(next: string | null) {
    setPath(next);
    setReplacement(null);
    add.reset();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!add.isPending) {
          setOpen(value);
          navigate(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button className="rounded-full" disabled={disabled}>
          <Plus data-icon="inline-start" />
          {t('addSource')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('addSource')}</DialogTitle>
          <DialogDescription>{t('chooseSourceHint')}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            className="rounded-full"
            onClick={() => navigate(null)}
            disabled={add.isPending}
          >
            <HardDrive data-icon="inline-start" />
            {t('storageRoots')}
          </Button>
          <IconButton
            label={t('parentDirectory')}
            disabled={path === null || add.isPending || directory.isPending}
            onClick={() => navigate(directory.data?.parent ?? null)}
          >
            <ArrowUp />
          </IconButton>
        </div>
        {path !== null && (
          <p className="break-all font-mono text-sm" aria-live="polite">
            {path}
          </p>
        )}
        <div
          className="flex max-h-64 min-h-48 flex-col overflow-y-auto"
          aria-busy={query.isFetching}
        >
          {query.isPending && <Loading />}
          <ErrorNotice error={query.error} retry={() => void query.refetch()} />
          {!query.isError && entries?.length === 0 && (
            <EmptyState title={t(path === null ? 'noStorageRoots' : 'noSubdirectories')} />
          )}
          {!query.isError && !!entries?.length && (
            <ul aria-label={t('availableDirectories')} className="flex flex-col gap-1">
              {entries.map((entry) => (
                <li key={entry.path}>
                  <Button
                    variant="ghost"
                    className="h-auto w-full justify-start rounded-full py-3"
                    disabled={add.isPending}
                    onClick={() => navigate(entry.path)}
                  >
                    <Folder data-icon="inline-start" />
                    <span className="min-w-0 flex-1 whitespace-normal break-all text-left">
                      {entry.name}
                    </span>
                    <ChevronRight data-icon="inline-end" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {coveringSource !== undefined && !alreadyAdded && (
          <output className="break-all text-sm text-muted-foreground">
            {t('sourceCoveredBy', { path: coveringSource })}
          </output>
        )}
        {path !== null && exceedsLimit && (
          <output className="text-sm text-muted-foreground">{t('sourceLimit')}</output>
        )}
        <ErrorNotice error={replacement === null ? add.error : null} />
        <DialogFooter>
          <Button
            variant="outline"
            className="rounded-full"
            disabled={add.isPending}
            onClick={() => setOpen(false)}
          >
            {t('cancel')}
          </Button>
          <Button
            ref={selectButton}
            className="rounded-full"
            disabled={
              path === null ||
              !directory.data ||
              directory.isError ||
              directory.isFetching ||
              coveringSource !== undefined ||
              add.isPending ||
              exceedsLimit
            }
            onClick={() => {
              if (path !== null) {
                const selection = { path, replacePaths: coveredSources };
                if (coveredSources.length) setReplacement(selection);
                else add.mutate(selection);
              }
            }}
          >
            {t(
              add.isPending
                ? 'loading'
                : alreadyAdded
                  ? 'sourceAlreadyAdded'
                  : coveringSource !== undefined
                    ? 'sourceCovered'
                    : 'addSelectedSource',
            )}
          </Button>
        </DialogFooter>
        <Dialog
          open={replacement !== null}
          onOpenChange={(value) => {
            if (!value && !add.isPending) {
              setReplacement(null);
              add.reset();
            }
          }}
        >
          <DialogContent
            className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (open) selectButton.current?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('replaceCoveredSources')}</DialogTitle>
              <DialogDescription>{t('replaceCoveredSourcesHint')}</DialogDescription>
            </DialogHeader>
            <p className="break-all font-mono text-sm">{replacement?.path}</p>
            <ul
              aria-label={t('coveredSources')}
              className="flex max-h-48 flex-col gap-2 overflow-y-auto"
            >
              {replacement?.replacePaths.map((source) => (
                <li key={source} className="break-all font-mono text-sm">
                  {source}
                </li>
              ))}
            </ul>
            <ErrorNotice error={add.error} />
            <DialogFooter>
              <Button
                variant="outline"
                className="rounded-full"
                disabled={add.isPending}
                onClick={() => {
                  setReplacement(null);
                  add.reset();
                }}
              >
                {t('cancel')}
              </Button>
              <Button
                className="rounded-full"
                disabled={add.isPending}
                onClick={() => {
                  if (replacement !== null) add.mutate(replacement);
                }}
              >
                {t(add.isPending ? 'loading' : 'replaceCoveredSources')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
