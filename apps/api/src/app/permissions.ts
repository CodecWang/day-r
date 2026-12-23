import type { MemberScope } from '@day-r/db';

// Fastify route templates, not client-supplied URLs. Viewer checks still apply.
const demoReads = new Set([
  '/health',
  '/api/v1/auth/session',
  '/api/v1/photos',
  '/api/v1/photos/:photoId',
  '/api/v1/photos/:photoId/thumbnails',
  '/api/v1/photos/filter-options',
  '/api/v1/photos/timeline',
  '/api/v1/photos/search-suggestions',
  '/api/v1/photos/tasks',
  '/api/v1/photos/tasks/:taskId',
  '/api/v1/photos/tasks/activity',
  '/api/v1/photos/tasks/events',
  '/api/v1/libraries',
  '/api/v1/albums',
  '/api/v1/albums/:albumId',
  '/api/v1/albums/:albumId/photo-picker',
  '/api/v1/albums/:albumId/capture-range',
  '/api/v1/albums/:albumId/photos',
  '/api/v1/albums/:albumId/photos/filter-options',
  '/api/v1/albums/:albumId/photos/timeline',
  '/api/v1/shared',
  '/api/v1/people',
  '/api/v1/people/settings',
  '/api/v1/people/:personId/faces',
  '/api/v1/tags',
  '/api/v1/semantic',
  '/api/v1/semantic/parse',
  '/api/v1/map/source',
  '/api/v1/map/points',
  '/api/v1/map/tiles/:sha256/:z/:x/:y',
]);

const demoPersonalWrites = new Set([
  'POST /api/v1/tags',
  'PATCH /api/v1/tags/:tagId',
  'DELETE /api/v1/tags/:tagId',
  'POST /api/v1/albums',
  'DELETE /api/v1/albums',
  'PUT /api/v1/albums/:albumId',
  'PUT /api/v1/albums/:albumId/cover',
  'POST /api/v1/albums/:albumId/photos',
  'PATCH /api/v1/albums/:albumId/photos',
  'DELETE /api/v1/albums/:albumId/photos',
]);

export function demoRoute(method: string, route?: string) {
  const path = route?.replace(/\/$/, '');
  if (!path) return false;
  if (method === 'GET' || method === 'HEAD') return demoReads.has(path);
  if (demoPersonalWrites.has(`${method} ${path}`)) return true;
  if (method === 'POST') return path === '/api/v1/auth/demo' || path === '/api/v1/auth/logout';
  if (method === 'PATCH')
    return path === '/api/v1/photos/:photoId/attributes' || path === '/api/v1/photos/attributes';
  return false;
}

function hasOnly(body: unknown, ...fields: string[]): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    Object.keys(body).length === fields.length &&
    fields.every((field) => Object.hasOwn(body, field))
  );
}

function personalAttributes(body: unknown, ...required: string[]) {
  return (
    hasOnly(body, ...required, 'rating') ||
    hasOnly(body, ...required, 'favorite') ||
    hasOnly(body, ...required, 'rating', 'favorite')
  );
}

