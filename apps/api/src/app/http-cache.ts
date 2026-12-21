export const PRIVATE_NO_STORE = 'private, no-store';
export const PRIVATE_REVALIDATE = 'private, no-cache';

export function matchesIfNoneMatch(header: string | undefined, etag: string) {
  if (!header) return false;
  if (header.trim() === '*') return true;
  const tag = etag.replace(/^W\//, '');
  return header.split(',').some((candidate) => candidate.trim().replace(/^W\//, '') === tag);
}
