import {
  storageLabels,
  storagePathContains,
  type ContentSourceDto,
  type ContentSourcesUpdate,
} from '@day-r/dto';

export function displayPath(location: { path: string; displayPath?: string }) {
  return location.displayPath ?? location.path;
}

export function fileLocations(
  files: readonly { path: string }[],
  sources: readonly { path: string; displayPath?: string }[],
) {
  const roots = sources.map(displayPath);
  const parents = new Set<string>();
  const entries = files.map(({ path }) => {
    const separator = path.startsWith('/')
      ? path.lastIndexOf('/')
      : Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
    const name = path.slice(separator + 1);
    const parent = path.slice(0, separator === 2 && path[1] === ':' ? 3 : separator) || '/';
    const root = roots.find((root) => storagePathContains(root, parent));
    // Historical deletions can outlive their source. Disambiguate their parent folders too.
    if (!root) parents.add(parent);
    return { path, name, parent, root };
  });
  const folders = [...roots, ...parents];
  const labels = storageLabels(folders);
  const byPath = new Map(folders.map((path, index) => [path, labels[index]]));
  return new Map(
    entries.map(({ path, name, parent, root }) => {
      const relative = root ? parent.slice(root.length).replace(/^[/\\]/, '') : '';
      const directory = path.startsWith('/') ? relative : relative.replaceAll('\\', '/');
      return [
        path,
        {
          name,
          fullPath: path,
          directory: `/${directory}`,
          sourceLabel: byPath.get(root ?? parent)!,
        },
      ];
    }),
  );
}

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
