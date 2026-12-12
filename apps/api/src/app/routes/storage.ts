import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  storageBrowseDtoSchema,
  storageBrowseQuerySchema,
  storageRootsDtoSchema,
} from '@day-r/dto';

import { errorResponses } from '../http-errors.ts';
import type { StorageService } from '../services/storage.ts';

export const storageRoutes: FastifyPluginAsyncZod<{ service: StorageService }> = async (
  api,
  { service },
) => {
  api.get(
    '/roots',
    {
      schema: { response: { 200: storageRootsDtoSchema, ...errorResponses } },
    },
    () => service.roots(),
  );
  api.get(
    '/directories',
    {
      schema: {
        querystring: storageBrowseQuerySchema,
        response: { 200: storageBrowseDtoSchema, ...errorResponses },
      },
    },
    (request) => service.browse(request.query.path),
  );
};
