import {
  facesPageSchema,
  faceClearPreviewSchema,
  faceSettingsSchema,
  peoplePageSchema,
  personSchema,
  type FaceAction,
  type PersonAction,
  type PeopleQuery,
} from '@day-r/dto';

import { request, queryString, json } from './client';

export const getFaceSettings = (signal?: AbortSignal) =>
  request('/people/settings', faceSettingsSchema, { signal });

export const getFaceClearPreview = (signal: AbortSignal) =>
  request('/people/settings/clear-preview', faceClearPreviewSchema, { signal });

export const changeFaceSettings = (body: FaceAction) =>
  request('/people/settings', faceSettingsSchema, json('POST', body));

export const listPeople = (query: PeopleQuery, signal?: AbortSignal) =>
  request(`/people?${queryString(query)}`, peoplePageSchema, { signal });

export const listFaces = (id: string, skip: number, signal?: AbortSignal) =>
  request(
    `/people/${encodeURIComponent(id)}/faces?${queryString({ skip, take: 40 })}`,
    facesPageSchema,
    { signal },
  );

export const changePerson = (id: string, body: PersonAction) =>
  request(
    `/people/${encodeURIComponent(id)}`,
    personSchema.pick({ personId: true }),
    json('POST', body),
  );
