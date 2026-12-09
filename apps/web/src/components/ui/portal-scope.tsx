'use client';

import { createContext, useState, type ComponentPropsWithoutRef } from 'react';

export const PortalContainerContext = createContext<HTMLElement | undefined>(undefined);

export function PortalScope({ children, ...props }: ComponentPropsWithoutRef<'div'>) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  return (
    <div {...props} ref={setContainer}>
      <PortalContainerContext value={container ?? undefined}>
        {container && children}
      </PortalContainerContext>
    </div>
  );
}
