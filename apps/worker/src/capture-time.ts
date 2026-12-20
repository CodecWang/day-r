import { SaxesParser } from 'saxes';

import { libraryTimeZone, type CaptureTimeSource } from '@day-r/db';

import { c2paOriginal } from './c2pa.ts';
import type { WorkerLogger } from './image.ts';

// Calendar fields, not a second instant.
export function calendarFields(local: Temporal.PlainDateTime) {
  return new Date(`${local.toString({ smallestUnit: 'second' })}Z`);
}

export function captureTime(raw: string, offset: string | undefined, zone: string) {
  const text = raw.trim().replace(/^(\d{4}):(\d\d):(\d\d) /, '$1-$2-$3T');
  if (!/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d:[0-5]\d$/.test(text))
    throw new RangeError('Invalid capture date');
  const local = Temporal.PlainDateTime.from(text);
  const zoned = local.toZonedDateTime(offset ?? zone);
  return {
    local: calendarFields(local),
    shotTime: new Date(zoned.epochMilliseconds),
    shotOffsetMinutes: offset ? zoned.offsetNanoseconds / 60_000_000_000 : null,
  };
}

function xmpDates(xml: string) {
  const dates = new Map<string, string>();
  const parser = new SaxesParser({ xmlns: true });
  let element: string | undefined;
  const field = (uri: string, local: string) => {
    if (
      uri === 'http://ns.adobe.com/exif/1.0/' &&
      ['DateTimeOriginal', 'OffsetTimeOriginal', 'DateTimeDigitized'].includes(local)
    )
      return local;
    if (uri === 'http://ns.adobe.com/xap/1.0/' && local === 'CreateDate') return local;
    return undefined;
  };
  parser.on('opentag', (tag) => {
    element = field(tag.uri, tag.local);
    for (const attr of Object.values(tag.attributes)) {
      const key = field(attr.uri, attr.local);
      if (key) dates.set(key, attr.value);
    }
  });
  const read = (text: string) => {
    if (element && text.trim()) dates.set(element, text.trim());
  };
  parser.on('text', read);
  parser.on('cdata', read);
  parser.on('closetag', () => {
    element = undefined;
  });
  parser.write(xml).close();
  return dates;
}

interface TimeTags {
  DateTimeOriginal?: string;
  OffsetTimeOriginal?: string;
  CreateDate?: string;
  OffsetTimeDigitized?: string;
  GPSDateStamp?: string;
  GPSTimeStamp?: number[];
}

const offsetPattern = /^[+-](?:[01]\d|2[0-3]):[0-5]\d$/;

export async function resolveCapture(
  tags: TimeTags,
  metadata: { format: string; xmp?: Buffer },
  path: string,
  logger: WorkerLogger,
) {
  function parse(source: CaptureTimeSource, date?: string, fallback?: string) {
    if (!date) return;
    const match = /^(.{19})(?:\.\d+)?(Z|[+-]\d\d:\d\d)?$/.exec(date.trim());
    let offset = match?.[2] ?? fallback?.trim();
    if (offset === 'Z') offset = '+00:00';
    if (!offset || !offsetPattern.test(offset)) {
      if (offset)
        logger.warn(new RangeError('Invalid capture offset'), `Using library time zone: ${path}`);
      offset = undefined;
    }
    try {
      return { ...captureTime(match?.[1] ?? date, offset, libraryTimeZone), source };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      logger.warn(error, `Invalid ${source} capture time: ${path}`);
      return undefined;
    }
  }

  const original = parse('exif', tags.DateTimeOriginal, tags.OffsetTimeOriginal);
  if (original) return original;
  let xmp: Map<string, string> | undefined;
  if (metadata.xmp?.length && metadata.xmp.length <= 1024 * 1024) {
    try {
      xmp = xmpDates(metadata.xmp.toString('utf8').replace(/\0+$/, ''));
    } catch (error) {
      logger.warn(error, `Cannot parse XMP: ${path}`);
    }
    const date = parse(
      'xmp',
      xmp?.get('DateTimeOriginal'),
      xmp?.get('OffsetTimeOriginal') ?? tags.OffsetTimeOriginal,
    );
    if (date) return date;
  }
  if (metadata.format === 'jpeg') {
    try {
      const record = await c2paOriginal(path);
      const date = parse('c2pa', record?.date, record?.offset ?? tags.OffsetTimeOriginal);
      if (date) return date;
    } catch (error) {
      if (!(error instanceof RangeError || error instanceof SyntaxError)) throw error;
      logger.warn(error, `Cannot parse C2PA metadata: ${path}`);
    }
  }
  const digitized =
    parse('digitized', tags.CreateDate, tags.OffsetTimeDigitized) ??
    parse('digitized', xmp?.get('DateTimeDigitized') ?? xmp?.get('CreateDate'));
  if (digitized) return digitized;

  if (tags.GPSDateStamp && tags.GPSTimeStamp?.length === 3) {
    const [hour, minute, second] = tags.GPSTimeStamp;
    if (Number.isInteger(hour) && Number.isInteger(minute) && second >= 0 && second < 60) {
      const clock = [hour, minute, Math.floor(second)]
        .map((v) => String(v).padStart(2, '0'))
        .join(':');
      const utc = parse('gps', `${tags.GPSDateStamp} ${clock}`, '+00:00');
      if (utc) {
        const offset = tags.OffsetTimeOriginal?.trim();
        const recorded = offset && offsetPattern.test(offset);
        const local = Temporal.Instant.fromEpochMilliseconds(
          utc.shotTime.getTime(),
        ).toZonedDateTimeISO(recorded ? offset : libraryTimeZone);
        return {
          ...utc,
          local: calendarFields(local.toPlainDateTime()),
          shotOffsetMinutes: recorded ? local.offsetNanoseconds / 60_000_000_000 : null,
        };
      }
    }
  }
  return undefined;
}
