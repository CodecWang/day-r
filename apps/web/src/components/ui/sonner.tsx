'use client';

import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Toaster as Sonner, toast } from 'sonner';

import { useCompactLayout } from '@/hooks/use-responsive-layout';
import { errorKey } from '@/lib/error-message';

export function Toaster() {
  const t = useTranslations();
  const { resolvedTheme } = useTheme();
  const compact = useCompactLayout();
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
            'material-surface shadow-sm! focus-visible:ring-2 focus-visible:ring-ring/50 [--normal-bg:var(--material-background)] [--normal-border:var(--material-border)] [--normal-text:var(--card-foreground)]',
          description: 'text-muted-foreground!',
          error: '[&_[data-icon]]:text-destructive',
          warning: '[&_[data-icon]]:text-warning',
          success: '[&_[data-icon]]:text-success',
        },
      }}
    />
  );
}

export function useNotify() {
  const t = useTranslations();
  return {
    error: (id: string, title: string, error: Error) =>
      toast.error(title, { id, description: t(errorKey(error)), duration: 7000 }),
    warning: (id: string, message: string) => toast.warning(message, { id, duration: 5000 }),
    info: (id: string, message: string) => toast.info(message, { id, duration: 3000 }),
    success: (id: string, message: string) =>
      toast.success(message, { id, description: null, duration: 2500 }),
    dismiss: toast.dismiss,
  };
}
