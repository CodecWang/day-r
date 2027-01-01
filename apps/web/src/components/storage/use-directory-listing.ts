import { skipToken, useQuery } from '@tanstack/react-query';

import { getStorageRoots, listStorageDirectories } from '@/lib/api/storage';
import { displayPath } from '@/lib/content-sources';
import { storageLabels, storagePathContains, type ContentSourceDto } from '@day-r/dto';

export type DirectoryEntry = { path: string; name: string };
export type SelectedSource = Pick<ContentSourceDto, 'path' | 'displayPath' | 'managed'>;

export function useDirectoryListing(
  path: string | null,
  selectedSources: SelectedSource[],
  open: boolean,
  newLibrary: boolean,
) {
  const roots = useQuery({
    queryKey: ['storage', 'roots'],
    queryFn: ({ signal }) => getStorageRoots(signal),
    enabled: open && path === null,
  });

  const directory = useQuery({
    queryKey: ['storage', 'directories', path, newLibrary],
    staleTime: 0,
    queryFn:
      path === null ? skipToken : ({ signal }) => listStorageDirectories(path, signal, newLibrary),
    enabled: open && path !== null,
  });

  const query = path === null ? roots : directory;
  const locations = roots.data?.roots ?? [];
  const locationLabels = storageLabels(locations.map(displayPath));
  const sourceLabels = storageLabels(selectedSources.map(displayPath));
  const sources = selectedSources.map((source, index) => ({
    ...source,
    label: sourceLabels[index],
  }));
  const entries =
    path === null
      ? locations.map(({ path }, index) => ({ path, name: locationLabels[index] }))
      : directory.data?.directories;
  const coveringSource =
    path === null ? undefined : sources.find((source) => storagePathContains(source.path, path));
  const alreadyAdded =
    path !== null && coveringSource !== undefined && storagePathContains(path, coveringSource.path);
  const coveredSources =
    path === null ? [] : sources.filter((source) => storagePathContains(path, source.path));
  const exceedsLimit = sources.length - coveredSources.length + 1 > 100;
  const replacesManaged = !alreadyAdded && coveredSources.some(({ managed }) => managed);
  return {
    directory,
    query,
    entries,
    coveringSource,
    alreadyAdded,
    coveredSources,
    exceedsLimit,
    replacesManaged,
  };
}
