import { useIsPresent, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { type Ref } from 'react';

import { SEARCH_PATH } from '@/lib/photo-search';
import { SEARCH_SHORTCUT } from '@/lib/shortcuts';
import { useAppStore } from '@/lib/store';

import { DayRLogo } from '../dayr-logo';
import { IconButton } from '../icon-button';
import { morphTransition } from '../ui/morph-origin';

const navigationKeys = { photos: 'p', albums: 'a', explore: 'e', settings: ',' };

export function useNavigationKeys() {
  const selecting = useAppStore((state) => state.explicitSelection || state.selected.length > 0);
  return selecting ? { ...navigationKeys, albums: undefined } : navigationKeys;
}

export function ShellNavigation({
  ref,
  iconId,
  pathname,
  expanded,
  onSettingsNavigate,
  onSearch,
  searchButtonRef,
}: {
  ref?: Ref<HTMLElement>;
  iconId: string;
  pathname: string;
  expanded: boolean;
  onSettingsNavigate: () => void;
  onSearch: () => void;
  searchButtonRef: Ref<HTMLButtonElement>;
}) {
  const t = useTranslations();
  const reducedMotion = useReducedMotion();
  const present = useIsPresent();
  const hidden = expanded || !present;
  const shortcutsEnabled = useAppStore((state) => state.keyboardShortcuts);
  const keys = useNavigationKeys();
  const navLink = (key: 'photos' | 'albums' | 'explore' | 'settings') => {
    const active = pathname.startsWith(`/${key}`) || (key === 'photos' && pathname === '/trash');
    return (
      <Link
        key={key}
        href={`/${key}`}
        onNavigate={key === 'settings' ? onSettingsNavigate : undefined}
        prefetch={false}
        aria-keyshortcuts={shortcutsEnabled ? keys[key] : undefined}
        aria-current={active ? 'page' : undefined}
        className="flex h-9 items-center justify-center rounded-full px-2 text-sm transition-colors focus-visible:outline-offset-0 sm:px-4"
      >
        {t(key)}
      </Link>
    );
  };
  return (
    <m.nav
      ref={ref}
      layout="position"
      data-slot="shell-content"
      aria-label={t('library')}
      className="grid min-w-0 grid-cols-[1fr_auto_1fr] items-center gap-1 bar-controls"
      inert={hidden}
      aria-hidden={hidden || undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: expanded ? 0 : 1 }}
      exit={{ opacity: 0 }}
      transition={{
        duration: reducedMotion ? 0 : 0.12,
        delay: reducedMotion || hidden ? 0 : 0.08,
      }}
    >
      <div className="grid grid-cols-2 items-center gap-1">
        {navLink('photos')}
        {navLink('albums')}
      </div>
      <IconButton
        ref={searchButtonRef}
        label={t('aiCenter')}
        aria-keyshortcuts={shortcutsEnabled ? SEARCH_SHORTCUT : undefined}
        aria-expanded={false}
        aria-current={pathname === SEARCH_PATH ? 'page' : undefined}
        variant={pathname === SEARCH_PATH ? 'secondary' : 'ghost'}
        onClick={onSearch}
      >
        <m.span layoutId={iconId} transition={reducedMotion ? { duration: 0 } : morphTransition}>
          <DayRLogo />
        </m.span>
      </IconButton>
      <div className="grid grid-cols-2 items-center gap-1">
        {navLink('explore')}
        {navLink('settings')}
      </div>
    </m.nav>
  );
}
