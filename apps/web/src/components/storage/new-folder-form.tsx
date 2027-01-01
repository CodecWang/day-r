import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { ApiError } from '@/lib/api/client';
import { createDirectory } from '@/lib/api/storage';
import { directoryNameSchema } from '@day-r/dto';

import { ErrorNotice } from '../feedback';
import { ActionButton } from '../loading';
import { Button } from '../ui/button';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '../ui/field';
import { Input } from '../ui/input';
import type { DirectoryEntry } from './use-directory-listing';

export function useFolderCreation(onCreated: (entry: DirectoryEntry) => void) {
  const t = useTranslations();
  const [creating, setCreating] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const create = useMutation({
    mutationFn: ({ parent, name }: { parent: string; name: string }) =>
      createDirectory(parent, name),
    onSuccess: ({ path }, { name }) => {
      onCreated({ path, name });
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
  return {
    creating,
    startCreation: () => setCreating(true),
    cancelCreation,
    create,
    nameError,
    setNameError,
    nameRef,
  };
}

export function NewFolderForm({
  current,
  creation,
}: {
  current: DirectoryEntry;
  creation: ReturnType<typeof useFolderCreation>;
}) {
  const t = useTranslations();
  const { nameRef, nameError, setNameError, create, cancelCreation } = creation;
  return (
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
  );
}
