'use client';

import { ArrowUpRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { DayRLogo, DayRWordmark } from '@/components/dayr-logo';
import { Button } from '@/components/ui/button';

export default function AboutPage() {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <section aria-labelledby="about-title" className="flex flex-col gap-6">
      <h2 id="about-title" className="text-lg font-medium">
        {t('about')}
      </h2>
      <div className="flex flex-col items-center gap-6 py-8 text-center sm:py-16">
        <div className="rounded-[23%] bg-foreground p-2 text-background">
          <DayRLogo className="size-20" />
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-3xl font-semibold tracking-tight">
            <DayRWordmark />
          </h3>
          <p className="text-muted-foreground">{t('tagline')}</p>
        </div>
        <p className="max-w-lg text-sm leading-relaxed text-pretty">{t('aboutDescription')}</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button asChild variant="outline" size="lg" className="rounded-full">
            <a href="https://github.com/CodecWang/day-r" target="_blank" rel="noopener noreferrer">
              GitHub · CodecWang
              <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
            </a>
          </Button>
          <Button asChild variant="outline" size="lg" className="rounded-full">
            <a
              href={locale === 'en' ? 'https://dayr.codec.wang/en/' : 'https://dayr.codec.wang/'}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('userGuide')}
              <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
            </a>
          </Button>
        </div>
      </div>
    </section>
  );
}
