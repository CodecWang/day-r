import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';

import { nextPageOffset } from '@/lib/api/pagination';
import { getFaceSettings, listPeople, changeFaceSettings, changePerson } from '@/lib/api/people';
import type { FaceSettings, PeopleQuery, PersonAction } from '@day-r/dto';

export function scanning(settings: FaceSettings) {
  return (
    settings.busy || (settings.enabled && !settings.error && settings.processed < settings.total)
  );
}

export function useFaceSettings() {
  return useQuery({
    queryKey: ['face-settings'],
    queryFn: ({ signal }) => getFaceSettings(signal),
    staleTime: 0,
    refetchInterval: ({ state }) =>
      state.data && scanning(state.data) && !state.error ? 3000 : false,
  });
}

export function usePeople(group: PeopleQuery['group'], q = '', take = 40, refreshing = false) {
  return useInfiniteQuery({
    queryKey: ['people', 'list', group, q, take, refreshing],
    staleTime: 0,
    queryFn: ({ signal, pageParam }) =>
      listPeople({ group, q: q || undefined, skip: pageParam, take }, signal),
    initialPageParam: 0,
    getNextPageParam: nextPageOffset,
    refetchInterval: ({ state }) => (refreshing && !state.error ? 5000 : false),
  });
}

export function usePerson(personId: string) {
  return useQuery({
    queryKey: ['people', 'person', personId],
    queryFn: async ({ signal }) => {
      const { people } = await listPeople({ group: 'all', personId, skip: 0, take: 1 }, signal);
      return people[0] && !people[0].hidden ? people[0] : null;
    },
  });
}

export function useFaceAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: changeFaceSettings,
    onSuccess: async (settings, action) => {
      await client.cancelQueries({ queryKey: ['face-settings'] });
      client.setQueryData(['face-settings'], settings);
      void client.invalidateQueries({ queryKey: ['tasks'] });
      if (!settings.enabled || action.action === 'clear') {
        for (const key of ['people', 'photo', 'photos']) {
          client.removeQueries({ queryKey: [key], type: 'inactive' });
        }
      }
      await refreshPeopleQueries(client);
    },
  });
}

function refreshPeopleQueries(client: QueryClient) {
  return Promise.all(
    ['people', 'photo', 'photos'].map((key) => client.invalidateQueries({ queryKey: [key] })),
  );
}

export function usePersonAction(personId: string, onSuccess: (refresh: () => void) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: PersonAction) => changePerson(personId, action),
    onSuccess: () => onSuccess(() => void refreshPeopleQueries(client)),
  });
}
