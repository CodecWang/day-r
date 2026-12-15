import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  contentSourcesSchema,
  contentSourcesUpdateSchema,
  contentSourcesSaveResultSchema,
} from '@day-r/dto';

import { errorResponses } from '../http-errors.ts';
import type { ContentSourceService } from '../services/content-sources.ts';

export const contentSourceRoutes: FastifyPluginAsyncZod<{ service: ContentSourceService }> = async (
  api,
  { service },
) => {
  api.get(
    '/',
    {
      schema: { response: { 200: contentSourcesSchema, ...errorResponses } },
    },
    () => service.list(),
  );

  api.put(
    '/',
    {
      schema: {
        body: contentSourcesUpdateSchema,
        response: { 200: contentSourcesSaveResultSchema, ...errorResponses },
      },
    },
    (request) => service.save(request.body),
  );
};
