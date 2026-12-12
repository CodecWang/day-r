import { describe, expect, it } from 'vitest';
import {
  albumCreateBodySchema,
  albumPhotosBodySchema,
  albumPhotosPatchBodySchema,
  albumUpdateBodySchema,
  photoListQuerySchema,
  photoTimelineQuerySchema,
  settingsUpdateBodySchema,
  storagePathContains,
  thumbnailQuerySchema,
} from '../index.js';

describe('request DTOs', () => {
  it('validates the same filter ranges for paginated photos and timeline queries', () => {
    const filters = {
      birthFrom: '2026-01-01', birthTo: '2026-01-01',
      isoMin: '100', isoMax: '800', cameraMake: 'Canon',
      orientation: ['portrait', 'landscape', 'portrait'], cameraModel: ['EOS', 'Z 6'],
    };
    for (const schema of [photoListQuerySchema, photoTimelineQuerySchema]) {
      expect(schema.parse(filters)).toMatchObject({
        ...filters, cameraMake: ['Canon'], isoMin: 100, isoMax: 800,
        orientation: ['landscape', 'portrait'],
      });
      for (const invalid of [
        { birthFrom: '2026-02-30' }, { addedFrom: '2026-02-01', addedTo: '2026-01-01' },
        { modifiedTo: 'yesterday' }, { isoMin: 800, isoMax: 100 }, { isoMin: '' },
        { isoMax: '32768' }, { exif: 'false' }, { orientation: 'panorama' },
        { cameraModel: '' }, { cameraMake: ['Canon', 'x'.repeat(51)] }, { orientation: ['portrait', 'panorama'] },
        { gps: 'yes' }, { shotTime: 'yes' }, { inAlbum: 'yes' }, { filePath: '/photos' },
      ]) expect(schema.safeParse(invalid).success).toBe(false);
    }
  });
  it('accepts versioned four-tier URLs while rejecting unsupported preview parameters', () => {
    expect(thumbnailQuerySchema.parse({ type: 'xl', v: '0123456789abcdef' })).toEqual({
      type: 'xl', v: '0123456789abcdef',
    });
    expect(thumbnailQuerySchema.safeParse({ type: '4k' }).success).toBe(false);
    expect(thumbnailQuerySchema.safeParse({ type: 'sm', retry: '1' }).success).toBe(false);
  });
  it('coerces pagination and supplies sorting defaults', () => {
    expect(photoListQuerySchema.parse({ skip: '10', take: '100' })).toEqual({
      skip: 10,
      take: 100,
      timeline: 'none',
      orderBy: 'birthTime',
      order: 'desc',
    });
  });

  describe('normalized host-path relationships', () => {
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
    expect(albumPhotosPatchBodySchema.safeParse({
      addPhotoIds: ids.slice(0, 500), removePhotoIds: ids.slice(500, 1000),
    }).success).toBe(true);
    expect(albumPhotosPatchBodySchema.safeParse({
      addPhotoIds: ids.slice(0, 500), removePhotoIds: ids.slice(500),
    }).success).toBe(false);
    for (const body of [
      { addPhotoIds: [], removePhotoIds: [] },
      { addPhotoIds: ['photo001'], removePhotoIds: ['photo001'] },
      { addPhotoIds: ['photo001', 'photo001'], removePhotoIds: [] },
      { addPhotoIds: [], removePhotoIds: ['invalid'] },
    ]) expect(albumPhotosPatchBodySchema.safeParse(body).success).toBe(false);
  });

  it('accepts JSON settings and rejects empty batches or oversized keys', () => {
    const settings = { photoDirs: ['/photos'], nested: { enabled: true }, optional: null };
    expect(settingsUpdateBodySchema.parse(settings)).toEqual(settings);
    expect(settingsUpdateBodySchema.safeParse({}).success).toBe(false);
    expect(settingsUpdateBodySchema.safeParse({ ['x'.repeat(33)]: true }).success).toBe(false);
  });
});
