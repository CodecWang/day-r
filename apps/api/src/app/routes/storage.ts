import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  createDirectorySchema,
  resourceStorageSchema,
  storageBrowseDtoSchema,
  storageBrowseQuerySchema,
  storageRootsDtoSchema,
} from '@day-r/dto';

import { errorResponses } from '../http-errors.ts';
import type { MapData } from '../services/map-data.ts';
import type { StorageService } from '../services/storage.ts';

export const storageRoutes: FastifyPluginAsyncZod<{
  service: StorageService;
  maps: MapData;
}> = async (api, { service, maps }) => {
  api.get(
    '/resources',
    { schema: { response: { 200: resourceStorageSchema, ...errorResponses } } },
    async (_, reply) => {
      reply.header('Cache-Control', 'no-store');
      const [models, packages] = await Promise.all([
        service.modelStorage(),
        maps.packages.storage(),
      ]);
      return { models, maps: packages };
    },
  );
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
        querystring: storageBrowseQuerySchema.extend({ newLibrary: z.literal('1').optional() }),
        response: { 200: storageBrowseDtoSchema, ...errorResponses },
      },
    },
    (request) => service.browse(request.query.path, request.query.newLibrary === '1'),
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
