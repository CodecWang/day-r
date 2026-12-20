import { useQuery } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';

import { ErrorNotice } from '@/components/feedback';
import { IconButton } from '@/components/icon-button';
import { ActionButton } from '@/components/loading';
import { useSession } from '@/components/session';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { storageLabels } from '@day-r/dto';

import { ChoiceGroup } from '../choice-group';
import { canWrite, locationsQuery } from '../storage/api';

const DirectoryPicker = dynamic(
  () => import('@/components/directory-picker').then((module) => module.DirectoryPicker),
  { ssr: false },
);

function FolderSelection({
  paths,
  onChange,
  disabled,
}: {
  paths: string[];
  onChange: (paths: string[]) => void;
  disabled: boolean;
}) {
  const t = useTranslations();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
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
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <Plus data-icon="inline-start" />
        {t('addSource')}
      </Button>
      {open && (
        <DirectoryPicker
          selectedSources={paths.map((path) => ({ path }))}
          onClose={() => {
            setOpen(false);
            triggerRef.current?.focus();
          }}
          onSelect={async (path, replaced) => {
            onChange([...paths.filter((item) => !replaced.includes(item)), path]);
          }}
        />
      )}
    </Field>
  );
}

export function CreateLibrary({
  disabled,
  creating,
  onCreate,
}: {
  disabled: boolean;
  creating: boolean;
  onCreate: (input: { name: string; paths?: string[]; root?: string }) => void;
}) {
  const t = useTranslations();
  const storage = useTranslations('storageSettings');
  const { user } = useSession();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'managed' | 'existing'>('managed');
  const [root, setRoot] = useState('default');
  const [paths, setPaths] = useState<string[]>([]);
  const existing = user.systemAdmin && mode === 'existing';
  const locations = useQuery({ ...locationsQuery, enabled: user.systemAdmin && !existing });
  const roots = locations.data?.roots.filter(canWrite) ?? [];
  const invalid = !!name && !name.trim();
  const override = user.systemAdmin && !existing && root !== 'default';
  const ready =
    !disabled &&
    !!name.trim() &&
    (!existing || paths.length > 0) &&
    (!override || roots.some(({ path }) => path === root));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        onCreate({ name: name.trim(), ...(existing ? { paths } : override ? { root } : {}) });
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
            {existing ? (
              <FolderSelection paths={paths} onChange={setPaths} disabled={disabled} />
            ) : (
              <Field>
                <FieldLabel htmlFor="library-root">{storage('location')}</FieldLabel>
                <Select
                  value={root}
                  onValueChange={setRoot}
                  disabled={disabled || locations.isPending}
                >
                  <SelectTrigger id="library-root" className="w-full min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-w-(--radix-select-trigger-width)">
                    <SelectGroup>
                      <SelectItem value="default">{storage('automatic')}</SelectItem>
                      {roots.map(({ path, displayPath }) => (
                        <SelectItem key={path} value={path}>
                          <code className="wrap-anywhere">{displayPath}</code>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <ErrorNotice
                  error={locations.error}
                  retry={() => locations.refetch()}
                  busy={locations.isFetching}
                />
              </Field>
            )}
          </>
        )}
        <ActionButton
          type="submit"
          className="self-start rounded-full"
          disabled={!ready}
          busy={creating}
        >
          {t('libraries.create')}
        </ActionButton>
      </FieldGroup>
    </form>
  );
}
