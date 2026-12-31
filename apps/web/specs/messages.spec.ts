import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { expect, it } from 'vitest';

import { messages, resolveLocale } from '../src/i18n/config';
import playground from '../src/messages/feedback-playground.json';

type Catalog = { [key: string]: string | Catalog };

// A count can use a plural in English and a plain number in Chinese.
function argumentsOf(elements: MessageFormatElement[]): string[] {
  return elements.flatMap((element) => {
    if (element.type === TYPE.literal || element.type === TYPE.pound) return [];
    if (element.type === TYPE.tag) return [element.value, ...argumentsOf(element.children)];
    if (element.type === TYPE.select || element.type === TYPE.plural) {
      return [
        element.value,
        ...Object.values(element.options).flatMap((o) => argumentsOf(o.value)),
      ];
    }
    return [element.value];
  });
}

function catalogShape(catalog: Catalog, locale: 'zh' | 'en', prefix = ''): Record<string, unknown> {
  const shape: Record<string, unknown> = {};
  for (const [key, text] of Object.entries(catalog)) {
    const path = `${prefix}${key}`;
    if (typeof text !== 'string') {
      shape[key] = catalogShape(text, locale, `${path}.`);
      continue;
    }
    const pairs = locale === 'zh' ? /「[^「」]+」/g : /“[^“”]+”/g;
    if (/["'＂＇]|\.{3}/.test(text) || /[「」“”]/.test(text.replace(pairs, ''))) {
      throw new Error(`Invalid punctuation in ${locale}.${path}: ${text}`);
    }
    shape[key] = {
      arguments: new Set(argumentsOf(parse(text))),
      quoted: Array.from(text.matchAll(/[「“]\{(\w+)\}[」”]/g), (match) => match[1]).sort(),
    };
  }
  return shape;
}

it('keeps Chinese and English message keys, ICU arguments and reference quotes aligned', () => {
  for (const { zh, en } of [messages, playground]) {
    expect(catalogShape(zh, 'zh')).toEqual(catalogShape(en, 'en'));
  }
});

it('prefers the deployment language over supported browser languages in priority order', () => {
  expect(resolveLocale('en', 'zh-CN')).toBe('en');
  expect(resolveLocale('zh', 'en-US')).toBe('zh');
  expect(resolveLocale('', 'fr, zh-TW;q=0.4, en-US;q=0.8')).toBe('en');
  expect(resolveLocale(undefined, 'fr, en;q=0')).toBe('zh');
  expect(resolveLocale(undefined, null)).toBe('zh');
});