export function permitted(
  member: MemberScope,
  method: string,
  route: string,
  body: unknown,
): boolean {
  const owner = member.role === 'OWNER';
  const canDeleteFiles = owner && (member.systemAdmin || !!member.managedPath);
  const editor = owner || member.role === 'EDITOR';
  const path = route.replace(/\/$/, '');
  // Album and tag writes are scoped to the guest's own rows by the database layer.
  if (member.demo && demoPersonalWrites.has(`${method} ${path}`)) return true;
  if (
    path === '/api/v1/map/packages' ||
    path === '/api/v1/map/packages/progress' ||
    path === '/api/v1/map/import'
  )
    return member.systemAdmin && owner;

  if (method === 'GET' || method === 'HEAD') {
    if (path === '/api/v1/libraries/members') return owner;
    if (path === '/api/v1/libraries/deletion-preview') return owner && member.libraryId !== 1;
    if (path === '/api/v1/albums/:albumId/shares') return owner;
    if (path === '/api/v1/people/settings/clear-preview') return owner;
    if (path === '/api/v1/photos/:photoId/thumbnails/trash') return editor;
    if (path === '/api/v1/trash/photos' || path === '/api/v1/trash/photos/count') return editor;
    if (path === '/api/v1/deletions' || path === '/api/v1/deletions/:taskId') return canDeleteFiles;
    if (
      path === '/api/v1/storage/duplicates' ||
      path === '/api/v1/storage/resources' ||
      path === '/api/v1/storage/summary'
    )
      return owner && member.systemAdmin;
    if (path === '/api/v1/storage/roots' || path === '/api/v1/storage/directories')
      return editor || member.systemAdmin;
    if (path.startsWith('/api/v1/storage/')) return member.systemAdmin;
    if (path === '/api/v1/content-sources') return editor || member.systemAdmin;
    return true;
  }

  switch (`${method} ${path}`) {
    case 'PATCH /api/v1/libraries/current':
      return owner;
    case 'DELETE /api/v1/libraries/current':
    case 'POST /api/v1/libraries/transfer':
      return owner && member.libraryId !== 1;
    case 'POST /api/v1/libraries/leave':
      return !owner;
    case 'PUT /api/v1/storage/locations':
      return member.systemAdmin;
    case 'POST /api/v1/albums/:albumId/shares':
    case 'DELETE /api/v1/albums/:albumId/shares/:shareId':
      return owner;
    case 'POST /api/v1/libraries/invitations':
    case 'DELETE /api/v1/libraries/invitations/:id':
    case 'PATCH /api/v1/libraries/members/:userId':
    case 'DELETE /api/v1/libraries/members/:userId':
      return owner;
    case 'PATCH /api/v1/semantic':
      return (
        owner &&
        !!body &&
        typeof body === 'object' &&
        'action' in body &&
        (body.action !== 'download' || member.systemAdmin)
      );
    case 'POST /api/v1/downloads':
      return true;
    case 'POST /api/v1/trash/photos/restore':
      return editor;
    case 'POST /api/v1/trash/photos/empty-preview':
    case 'POST /api/v1/trash/photos/empty':
    case 'POST /api/v1/trash/photos/purge-preview':
    case 'POST /api/v1/trash/photos/purge':
    case 'POST /api/v1/trash/photos/deletion-preview':
    case 'POST /api/v1/photos/delete-copies':
    case 'POST /api/v1/deletions/retry':
      return canDeleteFiles;
    case 'POST /api/v1/storage/directories':
      return editor;
    case 'PUT /api/v1/content-sources':
      return editor && member.systemAdmin;
    case 'POST /api/v1/photos/scan':
    case 'POST /api/v1/photos/metadata-refresh':
    case 'POST /api/v1/photos/preview':
      return owner;
    case 'POST /api/v1/people/settings':
      if (!owner || !body || typeof body !== 'object' || !('action' in body)) return false;
      switch (body.action) {
        case 'enable':
          return 'download' in body && (body.download === false || member.systemAdmin);
        case 'uninstall':
          return member.systemAdmin;
        case 'disable':
        case 'clear':
        case 'retry':
        case 'rebuild':
          return true;
        default:
          return false;
      }
    case 'PATCH /api/v1/photos/:photoId/attributes':
      return editor || !!member.demo || personalAttributes(body);
    case 'PATCH /api/v1/photos/attributes':
      return editor || !!member.demo || personalAttributes(body, 'photoIds');
    case 'PUT /api/v1/albums/:albumId':
      return editor || hasOnly(body, 'pinned');
    case 'POST /api/v1/photos/upload':
    case 'POST /api/v1/photos/upload/preflight':
    case 'DELETE /api/v1/photos':
    case 'POST /api/v1/albums':
    case 'DELETE /api/v1/albums':
    case 'PUT /api/v1/albums/:albumId/cover':
    case 'POST /api/v1/albums/:albumId/photos':
    case 'PATCH /api/v1/albums/:albumId/photos':
    case 'DELETE /api/v1/albums/:albumId/photos':
    case 'POST /api/v1/tags':
    case 'PATCH /api/v1/tags/:tagId':
    case 'DELETE /api/v1/tags/:tagId':
    case 'POST /api/v1/people/:personId':
      return editor;
    default:
      return false;
  }
}
