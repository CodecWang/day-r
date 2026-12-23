import en from '../messages/en.json';
import zh from '../messages/zh.json';

export const locales = ['zh', 'en'] as const;
export type AppLocale = (typeof locales)[number];
export const defaultLocale: AppLocale = 'zh';

export function resolveLocale(
  deployment: string | undefined,
  acceptLanguage: string | null,
  fallback: AppLocale = defaultLocale,
) {
  const configured = locales.find((locale) => locale === deployment?.toLowerCase());
  if (configured) return configured;

  let best = fallback;
  let weight = 0;
  for (const entry of acceptLanguage?.split(',') ?? []) {
    const [tag, quality = '1'] = entry
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q=/);
    const candidate = locales.find((locale) => tag === locale || tag.startsWith(`${locale}-`));
    const priority = Number(quality);
    if (candidate && priority > weight && priority <= 1) {
      best = candidate;
      weight = priority;
    }
  }
  return best;
}

export const localeNames: Record<AppLocale, string> = {
  zh: '简体中文',
  en: 'English',
};

export const messages = { zh, en } satisfies Record<AppLocale, typeof en>;
