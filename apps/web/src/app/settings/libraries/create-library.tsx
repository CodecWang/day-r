import { useMutation } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionButton } from '@/components/loading';
import { useSession } from '@/components/session';
import { DirectoryPicker } from '@/components/storage/directory-picker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { changeLibrary } from '@/lib/api/libraries';
import { storageLabels } from '@day-r/dto';

import { ChoiceGroup } from '../choice-group';

function FolderSelection({
  paths,
  onChange,
  disabled,
  triggerRef,
  onPick,
}: {
  paths: string[];
  onChange: (paths: string[]) => void;
  disabled: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onPick: () => void;
}) {
  const t = useTranslations();
  const labels = storageLabels(paths);
  return (
    <Field>
      {paths.map((path, index) => (
        <div key={path} className="flex items-center justify-between gap-2">
          <span className="wrap-anywhere">{labels[index]}</span>
          <IconButton
            type="button"
            disabled={disabled}
            label={t('storageSettings.removeFolder', { path: labels[index] })}
            onClick={() => onChange(paths.filter((item) => item !== path))}
          >
            <X />
          </IconButton>
        </div>
      ))}
      <Button
        type="button"
        ref={triggerRef}
        className="self-start rounded-full"
        variant="outline"
        disabled={disabled}
        onClick={onPick}
      >
        <Plus data-icon="inline-start" />
        {t('addSource')}
      </Button>
    </Field>
  );
}

export function CreateLibrary({ disabled }: { disabled: boolean }) {
  const t = useTranslations('libraries');
  const { libraryChanged } = useSession();
  const [open, setOpen] = useState(false);
  const pickerBackRef = useRef<(() => void) | null>(null);
  const create = useMutation({ mutationFn: changeLibrary, onSuccess: () => libraryChanged() });
  return (
    <Dialog
      open={open}
      dismissDisabled={create.isPending}
      onOpenChange={(value) => {
        if (!value && pickerBackRef.current) return pickerBackRef.current();
        if (value) create.reset();
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button className="rounded-full" disabled={disabled}>
          <Plus data-icon="inline-start" />
          {t('new')}
        </Button>
      </DialogTrigger>
      <DialogContent morphFrom="shell" morphResize>
        <LibraryForm
          disabled={create.isPending}
          onCreate={create.mutate}
          error={create.error}
          pickerBackRef={pickerBackRef}
        />
      </DialogContent>
    </Dialog>
  );
}

function LibraryForm({
  disabled,
  onCreate,
  error,
  pickerBackRef,
}: {
  disabled: boolean;
  onCreate: (input: { name: string; paths?: string[] }) => void;
  error: Error | null;
  pickerBackRef: RefObject<(() => void) | null>;
}) {
  const t = useTranslations();
  const storage = useTranslations('storageSettings');
  const { user } = useSession();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'managed' | 'existing'>('managed');
  const [paths, setPaths] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!picking) triggerRef.current?.focus();
  }, [picking]);
  const existing = user.systemAdmin && mode === 'existing';
  const invalid = !!name && !name.trim();
  const ready = !disabled && !!name.trim() && (!existing || paths.length > 0);

  if (picking)
    return (
      <DirectoryPicker
        newLibraryStepRef={pickerBackRef}
        selectedSources={paths.map((path) => ({ path }))}
        onClose={() => setPicking(false)}
        onSelect={async (path, replaced) => {
          setPaths([...paths.filter((item) => !replaced.includes(item)), path]);
        }}
      />
    );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('libraries.new')}</DialogTitle>
        <DialogDescription>{t('libraries.createHint')}</DialogDescription>
      </DialogHeader>
      <form
        className="flex min-w-0 flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          onCreate({ name: name.trim(), ...(existing && { paths }) });
        }}
      >
        <FieldGroup>
          <Field data-invalid={invalid}>
            <FieldLabel htmlFor="library-name">{t('libraries.name')}</FieldLabel>
            <Input
              id="library-name"
              maxLength={64}
              required
              readOnly={disabled}
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={invalid}
              aria-describedby={invalid ? 'library-name-error' : undefined}
            />
            {invalid && (
              <FieldError id="library-name-error">
                {t('auth.required', { field: t('libraries.name') })}
              </FieldError>
            )}
          </Field>
          {user.systemAdmin && (
            <>
              <ChoiceGroup
                label={storage('mode')}
                disabled={disabled}
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'managed', label: storage('managed') },
                  { value: 'existing', label: storage('existing') },
                ]}
              />
              {existing && (
                <FolderSelection
                  paths={paths}
                  onChange={setPaths}
                  disabled={disabled}
                  triggerRef={triggerRef}
                  onPick={() => setPicking(true)}
                />
              )}
            </>
          )}
          <ErrorNotice error={error} />
        </FieldGroup>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" className="rounded-full" disabled={disabled}>
              {t('cancel')}
            </Button>
          </DialogClose>
          <ActionButton type="submit" className="rounded-full" disabled={!ready} busy={disabled}>
            {t('libraries.create')}
          </ActionButton>
        </DialogFooter>
      </form>
    </>
  );
}
