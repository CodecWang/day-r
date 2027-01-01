import {
  taskAcceptedSchema,
  taskDtoSchema,
  taskListDtoSchema,
  taskActivityDtoSchema,
  type TaskListQuery,
} from '@day-r/dto';

import { request, json, queryString } from './client';

export const scanPhotos = (photoDirs?: string[], deep?: boolean) =>
  request(
    '/photos/scan',
    taskAcceptedSchema,
    photoDirs || deep ? json('POST', { photoDirs, deep }) : { method: 'POST' },
  );

export const maintainPhotos = (type: 'metadata-refresh' | 'preview', force: boolean) =>
  request(`/photos/${type}`, taskAcceptedSchema, json('POST', { force }));

export const listTasks = (query: TaskListQuery, signal?: AbortSignal) =>
  request(`/photos/tasks?${queryString(query)}`, taskListDtoSchema, { signal });

export const getTaskActivity = (since?: string, signal?: AbortSignal) =>
  request(
    `/photos/tasks/activity${since ? `?${new URLSearchParams({ since })}` : ''}`,
    taskActivityDtoSchema,
    { signal },
  );

export const getTask = (id: string, signal?: AbortSignal) =>
  request(`/photos/tasks/${encodeURIComponent(id)}`, taskDtoSchema, { signal });
