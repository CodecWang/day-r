'use client';

import { X } from 'lucide-react';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';

import { IconButton } from './icon-button';
import { morphTransition } from './ui/morph-origin';
import { Separator } from './ui/separator';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from './ui/sheet';

const desktopQuery = '(min-width: 1024px)';
export const SIDE_PANEL_WIDTH = 320;
const subscribe = (callback: () => void) => {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
};

export function useSidePanelDesktop() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(desktopQuery).matches,
    () => false,
  );
}

export function ResponsiveSidePanel({
  open,
  desktop,
  onClose,
  trigger,
  id,
  title,
  description,
  status,
  footer,
  children,
  inactive = false,
  slot,
}: {
  open: boolean;
  desktop: boolean;
  onClose: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
  id: string;
  title: string;
  description?: string;
  status?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  inactive?: boolean;
  slot: string;
}) {
  const t = useTranslations();
  const panelRef = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const restoreFocus = useCallback(() => {
    const button = trigger.current;
    const target = button?.getClientRects().length
      ? button
      : Array.from(
          button
            ?.closest('[data-slot="action-toolbar"]')
            ?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
        ).find((candidate) => candidate.getClientRects().length > 0);
    target?.focus({ preventScroll: true });
  }, [trigger]);
  useEffect(() => {
    if (open && desktop) panelRef.current?.focus({ preventScroll: true });
  }, [open, desktop]);
  useEffect(() => {
    if (!open || !desktop || inactive) return;
    const dismiss = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        event.target instanceof Element &&
        event.target.closest('[aria-haspopup][aria-expanded="true"]')
      ) {
        return;
      }
      // A tooltip may have consumed Escape; close this panel, not its parent viewer.
      if (
        event.key === 'Escape' &&
        event.target instanceof Node &&
        panelRef.current?.contains(event.target)
      ) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        restoreFocus();
      }
    };
    document.addEventListener('keydown', dismiss, true);
    return () => document.removeEventListener('keydown', dismiss, true);
  }, [open, desktop, inactive, onClose, restoreFocus]);
  const close = () => {
    onClose();
    restoreFocus();
  };
  const contents = (
    <>
      <div className="flex shrink-0 flex-col gap-2 p-4">
        <div className="flex items-center justify-between gap-2">
          {desktop ? <h2 className="font-semibold">{title}</h2> : <SheetTitle>{title}</SheetTitle>}
          <IconButton label={t('close')} onClick={close}>
            <X />
          </IconButton>
        </div>
        {description &&
          (desktop ? (
            <p className="text-sm text-muted-foreground">{description}</p>
          ) : (
            <SheetDescription id={`${id}-description`}>{description}</SheetDescription>
          ))}
        {status}
      </div>
      <Separator />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-[max(.75rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
      {footer && (
        <>
          <Separator />
          <div className="shrink-0 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</div>
        </>
      )}
    </>
  );
  if (desktop)
    return (
      <m.div
        className="sticky top-0 h-dvh shrink-0 overflow-hidden has-[[data-slot=photo-filter-panel]]:z-45"
        initial={false}
        animate={{ width: open ? SIDE_PANEL_WIDTH : 0 }}
        transition={reducedMotion ? { duration: 0 } : morphTransition}
        inert={!open || inactive}
        aria-hidden={!open || undefined}
      >
        <AnimatePresence initial={false}>
          {open && (
            <m.aside
              key="panel"
              ref={panelRef}
              id={id}
              data-slot={slot}
              aria-label={title}
              tabIndex={-1}
              className="material-surface flex h-full w-80 flex-col border-l outline-none"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.15 }}
            >
              {contents}
            </m.aside>
          )}
        </AnimatePresence>
      </m.div>
    );
  return (
    <Sheet
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <SheetContent
        id={id}
        side="right"
        showCloseButton={false}
        aria-describedby={description ? `${id}-description` : undefined}
        className="h-dvh w-full gap-0 border-l-0 p-0 sm:w-96 sm:border-l"
        onEscapeKeyDown={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('[role="combobox"][aria-expanded="true"]')
          ) {
            event.preventDefault();
          }
        }}
        onKeyDownCapture={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest('[role="combobox"][aria-expanded="true"]')
          ) {
            return;
          }
          if (
            event.key === 'Escape' &&
            event.target instanceof Node &&
            event.currentTarget.contains(event.target)
          ) {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!inactive) restoreFocus();
        }}
      >
        {contents}
      </SheetContent>
    </Sheet>
  );
}
