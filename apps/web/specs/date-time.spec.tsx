import { act, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';

import { CaptureTime, RelativeTime } from '../src/components/date-time';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { messages } from '../src/i18n/config';
import { elapsedTime, timestampFormatter } from '../src/lib/date-time';

it('uses elapsed, not calendar, units up to exactly seven days', () => {
  expect(elapsedTime(-1)).toEqual({ unit: 'future' });
  expect(elapsedTime(59_999)).toEqual({ unit: 'now' });
  expect(elapsedTime(60_000)).toEqual({ unit: 'minute', count: 1 });
  expect(elapsedTime(3_599_999)).toEqual({ unit: 'minute', count: 59 });
  expect(elapsedTime(3_600_000)).toEqual({ unit: 'hour', count: 1 });
  expect(elapsedTime(86_399_999)).toEqual({ unit: 'hour', count: 23 });
  expect(elapsedTime(86_400_000)).toEqual({ unit: 'day', count: 1 });
  expect(elapsedTime(604_799_999)).toEqual({ unit: 'day', count: 6 });
  expect(elapsedTime(604_800_000)).toEqual({ unit: 'absolute' });
});

it('uses the offset at the instant, including the skipped spring hour', () => {
  const format = timestampFormatter('America/New_York');
  expect(format(new Date('2026-03-08T06:59:59Z'))).toEqual({
    full: '2026-03-08 01:59:59',
    offset: 'GMT-05:00',
  });
  expect(format(new Date('2026-03-08T07:00:00Z'))).toEqual({
    full: '2026-03-08 03:00:00',
    offset: 'GMT-04:00',
  });
});

it.each(['zh', 'en'] as const)(
  'refreshes recent %s events but preserves local camera time',
  (locale) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-02T00:00:00Z'));
    try {
      const view = render(
        <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="UTC">
          <TooltipProvider>
            <RelativeTime value="2026-01-01T23:59:10Z" />
            <RelativeTime value="2025-12-26T00:00:00Z" />
            <CaptureTime
              value="2026-01-01T23:59:10Z"
              local="2026-01-02T05:44:10"
              offsetMinutes={345}
            />
          </TooltipProvider>
        </NextIntlClientProvider>,
      );
      expect(view.getByText(locale === 'zh' ? '刚刚' : 'Just now')).toBeTruthy();
      expect(view.getByText('2025-12-26 00:00')).toBeTruthy();
      act(() => vi.advanceTimersByTime(10_000));
      expect(view.getByText(locale === 'zh' ? '1 分钟前' : '1 minute ago')).toBeTruthy();
      expect(view.getByText('2026-01-02 05:44:10 GMT+05:45')).toBeTruthy();
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  },
);
