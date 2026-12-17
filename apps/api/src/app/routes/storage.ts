import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  createDirectorySchema,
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
  api.post(
    '/directories',
    {
      schema: {
        body: createDirectorySchema,
        response: { 201: storageBrowseQuerySchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const created = await service.createDirectory(request.body.path, request.body.name);
      if (!created)
        return reply.code(409).send({
          error: { code: 'CONFLICT', message: 'A file or directory with this name already exists' },
        });
      return reply.code(201).send(created);
    },
  );
};
