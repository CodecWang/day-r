'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useId, useState, type ReactNode, type RefObject } from 'react';

import { InlineLoading } from '../loading';
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../ui/combobox';
import { Field, FieldError } from '../ui/field';

type TagSearchItem = {
  id: string;
  name: string;
  busy?: boolean;
  disabled: boolean;
  onSelect: () => void;
};

export function TagSearch({
  inputRef,
  suppressOpenOnFocusRef,
  open,
  onOpenChange,
  value,
  onChange,
  disabled,
  error,
  items,
  children,
  footer,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  suppressOpenOnFocusRef?: RefObject<boolean>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  error?: string;
  items: TagSearchItem[];
  children: ReactNode;
  footer?: ReactNode;
}) {
  const t = useTranslations('photoAttributes');
  const errorId = useId();
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const setInputRef = useCallback(
    (input: HTMLInputElement | null) => {
      inputRef.current = input;
      setContainer(input?.closest<HTMLElement>('[role="dialog"]') ?? null);
    },
    [inputRef],
  );

  return (
    <Field data-invalid={!!error}>
      <Combobox<TagSearchItem>
        items={items}
        filter={null}
        value={null}
        inputValue={value}
        open={open}
        modal={false}
        disabled={disabled}
        itemToStringLabel={(item) => item.name}
        isItemEqualToValue={(item, selected) => item.id === selected.id}
        onValueChange={(item) => item?.onSelect()}
        onInputValueChange={(next, details) => {
          if (details.reason === 'input-change' || details.reason === 'clear-press') {
            onChange(next);
            onOpenChange(true);
          }
        }}
        onOpenChange={(next, details) => {
          if (details.reason === 'item-press') {
            details.cancel();
            return;
          }
          onOpenChange(next);
        }}
      >
        <ComboboxInput
          ref={setInputRef}
          aria-label={t('searchTags')}
          placeholder={t('searchTags')}
          triggerLabel={t('availableTags')}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          maxLength={64}
          disabled={disabled}
          onFocus={() => {
            if (!suppressOpenOnFocusRef?.current) onOpenChange(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && open) event.stopPropagation();
          }}
        />
        <ComboboxContent container={container}>
          <ComboboxList aria-label={t('availableTags')}>
            <div className="flex flex-col gap-3 p-2 empty:hidden">
              {error && <FieldError id={errorId}>{error}</FieldError>}
              {children}
            </div>
            <ComboboxCollection>
              {(item: TagSearchItem) => (
                <ComboboxItem
                  key={item.id}
                  value={item}
                  disabled={item.disabled}
                  aria-busy={item.busy}
                >
                  <span className="min-w-0 wrap-break-word whitespace-normal">{item.name}</span>
                  {item.busy && (
                    <span aria-hidden>
                      <InlineLoading compact />
                    </span>
                  )}
                </ComboboxItem>
              )}
            </ComboboxCollection>
            {footer}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {!open && error && <FieldError id={errorId}>{error}</FieldError>}
    </Field>
  );
}
