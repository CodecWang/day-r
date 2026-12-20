import { cn } from '@/lib/utils';

export function Progress({ value, className, ...props }: React.ComponentProps<'progress'>) {
  return (
    <progress
      data-slot="progress"
      className={cn(
        'h-1.5 w-full overflow-hidden rounded-full accent-primary',
        value !== undefined &&
          'appearance-none bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary',
        className,
      )}
      value={value}
      {...props}
    />
  );
}
