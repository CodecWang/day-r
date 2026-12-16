import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  batchResultSchema,
  deletionHistorySchema,
  deletionPreviewSchema,
  deletionRequestSchema,
  deletionResultSchema,
  deletionRetrySchema,
  photoDeleteBodySchema,
  trashListSchema,
} from '@day-r/dto';

import type { Database } from '../database.ts';
import { errorResponses } from '../http-errors.ts';

export const deletionRoutes: FastifyPluginAsyncZod<{
  service: Database['deletion'];
  cleanup: () => Promise<number>;
}> = async (api, { service, cleanup }) => {
  api.get(
    '/trash/photos',
    {
      schema: { response: { 200: trashListSchema, ...errorResponses } },
    },
    () => service.list(),
  );
  api.post(
    '/trash/photos/restore',
    {
      schema: {
        body: photoDeleteBodySchema,
        response: { 200: batchResultSchema, ...errorResponses },
      },
    },
    (request) => service.restore(request.body.photoIds),
  );
  api.post(
    '/trash/photos/deletion-preview',
    {
      schema: {
        body: photoDeleteBodySchema,
        response: { 200: deletionPreviewSchema, ...errorResponses },
      },
    },
    (request) => service.preview(request.body.photoIds),
  );
  const schema = {
    body: deletionRequestSchema,
    response: { 200: deletionResultSchema, ...errorResponses },
  };
  api.post('/trash/photos/purge', { schema }, (request) =>
    service.submit(request.body, true, cleanup),
  );
  api.post('/photos/delete-copies', { schema }, (request) => service.submit(request.body, false));
  api.get(
    '/deletions',
    {
      schema: { response: { 200: deletionHistorySchema, ...errorResponses } },
    },
    () => service.history(),
  );
  api.post(
    '/deletions/retry',
    {
      schema: {
        body: deletionRetrySchema,
        response: { 200: batchResultSchema, ...errorResponses },
      },
    },
    (request) => service.retry(request.body.taskId, request.body.fileIds),
  );
};
