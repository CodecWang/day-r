import { ArrowUpRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Button } from './ui/button';

export function ProjectLinks({ compact = false }: { compact?: boolean }) {
  const t = useTranslations();
  const locale = useLocale();
  const links = [
    {
      label: compact ? 'GitHub' : 'GitHub · CodecWang',
      href: 'https://github.com/CodecWang/day-r',
    },
    {
      label: t('userGuide'),
      href: locale === 'en' ? 'https://dayr.codec.wang/en/' : 'https://dayr.codec.wang/',
    },
  ];
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {links.map(({ label, href }) => (
        <Button
          key={href}
          asChild
          variant={compact ? 'ghost' : 'outline'}
          size={compact ? 'sm' : 'lg'}
          className="rounded-full"
        >
          <a href={href} target="_blank" rel="noopener noreferrer">
            {label}
            <ArrowUpRight data-icon="inline-end" />
          </a>
        </Button>
      ))}
    </div>
  );
}
