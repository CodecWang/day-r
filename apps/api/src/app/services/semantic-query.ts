import { libraryTimeZone } from '@day-r/db';
import type { SemanticQuery } from '@day-r/dto';

const months =
  'January February March April May June July August September October November December'.split(
    ' ',
  );
const monthPattern = months.map((name) => `${name.slice(0, 3)}(?:${name.slice(3)})?`).join('|');
const englishDate = new RegExp(
  `\\b(?:(\\d{1,2})\\s+)?(${monthPattern})(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?,?)?\\s+(\\d{4})\\b`,
  'i',
);
const numericDate = /(?<!\d)((?:19|20)\d{2})(?:年|[-/](\d{1,2})(?:[-/](\d{1,2}))?)?(?!\d)/;
const chineseMonth =
  /((?:19|20)\d{2}年|前年|去年|今年)?(\d{1,2}|十[一二]?|[一二三四五六七八九])月(?:(\d{1,2})[日号])?/;
const rollingDays =
  /(?:最近|过去|近)\s*([1-9]\d{0,2})\s*天|\b(?:last|past) ([1-9]\d{0,2}) days?\b/i;
const relativeDate =
  /前年|去年|今年|上个?月|本月|这个月|上周|这周|本周|前天|昨天|今天|\b(?:(?:last|this) (?:year|month|week)|today|yesterday)\b/i;

function calendarDate(text: string, today: string) {
  const named = englishDate.exec(text);
  const numeric = numericDate.exec(text);
  const monthOnly = chineseMonth.exec(text);
  const absolute = named ?? monthOnly ?? numeric;
  const rolling = rollingDays.exec(text);
  const match = absolute ?? rolling ?? relativeDate.exec(text);
  if (!match) return;
  let [year, month, day] = today.split('-').map(Number);
  let span: number | 'month' | 'year' = 1;
  if (absolute) {
    if (named) {
      year = Number(named[4]);
      month = months.findIndex((name) => name.toLowerCase().startsWith(named[2].toLowerCase())) + 1;
      day = Number(named[1] ?? named[3] ?? 1);
      if (!named[1] && !named[3]) span = 'month';
    } else if (numeric && !monthOnly) {
      year = Number(numeric[1]);
      month = Number(numeric[2] ?? 1);
      day = Number(numeric[3] ?? 1);
      if (!numeric[2]) span = 'year';
      else if (!numeric[3]) span = 'month';
    } else {
      if (/^\d/.test(absolute[1])) year = Number(absolute[1].slice(0, 4));
      else year -= absolute[1] === '前年' ? 2 : absolute[1] === '去年' ? 1 : 0;
      month = /^\d/.test(absolute[2])
        ? Number(absolute[2])
        : '一 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ').indexOf(absolute[2]) + 1;
      day = Number(absolute[3] ?? 1);
      if (!absolute[3]) span = 'month';
    }
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate())
      return;
  } else if (rolling) {
    span = Number(rolling[1] ?? rolling[2]);
    day -= span - 1;
  } else {
    const phrase = match[0].toLowerCase();
    const offset = /前/.test(phrase) ? 2 : /去|上|昨|last|yesterday/.test(phrase) ? 1 : 0;
    if (/年|year/.test(phrase)) {
      year -= offset;
      month = day = 1;
      span = 'year';
    } else if (/月|month/.test(phrase)) {
      month -= offset;
      day = 1;
      span = 'month';
    } else if (/周|week/.test(phrase)) {
      day -= ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7) + offset * 7;
      span = 7;
    } else day -= offset;
  }
  // UTC arithmetic on calendar fields avoids DST shifts in inclusive ranges.
  const iso = (m: number, d: number) =>
    new Date(Date.UTC(year, m - 1, d)).toISOString().slice(0, 10);
  return {
    token: match[0],
    timelineFrom: iso(month, day),
    timelineTo:
      typeof span === 'number'
        ? iso(month, day + span - 1)
        : iso(span === 'month' ? month + 1 : 13, 0),
  };
}

