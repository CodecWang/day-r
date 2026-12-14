'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';

import { cn } from '@/lib/utils';

import { Badge } from './ui/badge';

import styles from './tag-chip.module.css';

export function TagChip({
  children,
  href,
  reloadDocument = false,
  labelRef,
  labelClassName,
  actions,
  actionCount,
  paddedActions = false,
}: {
  children: ReactNode;
  href?: string;
  reloadDocument?: boolean;
  labelRef?: Ref<HTMLAnchorElement>;
  labelClassName?: string;
  actions: ReactNode;
  actionCount: number;
  paddedActions?: boolean;
}) {
  const [hovering, setHovering] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const chipRef = useRef<HTMLSpanElement>(null);
  const hoverOriginRef = useRef<DOMRect | null>(null);
  const actionStyle = {
    '--tag-action-count': actionCount,
    '--tag-action-padding': paddedActions ? 'calc(var(--spacing) * 2)' : '0px',
  } as CSSProperties;

  useEffect(() => {
    if (!hovering || dismissed) return;
    const trackPointer = (event: PointerEvent) => {
      const origin = hoverOriginRef.current;
      const current = chipRef.current?.getBoundingClientRect();
      if (!origin || !current || event.pointerType === 'touch') return;
      if (
        event.clientX < Math.min(origin.left, current.left) ||
        event.clientX > Math.max(origin.right, current.right) ||
        event.clientY < Math.min(origin.top, current.top) ||
        event.clientY > Math.max(origin.bottom, current.bottom)
      ) {
        setHovering(false);
      }
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setDismissed(true);
    };
    document.addEventListener('pointermove', trackPointer);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointermove', trackPointer);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [hovering, dismissed]);

  const labelClass = cn(
    'flex min-h-(--tag-action-size) min-w-0 items-center self-stretch rounded-full px-3 py-1 whitespace-normal wrap-break-word',
    labelClassName,
  );
  const labelContent = href ? (
    reloadDocument ? (
      <a
        ref={labelRef}
        href={href}
        data-tag-label
        className={cn(labelClass, 'hover:underline focus-visible:underline')}
      >
        {children}
      </a>
    ) : (
      <Link ref={labelRef} href={href} data-tag-label className={cn(labelClass, 'hover:underline')}>
        {children}
      </Link>
    )
  ) : (
    <span data-tag-label className={labelClass} tabIndex={-1} onFocus={() => setDismissed(false)}>
      {children}
    </span>
  );

  return (
    <Badge
      ref={chipRef}
      variant="secondary"
      className={cn(
        styles.chip,
        'relative isolate min-h-9 max-w-full gap-0 overflow-visible p-0 text-xs whitespace-normal',
      )}
      style={actionStyle}
      data-actions-dismissed={dismissed ? '' : undefined}
      data-hovering={hovering ? '' : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return;
        if (!hovering) hoverOriginRef.current = event.currentTarget.getBoundingClientRect();
        setHovering(true);
        setDismissed(false);
      }}
      onFocus={() => setDismissed(false)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.querySelector<HTMLElement>('[data-tag-label]')?.focus();
        setDismissed(true);
      }}
    >
      {labelContent}
      <span
        className={styles.actions}
        data-tag-actions
        data-padded={paddedActions ? '' : undefined}
      >
        <span className={styles.actionContent}>{actions}</span>
      </span>
    </Badge>
  );
}
