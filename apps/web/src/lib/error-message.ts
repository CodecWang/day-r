import { ApiError, NetworkError } from './api/client';

export function errorKey(error: Error) {
  if (error instanceof ApiError) {
    if (error.code === 'NO_WRITABLE_ROOT') return 'errors.noWritableRoot';
    if (error.code === 'DEFAULT_ROOT_REQUIRED') return 'errors.defaultRootRequired';
    if (error.code === 'ROOT_UNAVAILABLE') return 'errors.rootUnavailable';
    if (error.code === 'ROOT_FULL') return 'errors.rootFull';
    if (error.code === 'RESERVED_DIRECTORY') return 'errors.reservedDirectory';
    if (error.code === 'SOURCE_IN_USE') return 'errors.sourceInUse';
    if (error.code === 'INVALID_FACE_MODEL') return 'recognition.invalidFiles';
    if (error.code === 'INVALID_SEMANTIC_MODEL') return 'semantic.model';
    if (error.code === 'TAG_NAME_CONFLICT') return 'photoAttributes.tagNameExists';
    if (error.code === 'QUEUE_UNAVAILABLE') return 'errors.queue';
    if (error.code === 'STORAGE_UNAVAILABLE') return 'errors.storage';
    if (error.code === 'UNAVAILABLE' || error.status >= 500) return 'errors.service';
    if (error.status === 404) return 'errors.missing';
    if (error.status === 401 || error.status === 403) return 'errors.denied';
    if (error.status === 409) return 'errors.conflict';
    if (error.status === 413) return 'errors.tooLarge';
    if (error.status === 429) return 'errors.busy';
    if (error.status === 408) return 'errors.network';
    if (error.status === 400 || error.status === 422) return 'errors.invalid';
  }
  if (error instanceof NetworkError || error.name === 'TimeoutError') {
    return 'errors.network';
  }
  return 'errors.unknown';
}
