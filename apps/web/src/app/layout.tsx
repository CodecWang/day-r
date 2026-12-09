import './global.css';
import { Providers } from '@/components/providers';
import { Shell } from '@/components/shell';
import { defaultLocale } from '@/i18n/config';

export const metadata = {
  title: 'DayR',
  description: 'Your everyday photo library',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={defaultLocale} suppressHydrationWarning>
      <body>
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
