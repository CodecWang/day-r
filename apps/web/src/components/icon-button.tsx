'use client';

import { isValidElement } from 'react';

import { shortcutLabel } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';

import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

export function IconButton({
  label,
  className,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  const shortcut =
    props['aria-keyshortcuts'] ??
    (props.asChild && isValidElement<React.AriaAttributes>(props.children)
      ? props.children.props['aria-keyshortcuts']
      : undefined);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          className={cn('shrink-0 rounded-full', className)}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent sideOffset={6}>
        {label}
        {shortcut && (
          <kbd aria-hidden="true" className="ms-2 text-muted-foreground">
            {shortcutLabel(shortcut)}
          </kbd>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