function findName(text: string, names: Iterable<string>, minimumLength = 1) {
  const lower = text.toLowerCase();
  let best = '';
  for (const name of names) {
    if (name.length < minimumLength || name.length <= best.length) continue;
    const start = lower.indexOf(name.toLowerCase());
    if (start < 0) continue;
    if (/^[\p{Script=Latin}\d]/u.test(name) && /[\p{Script=Latin}\d]/u.test(text[start - 1] ?? ''))
      continue;
    if (
      /[\p{Script=Latin}\d]$/u.test(name) &&
      /[\p{Script=Latin}\d]/u.test(text[start + name.length] ?? '')
    )
      continue;
    best = text.slice(start, start + name.length);
  }
  return best;
}

const ratingPattern =
  /(?<!\d)(?:评分|评级|rated?\s*)?(至少|不低于|最多|不超过|at least\s+|at most\s+|>=|<=|≥|≤)?\s*([1-5一二三四五]|\b(?:one|two|three|four|five))\s*(?:星级?|[- ]?stars?\b)\s*(及以上|以上|及以下|以下|or higher|or lower|and up|\+)?/i;
const ratingNumber = /(?:评分|评级|\brating|\brated)\s*(>=|<=|≥|≤|=|:)?\s*([1-5])(?!\d)/i;

export function parseSemanticQuery(
  input: string,
  labels: Iterable<string>,
  people: { personId: string; name: string | null }[],
  today = new Date().toLocaleDateString('sv-SE', { timeZone: libraryTimeZone }),
) {
  const query: SemanticQuery = {};
  let text = input;
  const date = calendarDate(text, today);
  if (date) {
    const { token, ...range } = date;
    Object.assign(query, range);
    text = text.replace(token, ' ');
  }
  const rating = ratingPattern.exec(text) ?? ratingNumber.exec(text);
  if (rating) {
    const digits = ['1', '2', '3', '4', '5'] as const;
    const value = rating[2].toLowerCase();
    const index = /^\d$/.test(value)
      ? Number(value) - 1
      : value.length === 1
        ? '一二三四五'.indexOf(value)
        : ['one', 'two', 'three', 'four', 'five'].indexOf(value);
    query.rating = [digits[index]];
    query.ratingComparison = /至少|不低于|以上|least|higher|and up|>|≥|\+/i.test(rating[0])
      ? 'gte'
      : /最多|不超过|以下|most|lower|<|≤/i.test(rating[0])
        ? 'lte'
        : 'eq';
    text = text.replace(rating[0], ' ');
  }
  const place = findName(text, labels, 2) || explicitPlace(text);
  if (place) {
    query.place = place;
    text = text.replace(place, ' ');
  }
  const ids = new Map<string, string | null>();
  for (const person of people) {
    const name = person.name?.trim().toLowerCase();
    if (name) ids.set(name, ids.has(name) ? null : person.personId);
  }
  while ((query.personIds?.length ?? 0) < 100) {
    const name = findName(text, ids.keys());
    if (!name) break;
    const id = ids.get(name.toLowerCase());
    if (!ids.delete(name.toLowerCase())) break;
    if (!id) continue;
    (query.personIds ??= []).push(id);
    text = text.replaceAll(name, ' ');
  }
  if (!Object.keys(query).length) return { q: input };
  const q = text
    .replace(/\b(?:photos?|pictures?|images?)(?: of)?\b/gi, ' ')
    .replace(/(?:拍摄?|摄)?的?照片|相片|图片|拍摄?的|在(?=\s)|(?<=\s)的/g, ' ')
    .replace(/^[\s,，的和与]+|[\s,，的和与]+$/g, '')
    .replace(
      /^(?:(?:in|on|at|of|with|and|from|taken|shot)(?:\s+|$))+|(?:\s+(?:in|on|at|of|with|and|from|taken|shot))+$/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (q) query.q = q;
  return query;
}

// A missing boundary must not widen explicit location searches. A scene
// description following 在, on the other hand, isn't necessarily a place.
function explicitPlace(text: string) {
  const chinese = /在\s*([\p{Script=Han}]{2,8}?)(?=拍|摄|的|旅行|游玩|\s|$)/u.exec(text)?.[1];
  if (
    chinese &&
    !/(?:[里上中下旁边内外前后]|海滩|沙滩|草地|公园|花园|森林|山顶|学校|家中|街头|玩耍|奔跑|散步|游泳)$/.test(
      chinese,
    )
  ) {
    return chinese;
  }
  return /\b(?:[Ii]n|[Aa]t)\s+([A-Z][\p{Script=Latin}'-]+(?: [A-Z][\p{Script=Latin}'-]+)*)/u.exec(
    text,
  )?.[1];
}
