import {
  batchResultSchema,
  photoDeleteBodySchema,
  photoDetailDtoSchema,
  photoGroupsDtoSchema,
  photoListQuerySchema,
  photoParamsSchema,
} from '@day-r/dto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errorResponses } from '../http-errors.ts';
import type { PhotoService } from '../services/photo.ts';

export const photoRoutes: FastifyPluginAsyncZod<{ service: PhotoService }> = async (
  api,
  { service },
) => {
  api.get(
    '/',
    {
      schema: {
        querystring: photoListQuerySchema,
        response: { 200: photoGroupsDtoSchema, ...errorResponses },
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
    (request) => service.deleteByPhotoIds(request.body.photoIds),
  );
};
