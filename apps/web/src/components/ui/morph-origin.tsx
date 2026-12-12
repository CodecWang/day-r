'use client';

import { createContext } from 'react';

export type MorphOrigin = 'toolbar' | 'shell' | 'tasks';

interface MorphAnchor {
  layoutId: string;
  setExpanded: (expanded: boolean) => void;
  getElement?: () => HTMLElement | null;
}

export const ToolbarAnchorContext = createContext<MorphAnchor | null>(null);
export const ShellAnchorContext = createContext<MorphAnchor | null>(null);
export const TaskAnchorContext = createContext<MorphAnchor | null>(null);

export const morphTransition = {
  type: 'spring',
  stiffness: 420,
  damping: 38,
  mass: 0.8,
} as const;
