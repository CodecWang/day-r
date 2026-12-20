'use client';

import { useId } from 'react';

import { cn } from '@/lib/utils';

import { FieldLabel } from './ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';

export function SelectField({
  label,
  className,
  options,
  hideLabel = false,
  ...props
}: Pick<React.ComponentProps<typeof Select>, 'value' | 'onValueChange' | 'disabled'> & {
  label: string;
  className?: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  hideLabel?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <FieldLabel htmlFor={id} className={cn('text-muted-foreground', hideLabel && 'sr-only')}>
        {label}
      </FieldLabel>
      <Select {...props}>
        <SelectTrigger
          id={id}
          aria-label={label}
          className={cn('rounded-full shadow-none', className)}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="rounded-xl">
          <SelectGroup>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
