'use client';

import {
  BrainCircuit,
  ChevronRight,
  FolderOpen,
  HardDrive,
  LayoutDashboard,
  Library,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  ListTodo,
  MapPinned,
  Tags,
  UserRound,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { BrowseLink } from '@/components/browse-link';
import { IconButton } from '@/components/icon-button';
import { PageHeader } from '@/components/page-header';
import { useSession } from '@/components/session';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useExpandedLayout } from '@/hooks/use-responsive-layout';
import { cn } from '@/lib/utils';

import { CurrentLibrary } from './libraries/current-library';
import { SignOutButton } from './sign-out-button';

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations();
  const pathname = usePathname();
  const expandedLayout = useExpandedLayout();
  const [collapsedOverride, setCollapsed] = useState<boolean>();
  const collapsed = collapsedOverride ?? !expandedLayout;
  const { user } = useSession();

  function allowed(path: string) {
    if (path === '/settings/overview/duplicates') return user.systemAdmin && user.role === 'OWNER';
    if (path === '/settings/storage') return user.systemAdmin;
    if (path === '/settings/sources') return user.systemAdmin && user.role !== 'VIEWER';
    if (path === '/settings/people') return user.role === 'OWNER';
    if (path === '/settings/tags') return user.role !== 'VIEWER';
    return true;
  }

  const isIndex = pathname === '/settings';
  const isTaskDetail = pathname.startsWith('/settings/tasks/');
  const groups = [
    {
      label: 'settingsPersonal',
      items: [
        { title: 'interfacePreferences', href: '/settings/appearance', icon: Palette },
        { title: 'auth.account', href: '/settings/account', icon: UserRound },
        { title: 'libraries.title', href: '/settings/libraries', icon: Library },
      ],
    },
    {
      label: 'settingsLibrary',
      items: [
        { title: 'contentSources', href: '/settings/sources', icon: FolderOpen },
        { title: 'storageSettings.title', href: '/settings/storage', icon: HardDrive },
        { title: 'tasks', href: '/settings/tasks', icon: ListTodo },
        { title: 'aiModels', href: '/settings/people', icon: BrainCircuit },
        { title: 'places.map', href: '/settings/map', icon: MapPinned },
        { title: 'tagManagement', href: '/settings/tags', icon: Tags },
        { title: 'overview', href: '/settings/overview', icon: LayoutDashboard },
      ],
    },
  ] as const;
  const category = groups.flatMap(({ items }) => [...items]).find(({ href }) => href === pathname);
  const section = isTaskDetail
    ? 'taskDetails'
    : pathname === '/settings/overview/duplicates'
      ? 'duplicates'
      : category?.title;

  function navigation(compact: boolean, desktop: boolean) {
    const id = desktop ? 'settings-sidebar' : 'settings-index';

    return (
      <nav
        id={id}
        aria-label={t('settingsNavigation')}
        className={cn(
          'flex flex-col gap-6',
          desktop && '-m-1 scroll-p-1 overflow-y-auto overscroll-contain p-1',
        )}
      >
        {groups.map(({ label, items }) => (
          <section
            key={label}
            aria-labelledby={`${id}-${label}`}
            className="flex min-w-0 flex-col gap-2"
          >
            <h2
              id={`${id}-${label}`}
              className={cn('px-3 text-xs font-medium text-muted-foreground', compact && 'sr-only')}
            >
              {t(label)}
            </h2>
            {items
              .filter(({ href }) => allowed(href))
              .map(({ title, href, icon: Icon }) => {
                const active =
                  pathname === href ||
                  pathname.startsWith(`${href}/`) ||
                  (desktop && isIndex && title === 'interfacePreferences');
                const CategoryLink = desktop ? Link : BrowseLink;
                const link = (
                  <CategoryLink
                    href={href}
                    prefetch={false}
                    aria-current={active ? 'page' : undefined}
                  >
                    <Icon data-icon="inline-start" aria-hidden="true" />
                    {!compact && t(title)}
                    {!desktop && (
                      <ChevronRight data-icon="inline-end" aria-hidden="true" className="ml-auto" />
                    )}
                  </CategoryLink>
                );
                return compact ? (
                  <IconButton
                    key={href}
                    asChild
                    label={t(title)}
                    variant={active ? 'secondary' : 'ghost'}
                  >
                    {link}
                  </IconButton>
                ) : (
                  <Button
                    key={href}
                    asChild
                    variant={active ? 'secondary' : 'ghost'}
                    className="h-auto min-h-11 justify-start rounded-full whitespace-normal"
                  >
                    {link}
                  </Button>
                );
              })}
          </section>
        ))}
        {!desktop && (
          <div className="flex flex-col gap-1">
            <span className="truncate px-3 text-sm text-muted-foreground">{user.username}</span>
            <SignOutButton />
          </div>
        )}
      </nav>
    );
  }

  return (
    <>
      <PageHeader
        title={t('settings')}
        documentTitle={section && `${t(section)} · ${t('settings')}`}
        backClassName="sm:hidden"
        backHref={
          isIndex
            ? undefined
            : isTaskDetail
              ? '/settings/tasks'
              : pathname === '/settings/overview/duplicates'
                ? '/settings/overview'
                : '/settings'
        }
      />
      <div className="mx-auto flex max-w-6xl gap-5 px-4 py-6 lg:gap-12">
        <aside
          className={cn(
            'hidden shrink-0 flex-col gap-4 self-start sm:sticky sm:top-[calc(5rem+env(safe-area-inset-top))] sm:flex sm:max-h-[calc(100dvh-6.5rem-env(safe-area-inset-top)-var(--shell-clearance))]',
            collapsed ? 'w-9' : 'w-52',
          )}
        >
          <IconButton
            label={t(collapsed ? 'expandSettingsSidebar' : 'collapseSettingsSidebar')}
            aria-expanded={!collapsed}
            aria-controls="settings-sidebar"
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </IconButton>
          {navigation(collapsed, true)}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {!['/settings/libraries', '/settings/account', '/settings/sources'].includes(
            pathname,
          ) && <CurrentLibrary />}
          {isIndex && <div className="sm:hidden">{navigation(false, false)}</div>}
          <div className={cn('min-w-0', isIndex && 'hidden sm:block')}>
            {allowed(pathname) ? children : <Alert>{t('errors.denied')}</Alert>}
          </div>
        </div>
      </div>
    </>
  );
}
