'use client';

import { createContext, useId, useMemo, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { cn } from '@/lib/utils';

export const toolbarTransition = {
  type: 'spring',
  stiffness: 420,
  damping: 38,
  mass: 0.8,
} as const;

export const ToolbarAnchorContext = createContext<{
  layoutId: string;
  setExpanded: (expanded: boolean) => void;
} | null>(null);

export function ActionToolbar({
  className,
  children,
  ...props
}: React.ComponentProps<'div'>) {
  const layoutId = useId();
  const reducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const anchor = useMemo(() => ({ layoutId, setExpanded }), [layoutId]);
  return (
    <ToolbarAnchorContext value={anchor}>
      <div
        data-slot="action-toolbar"
        data-expanded={expanded}
        className={cn(
          'relative isolate flex items-center rounded-full border border-transparent p-1',
          className,
        )}
        {...props}
      >
        <m.div
          data-slot="toolbar-surface"
          layoutId={layoutId}
          className="glass pointer-events-none absolute inset-0 -z-10"
          style={{ borderRadius: 24 }}
          transition={toolbarTransition}
        />
        <m.div
          data-slot="toolbar-content"
          className="flex items-center gap-[inherit]"
          initial={false}
          animate={{ opacity: expanded ? 0 : 1 }}
          transition={{
            duration: reducedMotion ? 0 : 0.12,
            delay: reducedMotion || expanded ? 0 : 0.08,
          }}
        >
          {children}
        </m.div>
      </div>
    </ToolbarAnchorContext>
  );
}
