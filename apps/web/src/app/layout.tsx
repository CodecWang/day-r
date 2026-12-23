import './global.css';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';

import { Providers } from '@/components/providers';
import { SessionGate } from '@/components/session';
import { Shell } from '@/components/shell';
import { resolveLocale } from '@/i18n/config';

export const metadata: Metadata = {
  description: 'Dayℝ is a self-hosted photo library. Your days, all here.',
  icons: { icon: '/favicon.ico', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = { interactiveWidget: 'resizes-content', viewportFit: 'cover' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const request = await headers();
  const locale = resolveLocale(
    process.env.DAYR_LANG,
    request.get('accept-language'),
    process.env.DAYR_DEMO_MODE === 'true' ? 'en' : undefined,
  );
  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <Providers initialLocale={locale}>
          <SessionGate>
            <Shell>{children}</Shell>
          </SessionGate>
        </Providers>
      </body>
    </html>
  );
}
