import { storagePathContains, type ContentSourceDto, type ContentSourcesUpdate } from '@day-r/dto';

type NewSource = Pick<ContentSourceDto, 'path' | 'enabled' | 'exclusions'>;

export function sourceUpdate(
  current: ContentSourceDto[],
  next: (ContentSourceDto | NewSource)[],
): ContentSourcesUpdate {
  return {
    sourceVersions: current.map(({ id, revision }) => ({ id, revision })),
    sources: next.map((source) => ({
      ...('id' in source ? { id: source.id, revision: source.revision } : {}),
      path: source.path,
      enabled: source.enabled,
      ...('allowFileDeletion' in source ? { allowFileDeletion: source.allowFileDeletion } : {}),
      exclusions: source.exclusions,
    })),
  };
}

export function relativeDirectory(root: string, path: string) {
  if (!storagePathContains(root, path)) return null;
  const windows = !root.startsWith('/');
  const prefix = root.replace(windows ? /[\\/]+$/ : /\/+$/, '');
  const child = path.slice(prefix.length + 1);
  const relative = windows ? child.replaceAll('\\', '/') : child;
  if (
    relative.includes('\\') ||
    relative.split('/').some((part) => !part || part === '.' || part === '..')
  ) {
    return null;
  }
  return relative;
}

export function canIgnoreDirectory(root: string, path: string, exclusions: string[]) {
  const relative = relativeDirectory(root, path);
  if (!relative) return false;
  return !exclusions.some((excluded) => {
    const absolute = `${root.replace(/[\\/]+$/, '')}/${excluded}`;
    return storagePathContains(absolute, path) || storagePathContains(path, absolute);
  });
}
