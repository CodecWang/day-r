'use client';

import { useTranslations } from 'next-intl';
import { useContext, useRef, useState } from 'react';

import { useShortcut } from '@/hooks/use-shortcut';
import {
  DOWNLOAD_SHORTCUT,
  SEARCH_SHORTCUT,
  SELECT_ALL_SHORTCUTS,
  ShortcutContext,
  shortcutLabel,
} from '@/lib/shortcuts';
import { cn } from '@/lib/utils';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

const pageActions = [
  ['global', SEARCH_SHORTCUT, 'photoSearch.title'],
  ['global', 'p', 'photos'],
  ['global', 'e', 'explore'],
  ['global', ',', 'settings'],
  ['global', 'j', 'taskActivity'],
  ['page', 'b', 'back'],
  ['page', 'n', 'createAlbum'],
  ['selection', 'Escape', 'clear'],
  ['selection', SELECT_ALL_SHORTCUTS, 'selectAll'],
  ['selection', 'a', 'addToAlbum'],
  ['selection', 't', 'photoAttributes.editTags'],
  ['selection', 'd', 'shortcutHelp.delete'],
  ['gallery', 'x', 'shortcutHelp.enterSelection'],
  ['gallery', 'u', 'upload'],
  ['gallery', 'l', 'layout'],
  ['gallery', 'g', 'shortcutHelp.square'],
  ['gallery', 'f', 'filter'],
  ['gallery', 'r', 'photoFilters.resetAll'],
  ['gallery', 's', 'sortAndGroup'],
  ['gallery', 'y', 'shortcutHelp.year'],
  ['gallery', 'm', 'shortcutHelp.month'],
  ['gallery', 'd', 'shortcutHelp.day'],
  ['gallery', 'a', 'allPhotos'],
] as const;

const viewerActions = [
  ['viewer', 'b', 'back'],
  ['viewer', 'i', 'details'],
  ['viewer', 'f', 'shortcutHelp.fullscreen'],
  ['viewer', 'z', 'shortcutHelp.zoom'],
  ['viewer', 'a', 'addToAlbum'],
  ['viewer', DOWNLOAD_SHORTCUT, 'downloads.original'],
  ['viewer', 't', 'shortcutHelp.tags'],
  ['viewer', '1 2 3 4 5', 'shortcutHelp.rating'],
  ['viewer', '0', 'photoAttributes.clearRating'],
  ['viewer', 'd', 'shortcutHelp.delete'],
] as const;

type ViewerNavigation = { previous: boolean; next: boolean; details: boolean; selecting: boolean };

export function ShortcutHelp({ viewer }: { viewer?: ViewerNavigation }) {
  const t = useTranslations();
  const shortcuts = useContext(ShortcutContext);
  const [open, setOpen] = useState(false);
  const [actions, setActions] = useState<{ keys: string[]; label: string }[]>([]);
  const twoColumns = actions.length > 8;
  const previousFocusRef = useRef<HTMLElement | null>(null);
  useShortcut(viewer ? 'viewer' : 'global', '?', () => {
    if (!shortcuts) return false;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Opening the modal hides the underlying controls from the accessibility tree.
    const rows = (viewer ? viewerActions : pageActions).flatMap(([scope, keys, label]) => {
      const active = keys.split(' ').filter((key) => shortcuts.available(scope, key));
      return active.length ? [{ keys: active, label: t(label) }] : [];
    });
    if (viewer) {
      if (viewer.selecting) rows.push({ keys: ['Space'], label: t('togglePhotoSelection') });
      if (viewer.previous) rows.push({ keys: ['←'], label: t('previous') });
      if (viewer.next) rows.push({ keys: ['→'], label: t('next') });
      rows.push({ keys: ['Escape'], label: t(viewer.details ? 'hideDetails' : 'back') });
    } else if (previousFocusRef.current?.hasAttribute('data-photo-action')) {
      rows.push({ keys: ['←'], label: t('previous') });
      rows.push({ keys: ['→'], label: t('next') });
      rows.push({ keys: ['Home', 'End'], label: t('shortcutHelp.photoBounds') });
      rows.push({ keys: ['Space'], label: t('togglePhotoSelection') });
    }
    setActions(rows);
    setOpen(true);
    return true;
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className={cn(
          'max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-md',
          twoColumns && 'md:max-w-2xl',
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          previousFocusRef.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('shortcutHelp.title')}</DialogTitle>
          <DialogDescription>{t('shortcutHelp.hint')}</DialogDescription>
        </DialogHeader>
        <div className="overflow-y-auto overscroll-contain">
          <dl className={cn('divide-y text-sm', twoColumns && 'md:columns-2 md:gap-x-8')}>
            {actions.map(({ keys, label }) => (
              <div
                key={keys[0]}
                className="flex break-inside-avoid items-center justify-between gap-3 py-2"
              >
                <dt>{label}</dt>
                <dd className="flex shrink-0 gap-1">
                  {keys.map((key) => (
                    <kbd
                      key={key}
                      className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border bg-muted px-1.5 font-mono text-xs"
                    >
                      {shortcutLabel(key)}
                    </kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </DialogContent>
    </Dialog>
  );
}
