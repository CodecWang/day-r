'use client';

import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Toaster as Sonner, toast } from 'sonner';

import { errorKey } from '@/lib/error-message';

export function Toaster() {
  const t = useTranslations();
  const { resolvedTheme } = useTheme();
  return (
    <Sonner
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      position="top-right"
      visibleToasts={3}
      closeButton
      offset={{ top: '4.5rem', right: 24 }}
      containerAriaLabel={t('errors.notifications')}
      mobileOffset={{ top: 'max(4.5rem, env(safe-area-inset-top))', left: 16, right: 16 }}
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
