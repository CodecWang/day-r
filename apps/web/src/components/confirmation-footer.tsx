import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { ActionButton } from './loading';
import { Button } from './ui/button';
import { DialogClose, DialogFooter } from './ui/dialog';
import { Field, FieldLabel } from './ui/field';
import { Input } from './ui/input';

const keyword = 'DELETE';

export function ConfirmationFooter({
  label,
  busy,
  disabled = false,
  destructive = true,
  requireDelete = false,
  onConfirm,
}: {
  label: string;
  busy: boolean;
  disabled?: boolean;
  destructive?: boolean;
  requireDelete?: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations();
  const id = useId();
  const [value, setValue] = useState('');
  const blocked = busy || disabled || (requireDelete && value !== keyword);
  return (
    <>
      {requireDelete && (
        <Field>
          <FieldLabel htmlFor={id}>{t('typeToConfirm', { keyword })}</FieldLabel>
          <Input
            id={id}
            value={value}
            disabled={busy}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            onChange={(event) => setValue(event.target.value)}
          />
        </Field>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button className="rounded-full" variant="outline" disabled={busy}>
            {t('cancel')}
          </Button>
        </DialogClose>
        <ActionButton
          className="rounded-full"
          variant={destructive ? 'destructive' : 'default'}
          busy={busy}
          disabled={blocked}
          onClick={onConfirm}
        >
          {label}
        </ActionButton>
      </DialogFooter>
    </>
  );
}
