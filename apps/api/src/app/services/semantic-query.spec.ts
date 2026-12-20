import { expect, it, vi } from 'vitest';

import { parseSemanticQuery } from './semantic-query.ts';

vi.mock('@day-r/db', () => ({ libraryTimeZone: 'Asia/Shanghai' }));

const people = [
  { name: 'Alice', personId: 'person01' },
  { name: '小明', personId: 'person02' },
];
const parse = (input: string) =>
  parseSemanticQuery(input, ['合肥', '合肥市', 'Hefei', 'New York'], people, '2026-01-01');
const lastYear = { timelineFrom: '2025-01-01', timelineTo: '2025-12-31' };

it('uses the library calendar year rather than UTC at midnight', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2025-12-31T16:01:00Z'));
    expect(parseSemanticQuery('去年', [], [])).toEqual(lastYear);
  } finally {
    vi.useRealTimers();
  }
});

it('splits visual terms from hard constraints without leaving photo boilerplate', () => {
  expect(parse('去年在合肥拍的狗狗照片')).toEqual({ ...lastYear, place: '合肥', q: '狗狗' });
  expect(parse('去年在合肥的照片')).toEqual({ ...lastYear, place: '合肥' });
  expect(parse('合肥市')).toEqual({ place: '合肥市' });
  expect(parse('photos of dogs in New York last year')).toEqual({
    ...lastYear,
    place: 'New York',
    q: 'dogs',
  });
  expect(parse('photos taken in Hefei last year')).toEqual({ ...lastYear, place: 'Hefei' });
  expect(parse('去年小明的四星以上照片')).toEqual({
    ...lastYear,
    personIds: ['person02'],
    rating: ['4'],
    ratingComparison: 'gte',
  });
  expect(parse('5-star photos of Alice in Hefei')).toEqual({
    place: 'Hefei',
    personIds: ['person01'],
    rating: ['5'],
    ratingComparison: 'eq',
  });
});

it('respects calendar boundaries, ISO dates and month names', () => {
  for (const term of [
    '上个月',
    '去年十二月',
    'last month',
    '2025年12月',
    'December 2025',
    '2025-12',
  ]) {
    expect(parse(term)).toEqual({ timelineFrom: '2025-12-01', timelineTo: '2025-12-31' });
  }
  for (const term of ['2024年2月29日', '2024-02-29', 'February 29, 2024', '29 Feb 2024']) {
    expect(parse(term)).toEqual({ timelineFrom: '2024-02-29', timelineTo: '2024-02-29' });
  }
  expect(parse('yesterday')).toEqual({ timelineFrom: '2025-12-31', timelineTo: '2025-12-31' });
  expect(parse('本周')).toEqual({ timelineFrom: '2025-12-29', timelineTo: '2026-01-04' });
  for (const term of ['最近7天', 'past 7 days']) {
    expect(parse(term)).toEqual({ timelineFrom: '2025-12-26', timelineTo: '2026-01-01' });
  }
  expect(parse('2025-02-29')).toEqual({ q: '2025-02-29' });
});

it('translates star comparisons to one threshold, not a visual keyword', () => {
  expect(parse('at most three stars')).toEqual({ rating: ['3'], ratingComparison: 'lte' });
  expect(parse('评分>=4的狗狗照片')).toEqual({ rating: ['4'], ratingComparison: 'gte', q: '狗狗' });
  expect(parse('15 stars')).toEqual({ q: '15 stars' });
});

it('does not silently discard unsupported places, ambiguous people, or ordinary visual phrases', () => {
  expect(parseSemanticQuery('在合肥拍的狗狗照片', [], [])).toEqual({ place: '合肥', q: '狗狗' });
  expect(parse('dogs in Atlantis')).toEqual({ place: 'Atlantis', q: 'dogs' });
  expect(parse('a dog in the snow')).toEqual({ q: 'a dog in the snow' });
  expect(
    parseSemanticQuery('Alice', [], [...people, { name: 'Alice', personId: 'person03' }]),
  ).toEqual({ q: 'Alice' });
});

it.each(['在海边的狗狗', '在草地上玩耍的狗狗', '在公园里拍的狗狗', '黑猫在森林里'])(
  'keeps scene descriptions visual and ignores single-character place fragments: %s',
  (q) => expect(parseSemanticQuery(q, ['海', '草', '上', '公', '林'], [])).toEqual({ q }),
);
