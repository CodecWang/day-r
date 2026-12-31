import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

import { IconButton } from './icon-button';

export function CardToggle({
  variant,
  icon: Icon,
  active,
  label,
  status,
  className,
  style,
  disabled,
  onClick,
}: {
  variant: 'album' | 'photo';
  icon: LucideIcon;
  active: boolean;
  label: string;
  status: string;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const album = variant === 'album';
  if (album && !active) return null;
  const position = cn(
    'absolute max-h-1/2 max-w-1/2',
    album ? 'glass size-6.5 p-1.5' : 'size-8 text-white',
    className,
  );
  const iconClass = album ? 'size-3' : 'size-4 drop-shadow-md';
  return (
    <>
      {active && (
        <span
          style={style}
          className={cn(
            position,
            'pointer-events-none flex items-center justify-center',
            onClick && 'fine-hover:hidden',
          )}
        >
          <Icon aria-label={status} fill="currentColor" className={iconClass} />
        </span>
      )}
      {onClick && (
        <IconButton
          size="icon-sm"
          style={style}
          label={label}
          aria-pressed={album ? undefined : active}
          aria-disabled={disabled}
          className={cn(
            position,
            'pointer-events-auto hidden motion-reduce:transition-none fine-hover:inline-flex',
            album
              ? 'after:absolute after:size-8'
              : 'hover:bg-black/45 hover:text-white focus-visible:bg-black/45',
            active && 'aria-disabled:opacity-50',
            !active &&
              'opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100 focus-visible:opacity-100',
          )}
          onClick={disabled ? undefined : onClick}
        >
          <Icon fill={active ? 'currentColor' : 'none'} className={iconClass} />
        </IconButton>
      )}
    </>
  );
}
