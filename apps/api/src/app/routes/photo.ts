import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  batchResultSchema,
  libraryStatsDtoSchema,
  libraryStatsQuerySchema,
  photoActivityDtoSchema,
  photoActivityQuerySchema,
  photoDeleteBodySchema,
  photoDetailDtoSchema,
  photoFilterOptionsDtoSchema,
  photoListDtoSchema,
  photoListQuerySchema,
  photoParamsSchema,
  photoSuggestionsDtoSchema,
  photoSuggestionsQuerySchema,
  photoTimelineDtoSchema,
  photoTimelineQuerySchema,
  photoAttributesBodySchema,
  photoAttributesBatchBodySchema,
  photoAttributesDtoSchema,
} from '@day-r/dto';

import { errorResponses } from '../http-errors.ts';
import type { PhotoService } from '../services/photo.ts';

export const photoRoutes: FastifyPluginAsyncZod<{ service: PhotoService }> = async (
  api,
  { service },
) => {
  api.patch(
    '/attributes',
    {
      schema: {
        body: photoAttributesBatchBodySchema,
        response: { 200: batchResultSchema, ...errorResponses },
      },
    },
    (request) => {
      const { photoIds, ...attributes } = request.body;
      return service.updateManyAttributes(photoIds, attributes);
    },
  );

  api.patch(
    '/:photoId/attributes',
    {
      schema: {
        params: photoParamsSchema,
        body: photoAttributesBodySchema,
        response: { 200: photoAttributesDtoSchema, ...errorResponses },
      },
    },
    (request) => service.updateAttributes(request.params.photoId, request.body),
  );

  api.get(
    '/filter-options',
    { schema: { response: { 200: photoFilterOptionsDtoSchema, ...errorResponses } } },
    () => service.filterOptions(),
  );

  api.get(
    '/library-stats',
    {
      schema: {
        querystring: libraryStatsQuerySchema,
        response: { 200: libraryStatsDtoSchema, ...errorResponses },
      },
    },
    (request) => service.libraryStats(request.query.timeZone),
  );

  api.get(
    '/activity',
    {
      schema: {
        querystring: photoActivityQuerySchema,
        response: { 200: photoActivityDtoSchema, ...errorResponses },
      },
    },
    (request) => service.activity(request.query.end),
  );

  api.get(
    '/timeline',
    {
      schema: {
        querystring: photoTimelineQuerySchema,
        response: { 200: photoTimelineDtoSchema, ...errorResponses },
      },
    },
    (request) => service.timeline(request.query),
  );

  api.get(
    '/search-suggestions',
    {
      schema: {
        querystring: photoSuggestionsQuerySchema,
        response: { 200: photoSuggestionsDtoSchema, ...errorResponses },
      },
    },
    (request) => service.suggestions(request.query.q),
  );

  api.get(
    '/',
    {
      schema: {
        querystring: photoListQuerySchema,
        response: { 200: photoListDtoSchema, ...errorResponses },
      },
    },
    (request) => service.list(request.query),
  );

  api.get(
    '/:photoId',
    {
      schema: {
        params: photoParamsSchema,
        response: { 200: photoDetailDtoSchema, ...errorResponses },
      },
    },
    (request) => service.findByPhotoId(request.params.photoId),
  );

  api.delete(
    '/',
    {
      schema: {
        body: photoDeleteBodySchema,
        response: { 200: batchResultSchema, ...errorResponses },
      },
    },
    (request) => service.trash(request.body.photoIds),
  );
};
