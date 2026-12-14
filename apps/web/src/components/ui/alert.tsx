import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';

import { cn } from '@/lib/utils';

const tones = {
  error: [CircleAlert, 'text-destructive'],
  warning: [TriangleAlert, 'text-warning'],
  success: [CircleCheck, 'text-success'],
  info: [Info, 'text-muted-foreground'],
} as const;

export function Alert({
  variant = 'error',
  children,
  action,
  className,
}: {
  variant?: keyof typeof tones;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const [Icon, color] = tones[variant];
  return (
    <div
      data-slot="alert"
      data-variant={variant}
      role={variant === 'error' || variant === 'warning' ? 'alert' : 'status'}
      className={cn(
        'flex w-full min-w-0 items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm text-card-foreground',
        className,
      )}
    >
      <Icon aria-hidden className={cn('size-4 shrink-0', color)} />
      <div data-slot="alert-description" className="min-w-0 flex-1 wrap-anywhere">
        {children}
      </div>
      {action}
    </div>
  );
}
