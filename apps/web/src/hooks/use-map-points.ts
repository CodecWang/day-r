import { useQuery } from '@tanstack/react-query';

import { getMapPoints } from '@/lib/api/maps';
import type { MapPointsDto, MapQuery } from '@day-r/dto';

export type MapPoint = MapPointsDto['points'][number];

export function useMapPoints(query: MapQuery = {}) {
  return useQuery({
    queryKey: ['photos', 'map', query],
    queryFn: ({ signal }) => getMapPoints(query, signal),
  });
}
