import { CheckCircle2 } from 'lucide-react';

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

export function ChoiceGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  centered,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  centered?: boolean;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      spacing={2}
      className={cn('max-w-full flex-wrap', centered && 'justify-center self-center')}
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const choice = options.find((item) => item.value === next);
        if (choice) onChange(choice.value);
      }}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="group h-auto min-h-11 max-w-full gap-0 rounded-full px-4 whitespace-normal"
        >
          <span
            aria-hidden
            className="flex w-0 shrink-0 overflow-hidden text-success opacity-0 group-data-[state=on]:w-6 group-data-[state=on]:opacity-100 motion-safe:transition-[width,opacity] motion-safe:duration-200 motion-safe:ease-out"
          >
            <CheckCircle2 />
          </span>
          <span>{option.label}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
