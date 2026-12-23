import { Sparkles, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type RefObject } from 'react';

import { useSemanticStatus } from '@/hooks/use-semantic';
import { SEARCH_SHORTCUT } from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';

import { IconButton } from './icon-button';
import { Button } from './ui/button';
import { Popover, PopoverAnchor, PopoverContent } from './ui/popover';
import { Separator } from './ui/separator';

const seenKey = 'dayr:demo:search-hint:v1';

export function DemoSearchHint({
  anchor,
  onTry,
}: {
  anchor: RefObject<HTMLButtonElement | null>;
  onTry: (example: string) => void;
}) {
  const t = useTranslations();
  const shortcuts = useAppStore((state) => state.singleKeyShortcuts);
  const selecting = useAppStore((state) => !!state.selectionScope);
  const [open, setOpen] = useState(false);
  const [seen] = useState(() => localStorage.getItem(seenKey) === '1');
  const { data, isError } = useSemanticStatus({ enabled: !seen, watchProgress: !seen });
  const ready = data?.enabled && data.indexed > 0 && !data.error && !isError;
  useEffect(() => {
    if (seen || !ready || selecting || localStorage.getItem(seenKey)) return;
    let timer: number | undefined;
    const schedule = () => {
      if (
        timer !== undefined ||
        !Array.from(document.querySelectorAll<HTMLImageElement>('main [data-photo-id] img')).some(
          (image) => image.complete && image.naturalWidth,
        )
      )
        return;
      timer = window.setTimeout(() => {
        if (
          !anchor.current ||
          document.hidden ||
          document.querySelector('[role="dialog"], [role="menu"]') ||
          localStorage.getItem(seenKey)
        )
          return;
        localStorage.setItem(seenKey, '1');
        setOpen(true);
      }, 1000);
    };
    schedule();
    document.addEventListener('load', schedule, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('load', schedule, true);
    };
  }, [anchor, ready, seen, selecting]);

  if (!open || selecting || !ready) return null;
  const example = t('demoSearch.example');
  return (
    <Popover open onOpenChange={setOpen}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        side="top"
        align="center"
        sideOffset={16}
        collisionPadding={16}
        aria-label={t('demoSearch.title')}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-2xl p-4 text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2"
      >
        <div className="flex items-center gap-2">
          <Sparkles aria-hidden className="size-4" />
          <h2 className="flex-1 font-semibold">{t('demoSearch.title')}</h2>
          <IconButton
            size="icon-sm"
            label={t('close')}
            onClick={() => {
              setOpen(false);
              anchor.current?.focus({ preventScroll: true });
            }}
          >
            <X />
          </IconButton>
        </div>
        <p className="text-pretty">{t('demoSearch.hint', { example })}</p>
        <Button size="sm" className="self-start rounded-full" onClick={() => onTry(example)}>
          {t('demoSearch.try')}
        </Button>
        {shortcuts && (
          <div className="hidden flex-col gap-3 fine-hover:flex">
            <Separator />
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <kbd className="rounded-md border bg-muted px-1.5 py-0.5">{SEARCH_SHORTCUT}</kbd>
              {t('demoSearch.search')}
              <kbd className="rounded-md border bg-muted px-1.5 py-0.5">?</kbd>
              {t('shortcutHelp.title')}
            </p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
