import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  faceActionSchema,
  faceClearPreviewSchema,
  faceSettingsSchema,
  facesPageSchema,
  idSchema,
  paginationSchema,
  peoplePageSchema,
  peopleQuerySchema,
  personActionSchema,
} from '@day-r/dto';
import { loadFaceModel, OfflineFaceModelError } from '@day-r/queue';

import type { Database } from '../database.ts';
import { errorResponses } from '../http-errors.ts';

const params = z.strictObject({ personId: idSchema });
const response = { 200: faceSettingsSchema, ...errorResponses };

export const peopleRoutes: FastifyPluginAsyncZod<{
  service: Database['people'];
  dataRoot: string;
  publish?: () => Promise<void>;
}> = async (api, { service, dataRoot, publish }) => {
  api.addHook('onRequest', async (_, reply) => {
    reply.header('Cache-Control', 'no-store');
  });
  api.get('/settings', { schema: { response } }, () => service.settings());
  api.get(
    '/settings/clear-preview',
    { schema: { response: { 200: faceClearPreviewSchema, ...errorResponses } } },
    () => service.clearPreview(),
  );
  api.post('/settings', { schema: { body: faceActionSchema, response } }, async (req, reply) => {
    if (req.body.action === 'enable' && !req.body.download) {
      // Validate before configure replaces the active task and persists the selection.
      try {
        await loadFaceModel(dataRoot, 'detector', false);
        await loadFaceModel(dataRoot, req.body.model, false);
      } catch (error) {
        if (!(error instanceof OfflineFaceModelError)) throw error;
        return reply.code(400).send({
          error: { code: 'INVALID_FACE_MODEL', message: error.message },
        });
      }
    }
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
