const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

export function elapsedTime(ms: number) {
  if (ms < 0) return { unit: 'future' } as const;
  if (ms < minute) return { unit: 'now' } as const;
  if (ms < hour) return { unit: 'minute', count: Math.floor(ms / minute) } as const;
  if (ms < day) return { unit: 'hour', count: Math.floor(ms / hour) } as const;
  if (ms < 7 * day) return { unit: 'day', count: Math.floor(ms / day) } as const;
  return { unit: 'absolute' } as const;
}

export function offsetLabel(minutes: number) {
  const absolute = Math.abs(minutes);
  return `GMT${minutes < 0 ? '-' : '+'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
}

export function timestampFormatter(timeZone?: string) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  });
  return (date: Date) => {
    const parts = Object.fromEntries(
      formatter.formatToParts(date).map(({ type, value }) => [type, value]),
    );
    return {
      full: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,
      offset: parts.timeZoneName === 'GMT' ? offsetLabel(0) : parts.timeZoneName,
    };
  };
}
