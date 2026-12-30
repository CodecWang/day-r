import { describe, expect, it } from 'vitest';

import {
  albumCreateBodySchema,
  albumPhotosBodySchema,
  albumPhotosPatchBodySchema,
  albumUpdateBodySchema,
  mapQuerySchema,
  photoListQuerySchema,
  photoTimelineQuerySchema,
  contentSourcesUpdateSchema,
  storageLabels,
  storagePathContains,
  thumbnailQuerySchema,
  photoAttributesBodySchema,
  photoAttributesBatchBodySchema,
  tagWriteBodySchema,
  tagListQuerySchema,
} from '../index.js';

describe('request DTOs', () => {
  it('accepts bounded selected-tag exclusions for recommendations', () => {
    expect(tagListQuerySchema.parse({ excludeTagIds: 'tag00001', take: '5' })).toEqual({
      excludeTagIds: ['tag00001'],
      skip: 0,
      take: 5,
    });

    expect(
      tagListQuerySchema.parse({ excludeTagIds: ['tag00001', 'tag00002'] }).excludeTagIds,
    ).toEqual(['tag00001', 'tag00002']);
    for (const excludeTagIds of ['invalid', [], Array(101).fill('tag00001')]) {
      expect(tagListQuerySchema.safeParse({ excludeTagIds }).success).toBe(false);
    }
  });

  it('validates exact tag-name lookups with the shared tag-name rules', () => {
    expect(tagListQuerySchema.parse({ tagNames: [' Cafe\u0301 ', 'TRAVEL'] }).tagNames).toEqual([
      'Café',
      'TRAVEL',
    ]);
    for (const tagNames of ['', ' ', [], Array(101).fill('Travel'), ['x'.repeat(65)]]) {
      expect(tagListQuerySchema.safeParse({ tagNames }).success).toBe(false);
    }
  });

  it('distinguishes omitted attributes, explicit clearing and bounded incremental tag changes', () => {
    expect(photoAttributesBodySchema.parse({ rating: null })).toEqual({ rating: null });
    expect(photoAttributesBodySchema.parse({ rating: 1 }).rating).toBe(1);
    expect(photoAttributesBodySchema.parse({ rating: 5 }).rating).toBe(5);
    expect(photoAttributesBodySchema.parse({ tags: { operation: 'clear' } })).toEqual({
      tags: { operation: 'clear' },
    });
    expect(
      photoAttributesBodySchema.parse({
        tags: { operation: 'replace', tagIds: ['tag00002', 'tag00001', 'tag00002'] },
      }),
    ).toEqual({ tags: { operation: 'replace', tagIds: ['tag00001', 'tag00002'] } });
    for (const body of [
      {},
      { rating: 0 },
      { rating: 6 },
      { rating: 1.5 },
      { rating: '5' },
      { tags: { operation: 'replace', tagIds: [] } },
      { tags: { operation: 'add', tagIds: [] } },
      { tags: { operation: 'clear', tagIds: ['tag00001'] } },
      { tags: { operation: 'add', tagIds: Array(101).fill('tag00001') } },
    ])
      expect(photoAttributesBodySchema.safeParse(body).success).toBe(false);
    expect(
      photoAttributesBatchBodySchema.safeParse({
        photoIds: Array(1001).fill('photo001'),
        rating: 1,
      }).success,
    ).toBe(false);
    expect(
      photoAttributesBatchBodySchema.parse({ photoIds: ['photo001', 'photo001'], rating: 1 })
        .photoIds,
    ).toEqual(['photo001']);
  });

  it('accepts only explicit favorite flags on lists, timelines and maps', () => {
    for (const schema of [photoListQuerySchema, photoTimelineQuerySchema, mapQuerySchema]) {
      for (const favorite of ['true', 'false'])
        expect(schema.parse({ favorite })).toMatchObject({ favorite });
      for (const favorite of ['all', '', false, ['true', 'false']])
        expect(schema.safeParse({ favorite }).success).toBe(false);
    }
  });

  it('validates rating, tag modes and mutually exclusive untagged filtering for every photo query', () => {
    for (const schema of [photoListQuerySchema, photoTimelineQuerySchema]) {
      expect(
        schema.parse({ rating: ['5', 'unrated', '5'], tagIds: 'tag00001', tagMatch: 'all' }),
      ).toMatchObject({
        rating: ['5', 'unrated'],
        tagIds: ['tag00001'],
        tagMatch: 'all',
      });
      expect(schema.parse({ untagged: 'true' })).toMatchObject({ untagged: 'true' });
      for (const invalid of [
        { rating: '0' },
        { rating: '6' },
        { untagged: 'false' },
        { tagMatch: 'all' },
        { tagIds: 'invalid' },
        { untagged: 'true', tagIds: 'tag00001' },
      ])
        expect(schema.safeParse(invalid).success).toBe(false);
    }
    expect(tagWriteBodySchema.parse({ name: '  Cafe\u0301  ' })).toEqual({ name: 'Café' });
    expect(tagWriteBodySchema.safeParse({ name: '   ' }).success).toBe(false);
  });
  it('validates the same filter ranges for paginated photos and timeline queries', () => {
    const filters = {
      timelineFrom: '2026-01-01',
      timelineTo: '2026-01-01',
      isoMin: '100',
      isoMax: '800',
      exposureTimeMin: '1/1000',
      exposureTimeMax: '0.008',
      fNumberMin: '2.8',
      fNumberMax: '8',
      cameraMake: 'Canon',
      orientation: ['portrait', 'landscape', 'portrait'],
      cameraModel: ['EOS', 'Z 6'],
    };
    for (const schema of [photoListQuerySchema, photoTimelineQuerySchema]) {
      expect(schema.parse(filters)).toMatchObject({
        ...filters,
        cameraMake: ['Canon'],
        isoMin: 100,
        isoMax: 800,
        exposureTimeMin: 0.001,
        exposureTimeMax: 0.008,
        fNumberMin: 2.8,
        fNumberMax: 8,
        orientation: ['landscape', 'portrait'],
      });
      for (const invalid of [
        { timelineFrom: '2026-02-30' },
        { addedFrom: '2026-02-01', addedTo: '2026-01-01' },
        { modifiedTo: 'yesterday' },
        { isoMin: 800, isoMax: 100 },
        { isoMin: '' },
        { isoMax: '32768' },
        { exposureTimeMin: '1/125', exposureTimeMax: '1/1000' },
        { exposureTimeMin: '1/0' },
        { exposureTimeMin: '1/' },
        { exposureTimeMin: '0' },
        { exposureTimeMax: 'Infinity' },
        { fNumberMin: '-2.8' },
        { fNumberMin: '8', fNumberMax: '2.8' },
        { exif: 'false' },
        { orientation: 'panorama' },
        { cameraModel: '' },
        { cameraMake: ['Canon', 'x'.repeat(51)] },
        { orientation: ['portrait', 'panorama'] },
        { gps: 'yes' },
        { shotTime: 'yes' },
        { inAlbum: 'yes' },
        { filePath: '/photos' },
      ])
        expect(schema.safeParse(invalid).success).toBe(false);
    }
  });
  it('accepts versioned four-tier URLs while rejecting unsupported preview parameters', () => {
    expect(thumbnailQuerySchema.parse({ type: 'xl', v: '0123456789abcdef' })).toEqual({
      type: 'xl',
      v: '0123456789abcdef',
    });
    expect(thumbnailQuerySchema.safeParse({ type: '4k' }).success).toBe(false);
    expect(thumbnailQuerySchema.safeParse({ type: 'sm', retry: '1' }).success).toBe(false);
  });
  it('coerces pagination and supplies sorting defaults', () => {
    expect(photoListQuerySchema.parse({ skip: '10', take: '100' })).toEqual({
      skip: 10,
      take: 100,
      timeline: 'none',
      orderBy: 'timelineAt',
      order: 'desc',
    });
  });

  describe('normalized host-path relationships', () => {
    it('uses only enough ancestors to distinguish matching folder names', () => {
      expect(
        storageLabels([
          '/mnt/camera/2026',
          '/mnt/phone/2026',
          '/backup/phone/2026',
          '/photos/a\\b/',
        ]),
      ).toEqual(['camera › 2026', 'mnt › phone › 2026', 'backup › phone › 2026', 'a\\b']);
      expect(storageLabels(['C:\\Photos', 'D:/Photos', '\\\\NAS\\Share\\Photos', '/'])).toEqual([
        'C: › Photos',
        'D: › Photos',
        'Share › Photos',
        '/',
      ]);
    });
    it.each([
      ['/photos', '/photos', true],
      ['/photos/', '/photos/school/', true],
      ['/photos', '/photos-other', false],
      ['/photos/school', '/photos', false],
      ['/', '/photos/school', true],
      ['/Photos', '/photos/school', false],
      ['/photos/a\\b', '/photos/a\\b/child', true],
      ['/photos/a', '/photos/a\\b', false],
      ['C:\\Photos\\', 'c:/photos/school', true],
      ['C:\\Photos', 'c:\\photos-other', false],
      ['\\\\NAS\\Share\\Photos', '\\\\nas\\share\\photos\\school', true],
    ] as const)('compares %s and %s using directory boundaries', (parent, path, expected) => {
      expect(storagePathContains(parent, path)).toBe(expected);
    });
  });

  it.each([{ take: '101' }, { take: '0' }, { skip: '-1' }, { take: '1.5' }, { orderBy: 'hash' }])(
    'rejects invalid photo query %j',
    (query) => {
      expect(photoListQuerySchema.safeParse(query).success).toBe(false);
    },
  );

  it.each([
    { endDate: '2020-02-29' },
    { startDate: '2020-03-01', endDate: '2020-02-29' },
    { startDate: '2019-02-29' },
  ])('rejects invalid album dates %j', (dates) => {
    expect(albumCreateBodySchema.safeParse({ title: 'Trip', ...dates }).success).toBe(false);
    expect(albumUpdateBodySchema.safeParse(dates).success).toBe(false);
  });

  it('trims titles and rejects empty updates or unexpected fields', () => {
    expect(albumCreateBodySchema.parse({ title: '  Travel  ' })).toEqual({ title: 'Travel' });
    expect(albumCreateBodySchema.safeParse({ title: '  ' }).success).toBe(false);
    expect(albumUpdateBodySchema.safeParse({}).success).toBe(false);
    expect(albumUpdateBodySchema.safeParse({ pinned: false }).success).toBe(true);
    expect(albumUpdateBodySchema.safeParse({ coverId: 'photo001' }).success).toBe(false);
  });

  it('enforces ID and batch size limits', () => {
    expect(albumPhotosBodySchema.safeParse({ photoIds: [] }).success).toBe(false);
    expect(albumPhotosBodySchema.safeParse({ photoIds: ['invalid'] }).success).toBe(false);
    expect(
      albumPhotosBodySchema.safeParse({ photoIds: Array(1000).fill('photo001') }).success,
    ).toBe(true);
    expect(
      albumPhotosBodySchema.safeParse({ photoIds: Array(1001).fill('photo001') }).success,
    ).toBe(false);
  });

  it('bounds membership changes by their combined distinct additions and removals', () => {
    const ids = Array.from({ length: 1001 }, (_, index) => `p${String(index).padStart(7, '0')}`);
    expect(
      albumPhotosPatchBodySchema.safeParse({
        addPhotoIds: ids.slice(0, 500),
        removePhotoIds: ids.slice(500, 1000),
      }).success,
    ).toBe(true);
    expect(
      albumPhotosPatchBodySchema.safeParse({
        addPhotoIds: ids.slice(0, 500),
        removePhotoIds: ids.slice(500),
      }).success,
    ).toBe(false);
    for (const body of [
      { addPhotoIds: [], removePhotoIds: [] },
      { addPhotoIds: ['photo001'], removePhotoIds: ['photo001'] },
      { addPhotoIds: ['photo001', 'photo001'], removePhotoIds: [] },
      { addPhotoIds: [], removePhotoIds: ['invalid'] },
    ])
      expect(albumPhotosPatchBodySchema.safeParse(body).success).toBe(false);
  });

  it('requires a source snapshot and complete identity pairs for existing sources', () => {
    const source = { path: '/photos', enabled: true, exclusions: [] };
    const version = { id: 1, revision: 2 };
    const update = { sources: [{ ...source, ...version }], sourceVersions: [version] };
    expect(contentSourcesUpdateSchema.parse(update)).toEqual(update);
    expect(contentSourcesUpdateSchema.safeParse({ sources: [] }).success).toBe(false);
    expect(
      contentSourcesUpdateSchema.safeParse({ ...update, sources: [{ ...source, id: 1 }] }).success,
    ).toBe(false);
    expect(
      contentSourcesUpdateSchema.safeParse({
        ...update,
        sources: [{ ...source, ...version, lastScannedAt: null }],
      }).success,
    ).toBe(false);
  });
});
