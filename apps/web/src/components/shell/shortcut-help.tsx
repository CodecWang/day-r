'use client';

import { useTranslations } from 'next-intl';
import { useContext, useRef, useState } from 'react';

import { useShortcut } from '@/hooks/use-shortcut';
import {
  DELETE_SHORTCUTS,
  DOWNLOAD_SHORTCUT,
  SEARCH_SHORTCUT,
  SELECT_ALL_SHORTCUTS,
  ShortcutContext,
  type ShortcutScope,
  shortcutLabel,
} from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';

const pageActions = [
  ['global', SEARCH_SHORTCUT, 'photoSearch.title'],
  ['global', 'p', 'photos'],
  ['global', 'a', 'albums'],
  ['global', 'e', 'explore'],
  ['global', ',', 'settings'],
  ['global', 'j', 'taskActivity'],
  ['page', 'b', 'back'],
  ['page', 'n', 'createAlbum'],
  ['selection', 'Escape', 'clear'],
  ['selection', 'x', 'shortcutHelp.exitSelection'],
  ['selection', SELECT_ALL_SHORTCUTS, 'selectAll'],
  ['selection', 'a', 'addToAlbum'],
  ['selection', 't', 'photoAttributes.editTags'],
  ['selection', DELETE_SHORTCUTS, 'shortcutHelp.delete'],
  ['gallery', 'x', 'shortcutHelp.enterSelection'],
  ['gallery', 'u', 'upload'],
  ['gallery', 'l', 'layout'],
  ['gallery', '[', 'shortcutHelp.smaller'],
  ['gallery', ']', 'shortcutHelp.larger'],
  ['gallery', 'g', 'shortcutHelp.square'],
  ['gallery', 'f', 'filter'],
  ['gallery', 's', 'sortAndGroup'],
  ['gallery', 'y', 'shortcutHelp.year'],
  ['gallery', 'm', 'shortcutHelp.month'],
  ['gallery', 'd', 'shortcutHelp.day'],
  ['gallery', '0', 'shortcutHelp.ungroup'],
] as const;

const viewerActions = [
  ['viewer', 'b', 'back'],
  ['viewer', 'i', 'details'],
  ['viewer', 'f', 'shortcutHelp.fullscreen'],
  ['viewer', 'z', 'shortcutHelp.zoom'],
  ['viewer', 'Plus', 'shortcutHelp.zoomIn'],
  ['viewer', '-', 'shortcutHelp.zoomOut'],
  ['viewer', 'a', 'addToAlbum'],
  ['viewer', 'h', 'shortcutHelp.favorite'],
  ['viewer', DOWNLOAD_SHORTCUT, 'downloads.original'],
  ['viewer', 't', 'shortcutHelp.tags'],
  ['viewer', '1 2 3 4 5', 'shortcutHelp.rating'],
  ['viewer', '0', 'photoAttributes.clearRating'],
  ['viewer', DELETE_SHORTCUTS, 'shortcutHelp.delete'],
] as const;

const thumbnailActions = [
  ['Shift+← Shift+→ Shift+↑ Shift+↓', 'shortcutHelp.extend'],
  ['← ↑ ↓ →', 'shortcutHelp.direction'],
  ['Home End', 'shortcutHelp.photoBounds'],
  ['Space', 'togglePhotoSelection'],
  ['Enter', 'shortcutHelp.openPhoto'],
] as const;

type Action = { keys: string[]; label: string };

function ShortcutList({ actions, columns = false }: { actions: Action[]; columns?: boolean }) {
  return (
    <dl className={cn('divide-y text-sm', columns && 'md:columns-2 md:gap-x-8')}>
      {actions.map(({ keys, label }) => (
        <div
          key={keys[0]}
          className="flex break-inside-avoid items-center justify-between gap-3 py-2"
        >
          <dt className="wrap-anywhere">{label}</dt>
          <dd className="flex flex-wrap justify-end gap-1">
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
  );
}

function referenceActions(...scopes: ShortcutScope[]) {
  return [...pageActions, ...viewerActions]
    .filter(([scope]) => scopes.includes(scope))
    .map(([, key, label]) => [key, label] as const);
}

const groups = [
  ['shortcutHelp.navigation', [['?', 'shortcutHelp.title'], ...referenceActions('global', 'page')]],
  ['photoBrowsing', referenceActions('gallery')],
  ['shortcutHelp.thumbnail', [...thumbnailActions, ['Shift', 'shortcutHelp.rangeClick']]],
  ['shortcutHelp.selection', referenceActions('selection')],
  [
    'shortcutHelp.viewer',
    [
      ...referenceActions('viewer'),
      ['←', 'previous'],
      ['→', 'next'],
      ['Home End', 'shortcutHelp.photoBounds'],
      ['Space', 'togglePhotoSelection'],
      ['Escape', 'shortcutHelp.dismiss'],
    ],
  ],
] as const;

export function ShortcutReference() {
  const t = useTranslations();
  const enabled = useAppStore((state) => state.keyboardShortcuts);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="self-start rounded-full">
          {t('shortcutHelp.title')}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-md md:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('shortcutHelp.title')}</DialogTitle>
          <DialogDescription>
            {t(enabled ? 'shortcutHelp.reference' : 'shortcutHelp.disabled')}
          </DialogDescription>
        </DialogHeader>
        <div className="overflow-y-auto overscroll-contain">
          <div className="md:columns-2 md:gap-x-8">
            {groups.map(([heading, entries]) => (
              <section key={heading} className="break-inside-avoid pb-4">
                <h3 className="font-medium">{t(heading)}</h3>
                <ShortcutList
                  actions={entries.map(([key, label]) => ({
                    keys: key.split(' '),
                    label: t(label),
                  }))}
                />
              </section>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type ViewerNavigation = {
  previous: boolean;
  next: boolean;
  details: boolean;
  selecting: boolean;
  bounds: boolean;
};

export function ShortcutHelp({ viewer }: { viewer?: ViewerNavigation }) {
  const t = useTranslations();
  const shortcuts = useContext(ShortcutContext);
  const [open, setOpen] = useState(false);
  const [actions, setActions] = useState<Action[]>([]);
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
      if (viewer.bounds) rows.push({ keys: ['Home', 'End'], label: t('shortcutHelp.photoBounds') });
      rows.push({ keys: ['Escape'], label: t(viewer.details ? 'hideDetails' : 'back') });
    } else if (previousFocusRef.current?.hasAttribute('data-photo-action')) {
      rows.push({ keys: ['Shift'], label: t('shortcutHelp.rangeClick') });
      for (const [key, label] of thumbnailActions) {
        rows.push({
          keys: key.split(' '),
          label: t(label),
        });
      }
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
          <ShortcutList actions={actions} columns={twoColumns} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
