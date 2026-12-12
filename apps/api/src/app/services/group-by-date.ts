import { PHOTO_DATE_TIME_ZONE } from '@day-r/dto';

const formatter = new Intl.DateTimeFormat('en', {
  timeZone: PHOTO_DATE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function groupByDate<T>(
  items: T[],
  getDate: (item: T) => Date,
  precision: 'none' | 'year' | 'month' | 'day',
  order: 'asc' | 'desc',
) {
  if (precision === 'none') {
    return items.length === 0 ? [] : [{ title: '', items }];
  }

  const groups = new Map<string, T[]>();
  const lengths = { year: 1, month: 2, day: 3 };
  for (const item of items) {
    const parts = Object.fromEntries(
      formatter.formatToParts(getDate(item)).map(({ type, value }) => [type, value]),
    );
    const title = [parts.year, parts.month, parts.day].slice(0, lengths[precision]).join('-');
    const group = groups.get(title);
    if (group) {
      group.push(item);
    } else {
      groups.set(title, [item]);
    }
  }

  return [...groups.entries()]
    .sort(([a], [b]) => (order === 'asc' ? a.localeCompare(b) : b.localeCompare(a)))
    .map(([title, items]) => ({ title, items }));
}
