'use client';

import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useId, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

import { morphTransition, ToolbarAnchorContext } from './morph-origin';

export function ActionToolbar({
  className,
  children,
  disabled = false,
  ...props
}: React.ComponentProps<'div'> & { disabled?: boolean }) {
  const layoutId = useId();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const anchor = useMemo(
    () => ({ layoutId, setExpanded, getElement: () => toolbarRef.current }),
    [layoutId],
  );
  return (
    <ToolbarAnchorContext value={anchor}>
      <div
        data-slot="action-toolbar"
        data-expanded={expanded}
        ref={toolbarRef}
        className={cn(
          'relative isolate flex items-center gap-1 rounded-full border border-transparent p-1',
          className,
        )}
        {...props}
      >
        <m.div
          data-slot="toolbar-surface"
          layoutId={layoutId}
          className="glass pointer-events-none absolute inset-0 -z-10"
          style={{ borderRadius: 24 }}
          transition={morphTransition}
        />
        <m.fieldset
          data-slot="toolbar-content"
          disabled={disabled}
          className="bar-controls flex min-w-0 items-center gap-[inherit] disabled:pointer-events-none"
          initial={false}
          animate={{ opacity: expanded ? 0 : 1 }}
          transition={{
            duration: reducedMotion ? 0 : 0.12,
            delay: reducedMotion || expanded ? 0 : 0.08,
          }}
        >
          {children}
        </m.fieldset>
      </div>
    </ToolbarAnchorContext>
  );
}
