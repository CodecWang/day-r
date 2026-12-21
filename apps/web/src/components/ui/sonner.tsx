'use client';

import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useEffect } from 'react';
import { Toaster as Sonner, toast, useSonner, type Action } from 'sonner';

import { useCompactLayout } from '@/hooks/use-responsive-layout';
import { errorKey } from '@/lib/error-message';

const durations = { success: 2500, info: 3000, warning: 5000, error: 7000 };

export function Toaster() {
  const t = useTranslations();
  const { resolvedTheme } = useTheme();
  const compact = useCompactLayout();
  const { toasts } = useSonner();
  useEffect(() => {
    // Sonner times even obscured notices. Give each warning or error its full
    // reading time at the front, without reviving dismissed or replaced IDs.
    const front = toasts[0]?.id;
    for (const notice of toast.getToasts()) {
      if ('dismiss' in notice) continue;
      const { id, type, title, duration } = notice;
      if (type !== 'warning' && type !== 'error') continue;
      const lifetime = id === front ? durations[type] : Infinity;
      if (duration !== lifetime) toast[type](title, { id, duration: lifetime });
    }
  }, [toasts]);
  const bottom = 'calc(var(--shell-clearance) + 1rem)';
  return (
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
  );
}

export function useNotify() {
  const t = useTranslations();
  return {
    error: (id: string, title: string, error: Error) =>
      toast.error(title, { id, description: t(errorKey(error)), duration: durations.error }),
    warning: (id: string, message: string) =>
      toast.warning(message, { id, description: null, duration: durations.warning }),
    info: (id: string, message: string) =>
      toast.info(message, { id, description: null, duration: durations.info }),
    success: (id: string, message: string, duration = durations.success, action?: Action) =>
      toast.success(message, { id, description: null, duration, action }),
    dismiss: toast.dismiss,
  };
}
