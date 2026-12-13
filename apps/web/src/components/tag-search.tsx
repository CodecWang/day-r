import { useTranslations } from 'next-intl';
import { useId, useRef, type ReactNode, type RefObject } from 'react';

import { Button } from './ui/button';
import { Field, FieldError } from './ui/field';
import { Input } from './ui/input';
import { Popover, PopoverAnchor, PopoverContent } from './ui/popover';

export function TagSearch({
  inputRef,
  suppressOpenOnFocusRef,
  open,
  onOpenChange,
  value,
  onChange,
  disabled,
  error,
  children,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  suppressOpenOnFocusRef?: RefObject<boolean>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  error?: string;
  children: ReactNode;
}) {
  const t = useTranslations('photoAttributes');
  const optionsId = useId();
  const errorId = useId();
  const dropdownRef = useRef<HTMLDivElement>(null);

  return (
    <Field data-invalid={!!error}>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverAnchor asChild>
          <Input
            ref={inputRef}
            aria-label={t('searchTags')}
            placeholder={t('searchTags')}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? optionsId : undefined}
            aria-invalid={!!error}
            aria-describedby={error ? errorId : undefined}
            value={value}
            maxLength={64}
            disabled={disabled}
            onFocus={() => {
              if (!suppressOpenOnFocusRef?.current) onOpenChange(true);
            }}
            onClick={() => onOpenChange(true)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown') return;
              event.preventDefault();
              if (open) {
                dropdownRef.current
                  ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
                  ?.focus();
              } else {
                onOpenChange(true);
              }
            }}
            onChange={(event) => {
              onChange(event.target.value);
              onOpenChange(true);
            }}
          />
        </PopoverAnchor>
        <PopoverContent
          ref={dropdownRef}
          className="flex flex-col items-start gap-3"
          id={optionsId}
          aria-label={t('availableTags')}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            event.stopPropagation();
            inputRef.current?.focus();
          }}
          onInteractOutside={(event) => {
            if (event.target === inputRef.current) event.preventDefault();
          }}
        >
          {error && <FieldError id={errorId}>{error}</FieldError>}
          {children}
        </PopoverContent>
      </Popover>
      {!open && error && <FieldError id={errorId}>{error}</FieldError>}
    </Field>
  );
}

export function TagSearchOption({
  name,
  onSelect,
  disabled,
}: {
  name: string;
  onSelect: () => void;
  disabled: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="h-auto min-h-9 w-full justify-start rounded-full whitespace-normal wrap-break-word"
      disabled={disabled}
      onClick={onSelect}
    >
      {name}
    </Button>
  );
}
