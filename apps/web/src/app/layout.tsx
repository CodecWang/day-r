import './global.css';
import type { Metadata, Viewport } from 'next';

import { Providers } from '@/components/providers';
import { SessionGate } from '@/components/session';
import { Shell } from '@/components/shell';
import { defaultLocale } from '@/i18n/config';

export const metadata: Metadata = {
  description: 'Every day, right here.',
  icons: { icon: '/favicon.ico', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = { interactiveWidget: 'resizes-content' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={defaultLocale} suppressHydrationWarning>
      <body>
        <Providers>
          <SessionGate>
            <Shell>{children}</Shell>
          </SessionGate>
        </Providers>
      </body>
    </html>
  );
}
