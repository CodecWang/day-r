import { cn } from '@/lib/utils';

export function Empty({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="empty"
      className={cn(
        'flex min-w-0 flex-1 flex-col items-center justify-center gap-6 p-6 text-center text-balance md:p-12',
        className,
      )}
      {...props}
    />
  );
}

export function EmptyHeader(props: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="empty-header"
      className="flex max-w-sm flex-col items-center gap-2"
      {...props}
    />
  );
}

export function EmptyMedia({
  variant = 'default',
  ...props
}: React.ComponentProps<'div'> & { variant?: 'default' | 'icon' }) {
  return (
    <div
      data-slot="empty-icon"
      data-variant={variant}
      aria-hidden="true"
      className={cn(
        'pointer-events-none mb-2 shrink-0',
        variant === 'icon' && 'text-muted-foreground [&_svg]:size-6',
      )}
      {...props}
    />
  );
}

export function EmptyTitle({
  children,
  className,
  as: Heading = 'h2',
  ...props
}: React.ComponentProps<'h2'> & { as?: 'h1' | 'h2' }) {
  return (
    <Heading
      data-slot="empty-title"
      className={cn('text-lg font-medium tracking-tight', className)}
      {...props}
    >
      {children}
    </Heading>
  );
}

export function EmptyDescription(props: React.ComponentProps<'p'>) {
  return (
    <p data-slot="empty-description" className="text-sm/relaxed text-muted-foreground" {...props} />
  );
}

export function EmptyContent(props: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="empty-content"
      className="flex max-w-full flex-wrap items-center justify-center gap-2"
      {...props}
    />
  );
}
