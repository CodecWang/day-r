import { describe, expect, it } from 'vitest';

import type { MemberScope } from '@day-r/db';

import { permitted } from './permissions.ts';

const viewer: MemberScope = { userId: 1, libraryId: 2, role: 'VIEWER', systemAdmin: false };
const editor: MemberScope = { ...viewer, role: 'EDITOR' };
const owner: MemberScope = { ...viewer, role: 'OWNER' };
const admin = { ...owner, systemAdmin: true };

describe('library permissions', () => {
  it('requires both administrator and owner for an outbound RN50 download', () => {
    const download = { action: 'download' };
    for (const member of [viewer, editor, owner, { ...editor, systemAdmin: true }]) {
      expect(permitted(member, 'PATCH', '/api/v1/semantic', download)).toBe(false);
    }
    expect(permitted(admin, 'PATCH', '/api/v1/semantic', download)).toBe(true);
    expect(permitted(owner, 'PATCH', '/api/v1/semantic', { action: 'enable' })).toBe(true);
  });
  it('separates shared trash access, purge, and physical file permissions', () => {
    const managedPath = '/storage/.dayr-private/library';
    for (const member of [
      viewer,
      editor,
      owner,
      admin,
      { ...owner, managedPath },
      { ...editor, managedPath },
      { ...editor, systemAdmin: true, managedPath },
    ]) {
      const edit = member.role !== 'VIEWER';
      const own = member.role === 'OWNER';
      const disk = own && (member.systemAdmin || !!member.managedPath);
      expect(permitted(member, 'HEAD', '/api/v1/trash/photos', undefined)).toBe(edit);
      expect(permitted(member, 'GET', '/api/v1/trash/photos/count', undefined)).toBe(edit);
      for (const method of ['GET', 'HEAD']) {
        expect(
          permitted(member, method, '/api/v1/photos/:photoId/thumbnails/trash', undefined),
        ).toBe(edit);
      }
      expect(permitted(member, 'POST', '/api/v1/trash/photos/restore', {})).toBe(edit);
      expect(permitted(member, 'GET', '/api/v1/deletions', undefined)).toBe(disk);
      expect(permitted(member, 'GET', '/api/v1/deletions/:taskId', undefined)).toBe(disk);
      for (const route of ['summary', 'resources', 'duplicates'])
        for (const method of ['GET', 'HEAD'])
          expect(permitted(member, method, `/api/v1/storage/${route}`, undefined)).toBe(
            own && member.systemAdmin,
          );
      for (const route of [
        'trash/photos/empty-preview',
        'trash/photos/empty',
        'trash/photos/purge-preview',
        'trash/photos/purge',
        'deletions/retry',
        'photos/delete-copies',
        'trash/photos/deletion-preview',
      ])
        expect(permitted(member, 'POST', `/api/v1/${route}`, {})).toBe(disk);
    }
  });
  it('lets viewers read media and progress and change only personal fields', () => {
    expect(permitted(viewer, 'GET', '/api/v1/photos/:photoId/thumbnails', undefined)).toBe(true);
    expect(permitted(viewer, 'GET', '/api/v1/photos/tasks/events', undefined)).toBe(true);
    const album = '/api/v1/albums/:albumId';
    expect(permitted(viewer, 'PUT', album, { pinned: false })).toBe(true);
    expect(permitted(viewer, 'PUT', album, { pinned: true, featured: true })).toBe(false);
  });

  it.each([
    ['/api/v1/photos/:photoId/attributes', {}],
    ['/api/v1/photos/attributes', { photoIds: ['photo001'] }],
  ] as const)('checks the entire attribute patch for %s', (route, target) => {
    const tags = { operation: 'clear' };
    expect(permitted(viewer, 'PATCH', route, { ...target, rating: null })).toBe(true);
    expect(permitted(viewer, 'PATCH', route, { ...target, favorite: false })).toBe(true);
    expect(permitted(viewer, 'PATCH', route, { ...target, favorite: true, rating: 2 })).toBe(true);
    expect(permitted(viewer, 'PATCH', route, { ...target, favorite: true, tags })).toBe(false);
    expect(permitted(viewer, 'PATCH', route, { ...target, favorite: true, userId: 9 })).toBe(false);
    expect(permitted(viewer, 'PATCH', route, { ...target, tags })).toBe(false);
    expect(permitted(viewer, 'PATCH', route, { ...target, rating: 4, tags })).toBe(false);
    expect(permitted(editor, 'PATCH', route, { ...target, rating: 4, tags })).toBe(true);
  });

  it.each([
    ['POST', '/api/v1/photos/upload'],
    ['POST', '/api/v1/photos/upload/preflight'],
    ['DELETE', '/api/v1/photos/'],
    ['POST', '/api/v1/albums'],
    ['PATCH', '/api/v1/albums/:albumId/photos'],
    ['PATCH', '/api/v1/tags/:tagId'],
    ['POST', '/api/v1/people/:personId'],
  ])('requires editing privileges for %s %s even for admins', (method, route) => {
    expect(permitted({ ...viewer, systemAdmin: true }, method, route, {})).toBe(false);
    expect(permitted(editor, method, route, {})).toBe(true);
  });

  it.each(['GET', 'HEAD'])('protects storage and upload destinations on %s', (method) => {
    for (const path of ['/api/v1/storage/roots', '/api/v1/storage/directories']) {
      expect(permitted(viewer, method, path, undefined)).toBe(false);
      expect(permitted(editor, method, path, undefined)).toBe(true);
      expect(permitted(owner, method, path, undefined)).toBe(true);
      expect(permitted(admin, method, path, undefined)).toBe(true);
    }
    const sources = '/api/v1/content-sources/';
    expect(permitted(viewer, method, sources, undefined)).toBe(false);
    expect(permitted(editor, method, sources, undefined)).toBe(true);
  });

  it('allows editors to create directories but reserves source allocation for administrators', () => {
    for (const member of [viewer, { ...viewer, systemAdmin: true }, editor, owner, admin]) {
      const edit = member.role !== 'VIEWER';
      expect(permitted(member, 'POST', '/api/v1/storage/directories', {})).toBe(edit);
      expect(permitted(member, 'PUT', '/api/v1/content-sources/', {})).toBe(
        edit && member.systemAdmin,
      );
    }
  });

  it.each(['scan', 'metadata-refresh', 'preview'])('requires ownership for %s', (task) => {
    const route = `/api/v1/photos/${task}`;
    expect(permitted(editor, 'POST', route, undefined)).toBe(false);
    expect(permitted(owner, 'POST', route, undefined)).toBe(true);
  });

  it('requires ownership for face configuration and admin rights for model changes', () => {
    const route = '/api/v1/people/settings';
    const enable = { action: 'enable', model: 'standard', download: false };
    expect(permitted(editor, 'POST', route, enable)).toBe(false);
    expect(permitted(owner, 'POST', route, enable)).toBe(true);
    for (const action of [{ ...enable, download: true }, { action: 'uninstall' }]) {
      expect(permitted(owner, 'POST', route, action)).toBe(false);
      expect(permitted(admin, 'POST', route, action)).toBe(true);
    }
  });

  it('denies unrecognized mutations even for administrator owners', () => {
    expect(permitted(admin, 'POST', '/api/v1/photos/new-task', {})).toBe(false);
    expect(permitted(admin, 'DELETE', '/api/v1/content-sources', {})).toBe(false);
    expect(permitted(admin, 'POST', '/api/v1/people/settings', { action: 'new' })).toBe(false);
  });
});
