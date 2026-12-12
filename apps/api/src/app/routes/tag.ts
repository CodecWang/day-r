import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  batchResultSchema,
  tagDtoSchema,
  tagListDtoSchema,
  tagListQuerySchema,
  tagParamsSchema,
  tagWriteBodySchema,
} from '@day-r/dto';

import { errorResponses } from '../http-errors.ts';
import type { TagService } from '../services/tag.ts';

export const tagRoutes: FastifyPluginAsyncZod<{ service: TagService }> = async (
  api,
  { service },
) => {
  api.get(
    '/',
    {
      schema: {
        querystring: tagListQuerySchema,
        response: { 200: tagListDtoSchema, ...errorResponses },
      },
    },
    (request) => service.list(request.query),
  );
  api.post(
    '/',
    {
      schema: { body: tagWriteBodySchema, response: { 201: tagDtoSchema, ...errorResponses } },
    },
    async (request, reply) => reply.code(201).send(await service.create(request.body)),
  );
  api.patch(
    '/:tagId',
    {
      schema: {
        params: tagParamsSchema,
        body: tagWriteBodySchema,
        response: { 200: tagDtoSchema, ...errorResponses },
      },
    },
    (request) => service.update(request.params.tagId, request.body),
  );
  api.delete(
    '/:tagId',
    {
      schema: { params: tagParamsSchema, response: { 200: batchResultSchema, ...errorResponses } },
    },
    (request) => service.delete(request.params.tagId),
  );
};
