import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CardDisclosure } from '@/components/ui/card-disclosure';
import { cn } from '@/lib/utils';

export function OverviewCard({ className, ...props }: ComponentProps<typeof Card>) {
  return (
    <Card
      className={cn('min-w-0 gap-4 rounded-2xl p-5 shadow-none *:px-0', className)}
      {...props}
    />
  );
}

export function ExpandableOverviewCard({
  id,
  icon: Icon,
  title,
  open,
  onToggle,
  summary,
  children,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  open: boolean;
  onToggle: () => void;
  summary: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn(
        'min-w-0 scroll-mt-20 gap-0 overflow-clip rounded-2xl py-0 motion-safe:transition-shadow',
        !open && 'shadow-none',
      )}
    >
      <CardHeader className="relative isolate gap-4 p-5">
        <CardTitle>
          <h3 id={`${id}-title`} className="flex items-center gap-2">
            <Icon aria-hidden className="size-4.5 shrink-0 text-muted-foreground" />
            <button
              type="button"
              aria-expanded={open}
              aria-controls={open ? `${id}-details` : undefined}
              onClick={onToggle}
              className="text-left after:absolute after:inset-0 hover:after:bg-foreground/5 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset active:after:bg-foreground/10 motion-safe:after:transition-colors"
            >
              {title}
            </button>
            <ChevronDown
              aria-hidden
              className={cn(
                'ml-auto size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
                open && 'rotate-180',
              )}
            />
          </h3>
        </CardTitle>
        <div className="pointer-events-none min-w-0">{summary}</div>
      </CardHeader>
      <CardDisclosure id={`${id}-details`} open={open}>
        <CardContent className="flex flex-col gap-4 px-5 pb-5">{children}</CardContent>
      </CardDisclosure>
    </Card>
  );
}
