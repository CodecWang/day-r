import { queryOptions, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';

import { listLibraries, listMembers } from './api';
import { listLocations } from './storage-api';

export const librariesQuery = queryOptions({
  queryKey: ['libraries'],
  queryFn: ({ signal }) => listLibraries(signal),
});

export function useLibraries() {
  const t = useTranslations('libraries');
  return useQuery({
    ...librariesQuery,
    select: (data) => ({
      ...data,
      libraries: data.libraries.map((item) =>
        item.id === 1 && item.name === 'Default' ? { ...item, name: t('primary') } : item,
      ),
    }),
  });
}

export const membersQuery = (id: number) =>
  queryOptions({
    queryKey: ['library-members', id],
    queryFn: ({ signal }) => listMembers(signal),
  });

export const locationsQuery = queryOptions({
  queryKey: ['storage', 'locations'],
  queryFn: ({ signal }) => listLocations(signal),
  staleTime: 0,
});
