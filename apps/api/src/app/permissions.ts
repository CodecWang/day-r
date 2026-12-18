import type { MemberScope } from '@day-r/db';

function hasOnly(body: unknown, ...fields: string[]): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    Object.keys(body).length === fields.length &&
    fields.every((field) => Object.hasOwn(body, field))
  );
}

export function permitted(
  member: MemberScope,
  method: string,
  route: string,
  body: unknown,
): boolean {
  const owner = member.role === 'OWNER';
  const editor = owner || member.role === 'EDITOR';
  const path = route.replace(/\/$/, '');

  if (method === 'GET' || method === 'HEAD') {
    if (path === '/api/v1/photos/:photoId/thumbnails/trash') return editor;
    if (path === '/api/v1/trash/photos' || path === '/api/v1/trash/photos/count') return editor;
    if (
      path === '/api/v1/deletions' ||
      path === '/api/v1/storage/duplicates' ||
      path === '/api/v1/storage/summary'
    )
      return owner && member.systemAdmin;
    if (path.startsWith('/api/v1/storage/')) return member.systemAdmin;
    if (path === '/api/v1/content-sources') return editor || member.systemAdmin;
    return true;
  }

  switch (`${method} ${path}`) {
    case 'POST /api/v1/downloads':
      return true;
    case 'POST /api/v1/trash/photos/restore':
      return editor;
    case 'POST /api/v1/trash/photos/empty-preview':
    case 'POST /api/v1/trash/photos/empty':
      return (
        owner &&
        (member.systemAdmin ||
          !!(
            body &&
            typeof body === 'object' &&
            'deleteFiles' in body &&
            body.deleteFiles === false
          ))
      );
    case 'POST /api/v1/trash/photos/purge':
      return (
        owner &&
        (member.systemAdmin ||
          !!(
            body &&
            typeof body === 'object' &&
            'deleteFileIds' in body &&
            Array.isArray(body.deleteFileIds) &&
            body.deleteFileIds.length === 0
          ))
      );
    case 'POST /api/v1/trash/photos/deletion-preview':
    case 'POST /api/v1/photos/delete-copies':
    case 'POST /api/v1/deletions/retry':
      return owner && member.systemAdmin;
    case 'POST /api/v1/storage/directories':
    case 'PUT /api/v1/content-sources':
      return member.systemAdmin;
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
      return editor || hasOnly(body, 'rating');
    case 'PATCH /api/v1/photos/attributes':
      return editor || hasOnly(body, 'photoIds', 'rating');
    case 'PUT /api/v1/albums/:albumId':
      return editor || hasOnly(body, 'pinned');
    case 'POST /api/v1/photos/upload':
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
