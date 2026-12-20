import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';

export function useSemanticStatus({ enabled = true, watchProgress = false } = {}) {
  return useQuery({
    queryKey: ['semantic'],
    queryFn: ({ signal }) => api.semanticStatus(signal),
    enabled,
    staleTime: 0,
    refetchInterval: ({ state: { data, error } }) =>
      watchProgress &&
      !error &&
      (data?.downloadBytes !== undefined ||
        (data?.enabled && !data.paused && !data.error && data.indexed + data.failed < data.total))
        ? 3000
        : false,
  });
}

export function useSemanticAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: api.changeSemantic,
    onSuccess: async (status) => {
      await client.cancelQueries({ queryKey: ['semantic'] });
      client.setQueryData(['semantic'], status);
      client.removeQueries({ queryKey: ['photos', 'semantic'], type: 'inactive' });
    },
  });
}
