'use client';

import { XIcon } from 'lucide-react';
import { AnimatePresence, useMotionValue, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import { Dialog as DialogPrimitive } from 'radix-ui';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import {
  morphTransition,
  ShellAnchorContext,
  TaskAnchorContext,
  ToolbarAnchorContext,
  type MorphOrigin,
} from './morph-origin';
import { PortalContainerContext } from './portal-scope';

const DialogOpenContext = React.createContext(false);

const reducedMotionMedia =
  typeof window === 'undefined' ? null : window.matchMedia?.('(prefers-reduced-motion: reduce)');

function subscribeToMotionPreference(onChange: () => void) {
  reducedMotionMedia?.addEventListener('change', onChange);
  return () => reducedMotionMedia?.removeEventListener('change', onChange);
}
const skipSubscription = () => () => {};

function Dialog({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const [internalOpen, setOpen] = React.useState(defaultOpen);
  const open = controlledOpen ?? internalOpen;
  return (
    <DialogOpenContext value={open}>
      <DialogPrimitive.Root
        data-slot="dialog"
        open={open}
        onOpenChange={(value) => {
          if (controlledOpen === undefined) setOpen(value);
          onOpenChange?.(value);
        }}
        {...props}
      />
    </DialogOpenContext>
  );
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  const container = React.useContext(PortalContainerContext);
  return <DialogPrimitive.Portal data-slot="dialog-portal" container={container} {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  animated = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay> & { animated?: boolean }) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        'fixed inset-0 z-50 bg-black/30 backdrop-blur-sm',
        animated &&
          'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none',
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  placement = 'center',
  morphFrom,
  animated = true,
  overlayClassName,
  onMorphExitComplete,
  morphFrameClassName,
  morphResize = false,
  alignToolbar = false,
  onEscapeKeyDown,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  placement?: 'center' | 'bottom' | 'right' | 'fullscreen';
  morphFrom?: MorphOrigin;
  animated?: boolean;
  overlayClassName?: string;
  onMorphExitComplete?: () => void;
  morphFrameClassName?: string;
  morphResize?: boolean;
  alignToolbar?: boolean;
}) {
  const t = useTranslations();
  const handleEscapeKeyDown = (event: KeyboardEvent) => {
    // Radix listens before the Base UI combobox can dismiss its own popup.
    if (
      event.target instanceof Element &&
      event.target.closest('[role="combobox"][aria-expanded="true"]')
    ) {
      event.preventDefault();
      return;
    }
    onEscapeKeyDown?.(event);
  };
  const toolbarAnchor = React.useContext(ToolbarAnchorContext);
  const shellAnchor = React.useContext(ShellAnchorContext);
  const taskAnchor = React.useContext(TaskAnchorContext);
  const anchor =
    morphFrom === 'toolbar'
      ? toolbarAnchor
      : morphFrom === 'shell'
        ? shellAnchor
        : morphFrom === 'tasks'
          ? taskAnchor
          : null;
  const bottomOrigin = morphFrom === 'shell' || morphFrom === 'tasks';
  const open = React.useContext(DialogOpenContext);
  const reducedMotion = React.useSyncExternalStore(
    open ? subscribeToMotionPreference : skipSubscription,
    () => reducedMotionMedia?.matches ?? false,
    () => true,
  );
  const anchorPosition = useMotionValue('');
  const frameMaxWidth = useMotionValue('');
  const [positioned, setPositioned] = React.useState(false);
  const followsShell = morphFrom === 'shell' && !!anchor?.getElement;
  const followsToolbar = alignToolbar && morphFrom === 'toolbar' && !!anchor?.getElement;
  const followsAnchor = followsShell || followsToolbar;
  if (!open && positioned) setPositioned(false);
  const showPanel = open && (!followsAnchor || positioned);
  const isMorphPanel = !!anchor;
  const MorphRoot = morphResize ? ResizingMorphRoot : React.Fragment;
  React.useLayoutEffect(() => {
    if (!anchor || !showPanel) return;
    anchor.setExpanded(true);
    return () => anchor.setExpanded(false);
  }, [anchor, showPanel]);
  React.useLayoutEffect(() => {
    const getElement = anchor?.getElement;
    if (!followsAnchor || !open || !getElement) return;
    let frame = 0;
    let measured = false;
    const update = () => {
      const bounds = getElement()?.getBoundingClientRect();
      if (bounds) {
        if (followsShell) {
          // Keep the frame responsive even between anchor measurements during a resize.
          const offset = bounds.left + bounds.width / 2 - window.innerWidth / 2;
          anchorPosition.set(`calc(50% + ${offset}px)`);
          frameMaxWidth.set(`calc(100% - ${2 * Math.abs(offset)}px - 2rem)`);
        } else {
          const right = Math.max(8, window.innerWidth - bounds.right);
          anchorPosition.set(`${right}px`);
          frameMaxWidth.set(`calc(100% - ${right}px - 0.75rem)`);
        }
        if (!measured) {
          measured = true;
          // Mount only after positioning so Motion's first layout measurement is correct.
          setPositioned(true);
        }
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [followsAnchor, followsShell, anchor, open, anchorPosition, frameMaxWidth]);
  const closeButton = showCloseButton && (
    <DialogPrimitive.Close
      data-slot="dialog-close"
      className={cn(
        'rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
        !isMorphPanel && 'absolute top-4 right-4',
      )}
    >
      <XIcon />
      <span className="sr-only">{t('close')}</span>
    </DialogPrimitive.Close>
  );
  const morphCloseButton = closeButton && (
    <m.div
      layout={bottomOrigin ? 'position' : undefined}
      className="absolute top-4 right-4 flex"
      initial="closed"
      animate="open"
      exit="closed"
      variants={{
        open: {
          opacity: 1,
          transition: {
            duration: reducedMotion ? 0 : 0.16,
            delay: reducedMotion ? 0 : 0.1,
          },
        },
        closed: {
          opacity: 0,
          transition: { duration: reducedMotion ? 0 : 0.1 },
        },
      }}
    >
      {closeButton}
    </m.div>
  );
  const content = (
    <ToolbarAnchorContext value={null}>
      <ShellAnchorContext value={null}>
        <TaskAnchorContext value={null}>
          {children}
          {closeButton}
        </TaskAnchorContext>
      </ShellAnchorContext>
    </ToolbarAnchorContext>
  );
  if (anchor) {
    return (
      <AnimatePresence onExitComplete={onMorphExitComplete}>
        {showPanel && (
          <DialogPortal forceMount>
            <DialogPrimitive.Overlay forceMount asChild>
              <m.div
                data-slot="dialog-overlay"
                className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reducedMotion ? 0 : 0.2 }}
              />
            </DialogPrimitive.Overlay>
            <MorphRoot>
              <DialogPrimitive.Content
                forceMount
                asChild
                {...props}
                onEscapeKeyDown={handleEscapeKeyDown}
              >
                <m.div
                  data-slot="dialog-content"
                  data-morph-origin={morphFrom}
                  layout
                  layoutRoot={!morphResize}
                  layoutScroll={followsShell}
                  transition={morphResize ? morphTransition : undefined}
                  className={cn(
                    'fixed z-50 outline-none',
                    morphResize && 'pointer-events-auto',
                    bottomOrigin
                      ? 'bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 w-lg max-w-[calc(100%-2rem)] -translate-x-1/2'
                      : cn(
                          'top-2 w-80 max-w-[calc(100%-1.5rem)]',
                          !alignToolbar && 'right-3 sm:right-4',
                        ),
                    morphFrameClassName,
                  )}
                  style={
                    followsShell
                      ? { left: anchorPosition, maxWidth: frameMaxWidth }
                      : followsToolbar
                        ? { right: anchorPosition, maxWidth: frameMaxWidth }
                        : undefined
                  }
                >
                  <m.div
                    data-toolbar-panel={morphFrom === 'toolbar' ? '' : undefined}
                    data-shell-panel={morphFrom === 'shell' ? '' : undefined}
                    data-task-panel={morphFrom === 'tasks' ? '' : undefined}
                    layoutId={anchor.layoutId}
                    className={cn(
                      'material-surface relative isolate grid grid-rows-[minmax(0,1fr)] gap-4 overflow-hidden border p-6 shadow-sm ring-1 ring-(--material-border)',
                      bottomOrigin ? 'max-h-[calc(100dvh-2rem)]' : 'max-h-[calc(100dvh-1rem)]',
                      className,
                    )}
                    style={{ borderRadius: 32 }}
                    transition={morphTransition}
                    initial="closed"
                    animate="open"
                    exit="closed"
                  >
                    <ToolbarAnchorContext value={null}>
                      <ShellAnchorContext value={null}>
                        <TaskAnchorContext value={null}>
                          <MorphPanelBody toolbarPanel={morphFrom === 'toolbar'}>
                            {children}
                          </MorphPanelBody>
                        </TaskAnchorContext>
                      </ShellAnchorContext>
                    </ToolbarAnchorContext>
                    {bottomOrigin && morphCloseButton}
                  </m.div>
                  {morphFrom === 'toolbar' && morphCloseButton}
                </m.div>
              </DialogPrimitive.Content>
            </MorphRoot>
          </DialogPortal>
        )}
      </AnimatePresence>
    );
  }
  const spring = animated && placement === 'center';
  const cssAnimation = animated && !spring && !reducedMotion;
  const portal = (
    <DialogPortal data-slot="dialog-portal" forceMount={spring || undefined}>
      <DialogOverlay animated={cssAnimation} className={overlayClassName} asChild={spring}>
        {spring && (
          <m.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            exit={reducedMotion ? undefined : { opacity: 0, transition: { duration: 0.16 } }}
          />
        )}
      </DialogOverlay>
      <DialogPrimitive.Content
        asChild={spring}
        data-slot="dialog-content"
        className={cn(
          'fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-3xl border p-6 outline-none sm:max-w-lg',
          spring ? 'transition-none' : 'duration-200',
          placement === 'fullscreen' ? 'bg-background' : 'material-surface shadow-sm',
          cssAnimation &&
            'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none',
          placement === 'bottom' &&
            'top-auto bottom-[max(1rem,env(safe-area-inset-bottom))] max-h-[calc(100dvh-2rem)] max-w-[min(320px,calc(100%-2rem))] translate-y-0 overflow-y-auto rounded-[2rem] sm:max-w-80',
          placement === 'right' &&
            'top-0 right-0 bottom-0 left-auto h-dvh max-w-full translate-x-0 translate-y-0 overflow-y-auto rounded-none border-y-0 border-r-0 sm:max-w-sm',
          placement === 'fullscreen' &&
            'top-0 left-0 h-dvh w-screen max-w-none translate-x-0 translate-y-0 rounded-none border-0 p-0 sm:max-w-none',
          className,
        )}
        {...props}
        onEscapeKeyDown={handleEscapeKeyDown}
      >
        {spring ? (
          <m.div
            initial={reducedMotion ? false : { opacity: 0, scale: 0.965, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ ...morphTransition, opacity: { duration: 0.18, ease: 'easeOut' } }}
            exit={
              reducedMotion
                ? undefined
                : {
                    opacity: 0,
                    scale: 0.985,
                    y: 5,
                    transition: { duration: 0.16, ease: 'easeInOut' },
                  }
            }
          >
            {content}
          </m.div>
        ) : (
          content
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
  return spring ? <AnimatePresence>{open && portal}</AnimatePresence> : portal;
}

function ResizingMorphRoot({ children }: { children: React.ReactNode }) {
  // Keep the projection root stable while a multi-step panel changes height.
  return (
    <m.div layout layoutRoot className="pointer-events-none fixed inset-0 z-50">
      {children}
    </m.div>
  );
}

function MorphPanelBody({
  children,
  toolbarPanel,
}: {
  children: React.ReactNode;
  toolbarPanel: boolean;
}) {
  const reducedMotion = useReducedMotion();
  // Keep projection for the morph without snapshotting unrelated gallery reflows.
  return (
    <m.div
      data-slot="toolbar-panel-body"
      layout="position"
      layoutDependency={toolbarPanel ? true : undefined}
      className="-m-1 grid min-h-0 scroll-p-1 scrollbar-thin content-start gap-[inherit] overflow-y-auto overscroll-contain p-1"
      variants={{
        open: {
          opacity: 1,
          y: 0,
          transition: { duration: reducedMotion ? 0 : 0.16, delay: reducedMotion ? 0 : 0.1 },
        },
        closed: {
          opacity: 0,
          y: reducedMotion ? 0 : -4,
          transition: { duration: reducedMotion ? 0 : 0.1 },
        },
      }}
    >
      {children}
    </m.div>
  );
}
function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-2 text-center sm:text-left', className)}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean;
}) {
  const t = useTranslations();
  return (
    <div
      data-slot="dialog-footer"
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">{t('close')}</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn('text-lg leading-none font-semibold', className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
