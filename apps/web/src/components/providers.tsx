'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LazyMotion, MotionConfig } from 'motion/react';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider, useTheme } from 'next-themes';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import { messages } from '@/i18n/config';
import { ApiError } from '@/lib/api';
import { useAppStore } from '@/lib/store';

import { TooltipProvider } from './ui/tooltip';

const loadMotionFeatures = () => import('./ui/motion-features').then((module) => module.default);

function BrowserTheme() {
  const { resolvedTheme } = useTheme();
  const viewerActive = useAppStore((state) => state.viewerActive);
  const mode = viewerActive || resolvedTheme === 'dark' ? 'dark' : 'light';
  const themeColorRef = useRef<HTMLMetaElement>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.browserTheme = mode;
    themeColorRef.current?.setAttribute(
      'content',
      getComputedStyle(root).getPropertyValue(`--background-${mode}`).trim(),
    );
    return () => {
      delete root.dataset.browserTheme;
    };
  }, [mode]);

  return (
    <>
      <meta name="theme-color" content="transparent" ref={themeColorRef} />
      <meta name="color-scheme" content={mode} />
    </>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: (count, error) =>
              count < 2 && !(error instanceof ApiError && error.status < 500),
          },
          mutations: { retry: false },
        },
      }),
  );

  useEffect(() => {
    void useAppStore.persist.rehydrate();
  }, []);

  const language = useAppStore((state) => state.language);
  const material = useAppStore((state) => state.material);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.material = material;
  }, [language, material]);

  return (
    <QueryClientProvider client={client}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem enableColorScheme={false}>
        <BrowserTheme />
        <NextIntlClientProvider
          locale={language}
          messages={messages[language]}
          timeZone={Intl.DateTimeFormat().resolvedOptions().timeZone}
        >
          <LazyMotion features={loadMotionFeatures} strict>
            <MotionConfig reducedMotion="user">
              <TooltipProvider delayDuration={350}>
                {ready ? children : <output className="block p-8">DayR…</output>}
              </TooltipProvider>
            </MotionConfig>
          </LazyMotion>
        </NextIntlClientProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
