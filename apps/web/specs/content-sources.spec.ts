import { expect, it } from 'vitest';

import { canIgnoreDirectory, fileLocations, relativeDirectory } from '../src/lib/content-sources';

it('limits exclusions to distinct subtrees and stores relative slash paths', () => {
  for (const path of [
    '/pics',
    '/pics2',
    '/pics/../x',
    '/pics/./x',
    '/pics/temp',
    '/pics/temp/x',
    '/pics/old',
  ]) {
    expect(canIgnoreDirectory('/pics', path, ['temp', 'old/x'])).toBe(false);
  }
  expect(canIgnoreDirectory('/pics', '/pics/temp-backup', ['temp'])).toBe(true);
  expect(relativeDirectory('/', '/a/b')).toBe('a/b');
  expect(relativeDirectory('D:\\Photos', 'd:\\photos\\a\\b')).toBe('a/b');
  expect(canIgnoreDirectory('D:\\Photos', 'D:\\Photos\\A\\b', ['a'])).toBe(false);
});

it('groups duplicate and deletion paths under the displayed source', () => {
  const path = '/volume1/family/trip/image.jpg';
  expect(
    fileLocations([{ path }], [{ path: '/photos', displayPath: '/volume1/family' }]).get(path),
  ).toEqual({ name: 'image.jpg', directory: '/trip', sourceLabel: 'family', fullPath: path });
});

it('distinguishes historical folders and keeps original Windows paths for copying', () => {
  const paths = ['/old/phone/2026/x.jpg', '/old/camera/2026/x.jpg', 'd:/Photos/trip/image.jpg'];
  const locations = fileLocations(
    paths.map((path) => ({ path })),
    [{ path: 'D:\\Photos' }],
  );
  expect(locations.get(paths[0])?.sourceLabel).toBe('phone › 2026');
  expect(locations.get(paths[1])?.sourceLabel).toBe('camera › 2026');
  expect(locations.get(paths[2])).toEqual({
    name: 'image.jpg',
    directory: '/trip',
    sourceLabel: 'Photos',
    fullPath: paths[2],
  });
});
