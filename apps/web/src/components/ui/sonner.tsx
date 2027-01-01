'use client';

import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useEffect } from 'react';
import { Toaster as Sonner, toast, useSonner, type Action } from 'sonner';

import { useCompactLayout } from '@/hooks/use-responsive-layout';
import { errorKey } from '@/lib/error-message';
import { useAppStore } from '@/lib/store';

const durations = { success: 2500, info: 3000, warning: 5000, error: 7000, undo: 7000, view: 5000 };
let nextUndo = 0;

export function Toaster() {
  const t = useTranslations();
  const { resolvedTheme } = useTheme();
  const compact = useCompactLayout();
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
  const bottom = 'calc(var(--shell-clearance) + 1rem)';
  return (
    <div data-toast-host="">
      <Sonner
        theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
        position={compact ? 'bottom-center' : 'top-right'}
        visibleToasts={compact ? 1 : 3}
        closeButton
        offset={{
          top: 'calc(4.5rem + env(safe-area-inset-top))',
          right: 'max(1.5rem, env(safe-area-inset-right))',
          bottom,
        }}
        containerAriaLabel={t('errors.notifications')}
        mobileOffset={{ bottom, left: 'var(--shell-gutter)', right: 'var(--shell-gutter)' }}
        toastOptions={{
          closeButtonAriaLabel: t('close'),
          classNames: {
            toast:
              'material-surface shadow-sm! focus-visible:ring-2 focus-visible:ring-ring/50 data-[visible=false]:invisible [--normal-bg:var(--material-background)] [--normal-border:var(--material-border)] [--normal-text:var(--card-foreground)]',
            closeButton: 'after:absolute after:size-8',
            actionButton: 'h-8! rounded-full! px-3!',
            description: 'text-muted-foreground!',
            error: '**:data-icon:text-destructive',
            warning: '**:data-icon:text-warning',
            success: '**:data-icon:text-success',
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
      toast.success(message, {
        id: `undo:${key}`,
        duration: durations.undo,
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
                toast.error(t('undoFailed'), {
                  description: t(error instanceof Error ? errorKey(error) : 'errors.unknown'),
                  duration: durations.error,
                });
            });
          },
        },
      });
    },
    error: (id: string, title: string, error: Error) =>
      toast.error(title, {
        id,
        description: t(errorKey(error)),
        duration: durations.error,
        action: null,
      }),
    warning: (id: string, message: string) =>
      toast.warning(message, { id, description: null, duration: durations.warning }),
    info: (id: string, message: string) =>
      toast.info(message, { id, description: null, duration: durations.info }),
    success: (id: string, message: string, duration = durations.success, action?: Action) =>
      toast.success(message, { id, description: null, duration, action }),
    dismiss: toast.dismiss,
  };
}
