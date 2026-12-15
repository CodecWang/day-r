export function groupByDate<T>(
  items: T[],
  getDate: (item: T) => Date,
  precision: 'none' | 'year' | 'month' | 'day',
  order: 'asc' | 'desc',
  timeZone = 'UTC',
) {
  if (precision === 'none') {
    return items.length === 0 ? [] : [{ title: '', items }];
  }

  const groups = new Map<string, T[]>();
  const formatter = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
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
