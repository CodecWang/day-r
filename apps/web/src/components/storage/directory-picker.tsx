import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUp, ChevronRight, Ellipsis, Folder, FolderPlus, HardDrive } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';

import { ApiError } from '@/lib/api/client';
import { createDirectory, getStorageRoots, listStorageDirectories } from '@/lib/api/storage';
import { canIgnoreDirectory, displayPath, relativeDirectory } from '@/lib/content-sources';
import {
  directoryNameSchema,
  storageLabels,
  storagePathContains,
  type ContentSourceDto,
} from '@day-r/dto';

import { EmptyState, EmptyText, ErrorNotice } from '../feedback';
import { IconButton } from '../icon-button';
import { ActionButton, SectionSkeleton } from '../loading';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Field, FieldError, FieldGroup, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';

interface SourceSelection {
  path: string;
  replacePaths: string[];
}

export function DirectoryPicker({
  newLibraryStepRef,
  selectedSources = [],
  source,
  onClose,
  onSelect,
}: {
  newLibraryStepRef?: Ref<() => void>;
  selectedSources?: Pick<ContentSourceDto, 'path' | 'displayPath' | 'managed'>[];
  source?: { path: string; label: string; exclusions: string[] };
  onClose: () => void;
  onSelect: (path: string, replacePaths: string[]) => Promise<unknown>;
}) {
  const t = useTranslations();
  const newLibrary = !!newLibraryStepRef;
  const title = t(source ? 'ignoreDirectory' : 'addSource');
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(true);
  const home = source ? [{ path: source.path, name: source.label }] : [];
  const [trail, setTrail] = useState(home);
  const current = trail.at(-1);
  const path = current?.path ?? null;
  const parent = trail.at(-2);
  const ancestors = trail.slice(0, -2);
  const [replacement, setReplacement] = useState<SourceSelection | null>(null);
  const [creating, setCreating] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const newFolderRef = useRef<HTMLButtonElement>(null);
  const pathRef = useRef<HTMLSpanElement>(null);
  const wasCreatingRef = useRef(false);
  const selectButtonRef = useRef<HTMLButtonElement>(null);
  const confirmationTitleRef = useRef<HTMLHeadingElement>(null);
  const wasConfirmingRef = useRef(false);

  useLayoutEffect(() => {
    if (newLibrary) titleRef.current?.focus();
  }, [newLibrary]);

  useLayoutEffect(() => {
    if (open) {
      if (creating) nameRef.current?.focus();
      else if (replacement !== null) confirmationTitleRef.current?.focus();
      else if (wasConfirmingRef.current) selectButtonRef.current?.focus();
      else if (wasCreatingRef.current) {
        if (newFolderRef.current?.disabled) pathRef.current?.focus();
        else newFolderRef.current?.focus();
      }
    }
    wasConfirmingRef.current = open && replacement !== null;
    wasCreatingRef.current = open && creating;
  }, [open, replacement, creating]);

  const add = useMutation({
    mutationFn: (selection: SourceSelection) => onSelect(selection.path, selection.replacePaths),
    onSuccess: closePicker,
  });

  const create = useMutation({
    mutationFn: ({ parent, name }: { parent: string; name: string }) =>
      createDirectory(parent, name),
    onSuccess: ({ path }, { name }) => {
      navigate([...trail, { path, name }]);
      setCreating(false);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setNameError(t('folderExists'));
        nameRef.current?.focus();
      }
    },
  });

  function cancelCreation() {
    setCreating(false);
    setNameError(null);
    create.reset();
  }

  const roots = useQuery({
    queryKey: ['storage', 'roots'],
    queryFn: ({ signal }) => getStorageRoots(signal),
    enabled: open && path === null,
  });

  const directory = useQuery({
    queryKey: ['storage', 'directories', path, newLibrary],
    staleTime: 0,
    queryFn:
      path === null ? skipToken : ({ signal }) => listStorageDirectories(path, signal, newLibrary),
    enabled: open && path !== null,
  });

  const query = path === null ? roots : directory;
  const locations = roots.data?.roots ?? [];
  const locationLabels = storageLabels(locations.map(displayPath));
  const sourceLabels = storageLabels(selectedSources.map(displayPath));
  const sources = selectedSources.map((source, index) => ({
    ...source,
    label: sourceLabels[index],
  }));
  const entries =
    path === null
      ? locations.map(({ path }, index) => ({ path, name: locationLabels[index] }))
      : directory.data?.directories;
  const coveringSource =
    path === null ? undefined : sources.find((source) => storagePathContains(source.path, path));
  const alreadyAdded =
    path !== null && coveringSource !== undefined && storagePathContains(path, coveringSource.path);
  const coveredSources =
    path === null ? [] : sources.filter((source) => storagePathContains(path, source.path));
  const exceedsLimit = sources.length - coveredSources.length + 1 > 100;
  const replacesManaged = !alreadyAdded && coveredSources.some(({ managed }) => managed);
  const inUse = !source && directory.data?.sourceInUse;
  const canGoUp = trail.length > home.length;
  const canIgnore = source && path && canIgnoreDirectory(source.path, path, source.exclusions);
  function navigate(next: typeof trail) {
    setTrail(next);
    setReplacement(null);
    add.reset();
  }

  function cancelReplacement() {
    setReplacement(null);
    add.reset();
  }

  function closePicker() {
    if (newLibrary) onClose();
    else setOpen(false);
  }

  function back() {
    if (add.isPending || create.isPending) return;
    if (creating) cancelCreation();
    else if (replacement) cancelReplacement();
    else closePicker();
  }

  useImperativeHandle(newLibraryStepRef, () => back);

  const content = (
    <>
      {creating && current ? (
        <>
          <DialogHeader>
            <DialogTitle>{t('newFolder')}</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {t('createFolderHint', { path: current.name })}
            </DialogDescription>
          </DialogHeader>
          <form
            noValidate
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (create.isPending) return;
              const result = directoryNameSchema.safeParse(nameRef.current?.value);
              if (!result.success) {
                setNameError(
                  t(nameRef.current?.value.trim() ? 'invalidFolderName' : 'folderNameRequired'),
                );
                nameRef.current?.focus();
                return;
              }
              create.mutate({ parent: current.path, name: result.data });
            }}
          >
            <FieldGroup>
              <Field data-invalid={!!nameError}>
                <FieldLabel htmlFor="folder-name">{t('folderName')}</FieldLabel>
                <Input
                  ref={nameRef}
                  id="folder-name"
                  autoComplete="off"
                  required
                  readOnly={create.isPending}
                  aria-invalid={!!nameError}
                  aria-describedby={nameError ? 'folder-error' : undefined}
                  onChange={() => {
                    setNameError(null);
                    if (create.isError) create.reset();
                  }}
                />
                {nameError && <FieldError id="folder-error">{nameError}</FieldError>}
              </Field>
            </FieldGroup>
            {!nameError && <ErrorNotice error={create.error} />}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="rounded-full"
                disabled={create.isPending}
                onClick={cancelCreation}
              >
                {t('cancel')}
              </Button>
              <ActionButton type="submit" className="rounded-full" busy={create.isPending}>
                {t('createFolder')}
              </ActionButton>
            </DialogFooter>
          </form>
        </>
      ) : replacement === null ? (
        <>
          <DialogHeader>
            <DialogTitle ref={titleRef} tabIndex={-1}>
              {title}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {source ? t('ignoreDirectoryHint', { path: source.label }) : t('chooseSourceHint')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-w-0 grid-cols-[auto_1fr_auto_auto] items-center gap-1 sm:flex">
            <nav
              aria-label={t('folderTrail')}
              className="contents text-sm sm:flex sm:min-w-0 sm:flex-1 sm:items-center sm:gap-1"
            >
              {current ? (
                <IconButton
                  className="size-10"
                  label={t(source ? 'sourceRoot' : 'storageRoots')}
                  onClick={() => navigate(home)}
                  disabled={add.isPending}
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
                    <IconButton label={t('moreFolders')} size="icon-sm" disabled={add.isPending}>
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
                      disabled={add.isPending}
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
            {!source && path !== null && (
              <IconButton
                className="col-start-3 row-start-1"
                ref={newFolderRef}
                label={t('newFolder')}
                disabled={add.isPending || !directory.isSuccess || !directory.data.writable}
                onClick={() => setCreating(true)}
              >
                <FolderPlus />
              </IconButton>
            )}
            <IconButton
              className="col-start-4 row-start-1"
              label={t('parentDirectory')}
              disabled={!canGoUp || add.isPending}
              onClick={() => navigate(trail.slice(0, -1))}
            >
              <ArrowUp />
            </IconButton>
          </div>
          {!source && directory.data?.writable === false && (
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
                        add.isPending || (!!source && !relativeDirectory(source.path, entry.path))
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
          {inUse && (
            <output className="px-3 text-sm text-muted-foreground">
              {directory.data?.sourceConflict
                ? t(`storageSettings.conflict.${directory.data.sourceConflict}`)
                : t('errors.sourceInUse')}
            </output>
          )}
          {coveringSource !== undefined && !alreadyAdded && (
            <output className="px-3 text-sm wrap-anywhere text-muted-foreground">
              {t('sourceCoveredBy', {
                path: coveringSource.label,
              })}
            </output>
          )}
          {path !== null && exceedsLimit && (
            <output className="text-sm text-muted-foreground">{t('sourceLimit')}</output>
          )}
          {replacesManaged && (
            <output className="text-sm text-muted-foreground">
              {t('storageSettings.protected')}
            </output>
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
              onClick={closePicker}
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
                inUse ||
                (!!source && !canIgnore) ||
                coveringSource !== undefined ||
                replacesManaged ||
                exceedsLimit
              }
              onClick={() => {
                if (path !== null) {
                  if (source) {
                    const relative = relativeDirectory(source.path, path);
                    if (relative && canIgnore) add.mutate({ path: relative, replacePaths: [] });
                    return;
                  }
                  const selection = {
                    path,
                    replacePaths: coveredSources.map((source) => source.path),
                  };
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
              {t('replaceCoveredSourcesHint', { path: current?.name ?? replacement.path })}
              <code className="mt-2 block select-text">
                {directory.data?.displayPath ?? replacement.path}
              </code>
            </DialogDescription>
          </DialogHeader>
          <ul
            aria-label={t('coveredSources')}
            className="flex max-h-48 flex-col gap-2 overflow-y-auto"
          >
            {coveredSources.map((source) => (
              <li key={source.path} className="text-sm wrap-anywhere">
                {source.label}
                <code className="block text-muted-foreground select-text">
                  {displayPath(source)}
                </code>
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
              variant="destructive"
              busy={add.isPending}
              onClick={() => add.mutate(replacement)}
            >
              {t('replaceCoveredSources')}
            </ActionButton>
          </DialogFooter>
        </>
      )}
    </>
  );
  if (newLibrary) return content;
  return (
    <Dialog
      open={open}
      dismissDisabled={add.isPending || create.isPending}
      onOpenChange={(value) => {
        if (!value) back();
      }}
    >
      <DialogContent
        className="grid-cols-1 **:data-[slot=toolbar-panel-body]:grid-cols-1"
        morphFrom="shell"
        morphResize
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClose();
        }}
        onMorphExitComplete={() => setReplacement(null)}
      >
        {content}
      </DialogContent>
    </Dialog>
  );
}
