import {
  resourceStorageSchema,
  storageSummarySchema,
  duplicatesPageSchema,
  type DuplicatesQuery,
  contentSourcesSchema,
  contentSourcesSaveResultSchema,
  storageRootsDtoSchema,
  storageBrowseDtoSchema,
  storageBrowseQuerySchema,
  type ContentSourcesUpdate,
} from '@day-r/dto';

import { request, queryString, json } from './client';

// Older servers omit folder creation capability.
const folderResponseSchema = storageBrowseDtoSchema.partial({ writable: true });

export const getStorageResources = (signal: AbortSignal) =>
  request('/storage/resources', resourceStorageSchema, { signal });

export const getStorageSummary = (signal: AbortSignal) =>
  request('/storage/summary', storageSummarySchema, { signal });

export const listDuplicates = (query: DuplicatesQuery, signal: AbortSignal) =>
  request(`/storage/duplicates?${queryString(query)}`, duplicatesPageSchema, { signal });

export const getContentSources = () => request('/content-sources', contentSourcesSchema);

export const saveContentSources = (body: ContentSourcesUpdate) =>
  request('/content-sources', contentSourcesSaveResultSchema, json('PUT', body));

export const getStorageRoots = (signal?: AbortSignal) =>
  request('/storage/roots', storageRootsDtoSchema, { signal });

export const createDirectory = (path: string, name: string) =>
  request('/storage/directories', storageBrowseQuerySchema, json('POST', { path, name }));

export const listStorageDirectories = (path: string, signal?: AbortSignal, newLibrary = false) =>
  request(
    `/storage/directories?${new URLSearchParams({ path, ...(newLibrary && { newLibrary: '1' }) })}`,
    folderResponseSchema,
    {
      signal,
    },
  );
