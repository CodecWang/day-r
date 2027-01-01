import { semanticStatusSchema, semanticQuerySchema, type SemanticAction } from '@day-r/dto';

import { request, queryString, json } from './client';

export const getSemanticStatus = (signal?: AbortSignal) =>
  request('/semantic', semanticStatusSchema, { signal });

export const parseSemanticQuery = (q: string, signal: AbortSignal) =>
  request(`/semantic/parse?${queryString({ q })}`, semanticQuerySchema, { signal });

export const changeSemantic = (action: SemanticAction) =>
  request('/semantic', semanticStatusSchema, json('PATCH', { action }));
