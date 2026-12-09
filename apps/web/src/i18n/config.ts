import en from '../messages/en.json';
import zh from '../messages/zh.json';

export const locales = ['zh', 'en'] as const;
export type AppLocale = (typeof locales)[number];
export const defaultLocale: AppLocale = 'zh';

export const localeNames: Record<AppLocale, string> = {
  zh: '简体中文',
  en: 'English',
};

export const messages = { zh, en } satisfies Record<AppLocale, typeof en>;
