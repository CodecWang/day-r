import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  faceActionSchema,
  faceSettingsSchema,
  facesPageSchema,
  idSchema,
  paginationSchema,
  peoplePageSchema,
  peopleQuerySchema,
  personActionSchema,
} from '@day-r/dto';

import type { Database } from '../database.ts';
import { errorResponses } from '../http-errors.ts';

const params = z.strictObject({ personId: idSchema });
const response = { 200: faceSettingsSchema, ...errorResponses };

export const peopleRoutes: FastifyPluginAsyncZod<{
  service: Database['people'];
  publish?: () => Promise<void>;
}> = async (api, { service, publish }) => {
  api.addHook('onRequest', async (_, reply) => {
    reply.header('Cache-Control', 'no-store');
  });
  api.get('/settings', { schema: { response } }, () => service.settings());
  api.post('/settings', { schema: { body: faceActionSchema, response } }, async (req) => {
    const settings = await service.configure(req.body);
    void publish?.();
    return settings;
  });
  api.get(
    '/',
    {
      schema: {
        querystring: peopleQuerySchema,
        response: { 200: peoplePageSchema, ...errorResponses },
      },
    },
    (req) => service.list(req.query),
  );
  api.get(
    '/:personId/faces',
    {
      schema: {
        params,
        querystring: paginationSchema,
        response: { 200: facesPageSchema, ...errorResponses },
      },
    },
    (req) => service.faces(req.params.personId, req.query),
  );
  api.post(
    '/:personId',
    {
      schema: { params, body: personActionSchema, response: { 200: params, ...errorResponses } },
    },
    (req) => service.change(req.params.personId, req.body),
  );
};
