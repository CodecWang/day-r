import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import type { ReactNode } from 'react';

import { morphTransition } from './morph-origin';

export function CardDisclosure({
  id,
  open,
  children,
}: {
  id: string;
  open: boolean;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <m.div
          id={id}
          className="overflow-clip"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={
            reduced ? { duration: 0 } : { height: morphTransition, opacity: { duration: 0.18 } }
          }
        >
          <div className="border-t pt-4">{children}</div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
