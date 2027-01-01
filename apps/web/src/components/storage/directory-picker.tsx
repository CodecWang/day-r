import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';

import { canIgnoreDirectory, relativeDirectory } from '@/lib/content-sources';

import { ErrorNotice } from '../feedback';
import { ActionButton } from '../loading';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { DirectoryBrowser } from './directory-browser';
import { useFolderCreation, NewFolderForm } from './new-folder-form';
import { ReplaceSources } from './replace-sources';
import { useDirectoryListing, type SelectedSource } from './use-directory-listing';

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
  selectedSources?: SelectedSource[];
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
  const [replacement, setReplacement] = useState<SourceSelection | null>(null);
  const creation = useFolderCreation((entry) => navigate([...trail, entry]));
  const { creating, create, nameRef, cancelCreation } = creation;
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
  }, [open, replacement, creating, nameRef]);

  const add = useMutation({
    mutationFn: (selection: SourceSelection) => onSelect(selection.path, selection.replacePaths),
    onSuccess: closePicker,
  });

  const listing = useDirectoryListing(path, selectedSources, open, newLibrary);
  const { directory, coveringSource, alreadyAdded, coveredSources, exceedsLimit, replacesManaged } =
    listing;
  const inUse = !source && directory.data?.sourceInUse;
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
        <NewFolderForm current={current} creation={creation} />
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
          <DirectoryBrowser
            home={home}
            trail={trail}
            listing={listing}
            sourcePath={source?.path}
            busy={add.isPending}
            navigate={navigate}
            pathRef={pathRef}
            newFolderRef={newFolderRef}
            onCreate={creation.startCreation}
          />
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
        <ReplaceSources
          name={current?.name ?? replacement.path}
          path={directory.data?.displayPath ?? replacement.path}
          coveredSources={coveredSources}
          busy={add.isPending}
          error={add.error}
          titleRef={confirmationTitleRef}
          onCancel={cancelReplacement}
          onConfirm={() => add.mutate(replacement)}
        />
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
