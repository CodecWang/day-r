import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { DeletionTaskError } from '@/lib/api/trash';

import { ErrorNotice } from './feedback';
import { IconButton } from './icon-button';
import { ActionButton } from './loading';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';
import type { MorphOrigin } from './ui/morph-origin';

export function ConfirmDialog({
  label,
  description,
  destructive = true,
  details,
  action,
  onDone,
  disabled = false,
  icon,
  iconOnly = false,
  defaultOpen = false,
  hideTrigger = false,
  onClose,
  morphFrom = 'toolbar',
  refresh,
  refreshAfterClose = false,
  alignToolbar = false,
  triggerProps,
}: {
  label: string;
  description: React.ReactNode;
  destructive?: boolean;
  details?: React.ReactNode;
  action: () => Promise<unknown>;
  onDone?: () => void;
  disabled?: boolean;
  icon?: React.ReactNode;
  iconOnly?: boolean;
  defaultOpen?: boolean;
  hideTrigger?: boolean;
  onClose?: () => void;
  morphFrom?: MorphOrigin;
  refresh?: (client: QueryClient) => Promise<unknown>;
  refreshAfterClose?: boolean;
  alignToolbar?: boolean;
  triggerProps?: Pick<React.ComponentProps<'button'>, 'ref' | 'aria-keyshortcuts'>;
}) {
  const t = useTranslations();
  const client = useQueryClient();
  const completedRef = useRef(false);
  const refreshAfterExitRef = useRef(false);
  const [open, setInternalOpen] = useState(defaultOpen);
  const setOpen = (value: boolean) => {
    setInternalOpen(value);
  };
  const mutation = useMutation({
    mutationFn: action,
    onSuccess: async () => {
      if (!refreshAfterClose) await refresh?.(client);
      completedRef.current = true;
      refreshAfterExitRef.current = refreshAfterClose;
      setOpen(false);
    },
  });
  const submitted = mutation.error instanceof DeletionTaskError;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!mutation.isPending) {
          setOpen(value);
          if (value) mutation.reset();
        }
      }}
    >
      {!hideTrigger && (
        <DialogTrigger asChild>
          {iconOnly ? (
            <IconButton {...triggerProps} label={label} disabled={disabled}>
              {icon}
            </IconButton>
          ) : (
            <Button {...triggerProps} variant="ghost" className="rounded-full" disabled={disabled}>
              {icon}
              {label}
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent
        morphFrom={morphFrom}
        alignToolbar={alignToolbar}
        placement="bottom"
        showCloseButton={false}
        onMorphExitComplete={() => {
          if (refreshAfterExitRef.current) {
            refreshAfterExitRef.current = false;
            void refresh?.(client);
          }
        }}
        onCloseAutoFocus={(event) => {
          if (hideTrigger) event.preventDefault();
          onClose?.();
          if (submitted) {
            void refresh?.(client);
            void client.invalidateQueries({ queryKey: ['deletions'] });
            onDone?.();
          }
          if (completedRef.current) {
            completedRef.current = false;
            onDone?.();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {details}
        <ErrorNotice error={mutation.error} />
        <DialogFooter>
          <Button
            className="rounded-full"
            variant="outline"
            disabled={mutation.isPending}
            onClick={() => setOpen(false)}
          >
            {t('cancel')}
          </Button>
          <ActionButton
            className="rounded-full"
            variant={destructive ? 'destructive' : 'default'}
            busy={mutation.isPending}
            disabled={submitted}
            onClick={() => mutation.mutate(undefined)}
          >
            {label}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
