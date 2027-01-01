import { batchResultSchema, tagDtoSchema, tagListDtoSchema, type TagListQuery } from '@day-r/dto';

import { request, queryString, json } from './client';

export const listTags = (query: TagListQuery, signal?: AbortSignal) =>
  request(`/tags?${queryString(query)}`, tagListDtoSchema, { signal });

export const createTag = (name: string) => request('/tags', tagDtoSchema, json('POST', { name }));

export const renameTag = (tagId: string, name: string) =>
  request(`/tags/${encodeURIComponent(tagId)}`, tagDtoSchema, json('PATCH', { name }));

export const deleteTag = (tagId: string) =>
  request(`/tags/${encodeURIComponent(tagId)}`, batchResultSchema, { method: 'DELETE' });
