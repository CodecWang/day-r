'use client';

import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';

import { cn } from '@/lib/utils';

import { IconButton } from './icon-button';

export function CopyButton({
  text,
  label,
  copiedLabel,
  onFailureChange,
  revealOnHover = false,
}: {
  text: string;
  label: string;
  copiedLabel: string;
  onFailureChange: (failed: boolean) => void;
  revealOnHover?: boolean;
}) {
  const [success, setSuccess] = useState<{ text: string } | null>(null);
  const copied = success?.text === text;
  useEffect(() => {
    if (!success) return;
    const timer = setTimeout(() => setSuccess(null), 1800);
    return () => clearTimeout(timer);
  }, [success]);

  return (
    <IconButton
      type="button"
      size="icon-xs"
      label={copied ? copiedLabel : label}
      className={cn(
        revealOnHover && 'size-8 motion-reduce:transition-none fine-hover:size-6',
        revealOnHover &&
          !copied &&
          'group-focus-within:opacity-100 group-hover:opacity-100 fine-hover:opacity-0',
      )}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          setSuccess(null);
          onFailureChange(true);
          return;
        }
        setSuccess({ text });
        onFailureChange(false);
      }}
    >
      {copied ? <Check /> : <Copy />}
    </IconButton>
  );
}
