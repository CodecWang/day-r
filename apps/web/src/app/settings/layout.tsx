'use client';

import {
  ChevronRight,
  FolderOpen,
  LayoutDashboard,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  ListTodo,
  Tags,
  UsersRound,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  const isIndex = pathname === '/settings';
  const isTaskDetail = pathname.startsWith('/settings/tasks/');
  const groups = [
    {
      label: 'settingsPersonal',
      items: [{ title: 'interfacePreferences', href: '/settings/appearance', icon: Palette }],
    },
    {
      label: 'settingsLibrary',
      items: [
        { title: 'overview', href: '/settings/overview', icon: LayoutDashboard },
        { title: 'contentSources', href: '/settings/sources', icon: FolderOpen },
        { title: 'tagManagement', href: '/settings/tags', icon: Tags },
        { title: 'recognition.title', href: '/settings/people', icon: UsersRound },
        { title: 'tasks', href: '/settings/tasks', icon: ListTodo },
      ],
    },
  ] as const;

  function navigation(compact: boolean, desktop: boolean) {
    const id = desktop ? 'settings-sidebar' : 'settings-index';

    return (
      <nav id={id} aria-label={t('settingsNavigation')} className="flex flex-col gap-6">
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
            {items.map(({ title, href, icon: Icon }) => {
              const active =
                pathname === href ||
                pathname.startsWith(`${href}/`) ||
                (desktop && isIndex && title === 'interfacePreferences');
              const link = (
                <Link href={href} aria-current={active ? 'page' : undefined}>
                  <Icon data-icon="inline-start" aria-hidden="true" />
                  {!compact && t(title)}
                  {!desktop && (
                    <ChevronRight data-icon="inline-end" aria-hidden="true" className="ml-auto" />
                  )}
                </Link>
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
      </nav>
    );
  }

  return (
    <>
      <div className="hidden sm:contents">
        <PageHeader title={t('settings')} />
      </div>
      <div className="contents sm:hidden">
        <PageHeader
          title={t('settings')}
          backHref={isIndex ? undefined : isTaskDetail ? '/settings/tasks' : '/settings'}
        />
      </div>
      <div className="mx-auto flex max-w-6xl gap-12 px-4 py-6">
        <aside
          className={cn(
            'hidden shrink-0 flex-col gap-4 self-start sm:sticky sm:top-20 sm:flex',
            collapsed ? 'w-9' : 'w-52',
          )}
        >
          <IconButton
            label={t(collapsed ? 'expandSettingsSidebar' : 'collapseSettingsSidebar')}
            aria-expanded={!collapsed}
            aria-controls="settings-sidebar"
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </IconButton>
          {navigation(collapsed, true)}
        </aside>
        {isIndex && <div className="min-w-0 flex-1 sm:hidden">{navigation(false, false)}</div>}
        <div className={cn('min-w-0 flex-1', isIndex && 'hidden sm:block')}>{children}</div>
      </div>
    </>
  );
}
