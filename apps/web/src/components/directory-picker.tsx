import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUp, ChevronRight, Folder, HardDrive, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState } from 'react';

import { api } from '@/lib/api';
import { canIgnoreDirectory, relativeDirectory } from '@/lib/content-sources';
import { storagePathContains } from '@day-r/dto';

import { EmptyState, EmptyText, ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { ActionButton, SectionSkeleton } from './loading';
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
  selectedPaths = [],
  source,
  onClose,
  onSelect,
  disabled,
}: {
  selectedPaths?: string[];
  source?: { path: string; exclusions: string[] };
  onClose?: () => void;
  onSelect: (path: string, replacePaths: string[]) => Promise<unknown>;
  disabled: boolean;
}) {
  const t = useTranslations();
  const title = t(source ? 'ignoreDirectory' : 'addSource');
  const [open, setOpen] = useState(!!source);
  const [path, setPath] = useState<string | null>(source?.path ?? null);
  const [replacement, setReplacement] = useState<SourceSelection | null>(null);
  const selectButtonRef = useRef<HTMLButtonElement>(null);
  const confirmationTitleRef = useRef<HTMLHeadingElement>(null);
  const wasConfirmingRef = useRef(false);

  useLayoutEffect(() => {
    if (open) {
      if (replacement !== null) confirmationTitleRef.current?.focus();
      else if (wasConfirmingRef.current) selectButtonRef.current?.focus();
    }
    wasConfirmingRef.current = open && replacement !== null;
  }, [open, replacement]);

  const add = useMutation({
    mutationFn: (selection: SourceSelection) => onSelect(selection.path, selection.replacePaths),
    onSuccess: () => {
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
  const parent = directory.data?.parent;
  const canGoUp =
    !source || (parent && (parent === source.path || relativeDirectory(source.path, parent)));
  const canIgnore = source && path && canIgnoreDirectory(source.path, path, source.exclusions);
  const parentPrefixLength = replacement
    ? replacement.path.replace(replacement.path.startsWith('/') ? /\/+$/ : /[\\/]+$/, '').length + 1
    : 0;

  function navigate(next: string | null) {
    setPath(next);
    setReplacement(null);
    add.reset();
  }

  function cancelReplacement() {
    setReplacement(null);
    add.reset();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (add.isPending) return;
        if (!value && replacement !== null) {
          cancelReplacement();
        } else {
          setOpen(value);
          navigate(source?.path ?? null);
        }
      }}
    >
      {!source && (
        <DialogTrigger asChild>
          <Button className="rounded-full" disabled={disabled}>
            <Plus data-icon="inline-start" />
            {title}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        className="grid-cols-1 [&_[data-slot=toolbar-panel-body]]:grid-cols-1"
        morphFrom="shell"
        morphResize
        onCloseAutoFocus={(event) => {
          if (!onClose) return;
          event.preventDefault();
          onClose();
        }}
        onMorphExitComplete={() => setReplacement(null)}
      >
        {replacement === null ? (
          <>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription className="wrap-anywhere">
                {source ? t('ignoreDirectoryHint', { path: source.path }) : t('chooseSourceHint')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                className="rounded-full"
                onClick={() => navigate(source?.path ?? null)}
                disabled={add.isPending}
              >
                <HardDrive data-icon="inline-start" />
                {t(source ? 'sourceRoot' : 'storageRoots')}
              </Button>
              <IconButton
                label={t('parentDirectory')}
                disabled={!canGoUp || path === null || add.isPending || directory.isPending}
                onClick={() => navigate(directory.data?.parent ?? null)}
              >
                <ArrowUp />
              </IconButton>
            </div>
            {path !== null && (
              <p className="min-w-0 px-3 font-mono text-sm wrap-anywhere" aria-live="polite">
                {path}
              </p>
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
                          add.isPending || (!!source && !relativeDirectory(source.path, entry.path))
                        }
                        onClick={() => navigate(entry.path)}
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
            {coveringSource !== undefined && !alreadyAdded && (
              <output className="text-sm break-all text-muted-foreground">
                {t('sourceCoveredBy', { path: coveringSource })}
              </output>
            )}
            {path !== null && exceedsLimit && (
              <output className="text-sm text-muted-foreground">{t('sourceLimit')}</output>
            )}
            {source && path !== source.path && !canIgnore && (
              <output className="text-sm text-muted-foreground">{t('ignoreOverlap')}</output>
            )}
            <ErrorNotice error={add.error} />
            <DialogFooter>
              <Button
                variant="outline"
                className="rounded-full"
                disabled={add.isPending}
                onClick={() => setOpen(false)}
              >
                {t('cancel')}
              </Button>
              <ActionButton
                ref={selectButtonRef}
                busy={add.isPending}
                className="rounded-full"
                disabled={
                  path === null ||
                  !directory.data ||
                  directory.isError ||
                  directory.isFetching ||
                  (!!source && !canIgnore) ||
                  coveringSource !== undefined ||
                  exceedsLimit
                }
                onClick={() => {
                  if (path !== null) {
                    if (source) {
                      const relative = relativeDirectory(source.path, path);
                      if (relative && canIgnore) add.mutate({ path: relative, replacePaths: [] });
                      return;
                    }
                    const selection = { path, replacePaths: coveredSources };
                    if (coveredSources.length) setReplacement(selection);
                    else add.mutate(selection);
                  }
                }}
              >
                {source
                  ? t('ignoreSelectedDirectory')
                  : t(
                      alreadyAdded
                        ? 'sourceAlreadyAdded'
                        : coveringSource !== undefined
                          ? 'sourceCovered'
                          : 'addSelectedSource',
                    )}
              </ActionButton>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle ref={confirmationTitleRef} tabIndex={-1}>
                {t('replaceCoveredSources')}
              </DialogTitle>
              <DialogDescription className="break-all">
                {t('replaceCoveredSourcesHint', { path: replacement.path })}
              </DialogDescription>
            </DialogHeader>
            <ul
              aria-label={t('coveredSources')}
              className="flex max-h-48 flex-col gap-2 overflow-y-auto"
            >
              {replacement.replacePaths.map((source) => (
                <li key={source} className="font-mono text-sm break-all">
                  <span className="text-muted-foreground">
                    {source.slice(0, parentPrefixLength)}
                  </span>
                  {source.slice(parentPrefixLength)}
                </li>
              ))}
            </ul>
            <ErrorNotice error={add.error} />
            <DialogFooter>
              <Button
                variant="outline"
                className="rounded-full"
                disabled={add.isPending}
                onClick={cancelReplacement}
              >
                {t('cancel')}
              </Button>
              <ActionButton
                className="rounded-full"
                busy={add.isPending}
                onClick={() => add.mutate(replacement)}
              >
                {t('replaceCoveredSources')}
              </ActionButton>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
