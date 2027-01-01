import { localMapSourceSchema, mapPointsDtoSchema, type MapQuery } from '@day-r/dto';

import { request, queryString } from './client';

export const getLocalMapSource = (signal: AbortSignal) =>
  request('/map/source', localMapSourceSchema, { signal });

export const getMapPoints = (query: MapQuery, signal?: AbortSignal) => {
  const params = queryString(query);
  return request(`/map/points${params.size ? `?${params}` : ''}`, mapPointsDtoSchema, { signal });
};
