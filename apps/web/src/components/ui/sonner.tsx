'use client';

import { AnimatePresence, useIsPresent, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useEffect } from 'react';
import { Toaster as Sonner, toast, useSonner, type Action } from 'sonner';

import { errorKey } from '@/lib/error-message';
import { useAppStore } from '@/lib/store';

import styles from './sonner.module.css';

const durations = { success: 2500, info: 3000, warning: 5000, error: 7000, undo: 7000, view: 5000 };
let nextUndo = 0;

type MessageProps = { title: string; description?: string };

function MessageLayer({ title, description }: MessageProps) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  return (
    <m.span
      className={present ? 'block' : 'pointer-events-none absolute inset-0 overflow-hidden'}
      aria-hidden={!present}
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduced ? undefined : { opacity: 0, transition: { duration: 0.1 } }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
    >
      <span className={description ? 'font-medium' : undefined}>{title}</span>
      {description && (
        <span className="block text-[0.8125rem] leading-relaxed text-muted-foreground">
          {description}
        </span>
      )}
    </m.span>
  );
}

function ToastMessage({ title, description }: MessageProps) {
  return (
    <span className="relative block">
      <AnimatePresence initial={false}>
        <MessageLayer
          key={JSON.stringify([title, description])}
          title={title}
          description={description}
        />
      </AnimatePresence>
    </span>
  );
}

export function Toaster() {
  const t = useTranslations();
  const { resolvedTheme } = useTheme();
  const viewer = useAppStore((state) => state.viewerActive);
  const { toasts } = useSonner();
  useEffect(() => {
    // Sonner times even obscured notices. Give actionable notices and problems their full
    // reading time at the front, without reviving dismissed or replaced IDs.
    const front = toasts[0]?.id;
    for (const notice of toast.getToasts()) {
      if ('dismiss' in notice) continue;
      const { id, type, title, duration } = notice;
      if (type !== 'warning' && type !== 'error' && !(type === 'success' && notice.action))
        continue;
      const visibleDuration =
        type === 'success'
          ? String(id).startsWith('undo:')
            ? durations.undo
            : durations.view
          : durations[type];
      const lifetime = id === front ? visibleDuration : Infinity;
      if (duration !== lifetime) toast[type](title, { id, duration: lifetime });
    }
  }, [toasts]);
  return (
    <div
      data-toast-host=""
      onKeyDownCapture={(event) => {
        // Sonner handles Escape for expanded stacks, but not for a lone notice.
        if (event.key === 'Escape' && toasts.length === 1) toast.dismiss(toasts[0].id);
      }}
    >
      <Sonner
        className={styles.stack}
        theme={viewer || resolvedTheme === 'dark' ? 'dark' : 'light'}
        position="bottom-center"
        gap={8}
        icons={{ success: null, info: null }}
        containerAriaLabel={t('errors.notifications')}
        toastOptions={{
          unstyled: true,
          closeButtonAriaLabel: t('close'),
          classNames: {
            toast:
              'material-surface flex min-h-11 items-center gap-2 rounded-3xl border px-4 py-1.5 text-sm font-normal text-card-foreground shadow-sm! has-[[data-close-button]]:pe-1.5 has-[[data-action]]:pe-1.5 data-[visible=false]:invisible',
            content: 'min-w-0',
            icon: 'shrink-0',
            closeButton:
              'order-last grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-transparent! text-muted-foreground! hover:bg-(--bar-hover)! hover:text-foreground! [&_svg]:size-3.5',
            actionButton:
              'h-8 shrink-0 cursor-pointer rounded-full bg-(--bar-selected) px-3 font-medium hover:bg-foreground/15',
            error: '**:data-icon:text-destructive-ink',
            warning: '**:data-icon:text-warning',
          },
        }}
      />
    </div>
  );
}

export function useNotify() {
  const t = useTranslations();
  const owner = useAppStore.getState().sessionOwner;
  return {
    undo: (message: string, reverse: () => Promise<void>, key = String(++nextUndo)) => {
      const current = () => owner === useAppStore.getState().sessionOwner;
      if (!current()) return;
      let started = false;
      toast.success(<ToastMessage title={message} />, {
        id: `undo:${key}`,
        duration: durations.undo,
        closeButton: true,
        action: {
          label: t('undo'),
          onClick: (event) => {
            if (started || !current()) return;
            started = true;
            const viewer = event.currentTarget.closest<HTMLElement>('[data-shortcut-viewer]');
            if (viewer) {
              event.currentTarget.blur();
              viewer.focus({ preventScroll: true });
            }
            void reverse().catch((error: unknown) => {
              if (current())
                toast.error(
                  <ToastMessage
                    title={t('undoFailed')}
                    description={t(error instanceof Error ? errorKey(error) : 'errors.unknown')}
                  />,
                  {
                    closeButton: true,
                    duration: durations.error,
                  },
                );
            });
          },
        },
      });
    },
    error: (id: string, title: string, error: Error) =>
      toast.error(<ToastMessage title={title} description={t(errorKey(error))} />, {
        id,
        duration: durations.error,
        closeButton: true,
        action: null,
      }),
    warning: (id: string, message: string) =>
      toast.warning(<ToastMessage title={message} />, {
        id,
        duration: durations.warning,
        closeButton: true,
      }),
    info: (id: string, message: string) =>
      toast.info(<ToastMessage title={message} />, { id, duration: durations.info }),
    success: (id: string, message: string, duration = durations.success, action?: Action) =>
      toast.success(<ToastMessage title={message} />, { id, duration, action, closeButton: false }),
    dismiss: toast.dismiss,
  };
}
