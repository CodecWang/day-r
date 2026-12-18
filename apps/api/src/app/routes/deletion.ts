import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  batchResultSchema,
  deletionHistorySchema,
  deletionPreviewSchema,
  deletionProgressSchema,
  deletionTaskParamsSchema,
  deletionRequestSchema,
  deletionResultSchema,
  deletionRetrySchema,
  duplicatesPageSchema,
  duplicatesQuerySchema,
  emptyTrashOptionsSchema,
  emptyTrashPreviewSchema,
  emptyTrashRequestSchema,
  photoDeleteBodySchema,
  purgeTrashRequestSchema,
  storageSummarySchema,
  trashListSchema,
} from '@day-r/dto';

import type { Database } from '../database.ts';
import { errorResponses } from '../http-errors.ts';

export const deletionRoutes: FastifyPluginAsyncZod<{
  service: Database['deletion'];
  cleanup: () => Promise<number>;
}> = async (api, { service, cleanup }) => {
  api.get(
    '/storage/summary',
    {
      schema: { response: { 200: storageSummarySchema, ...errorResponses } },
    },
    () => service.storageSummary(),
  );
  api.get(
    '/storage/duplicates',
    {
      schema: {
        querystring: duplicatesQuerySchema,
        response: { 200: duplicatesPageSchema, ...errorResponses },
      },
    },
    (request) => service.duplicates(request.query),
  );
  api.get(
    '/trash/photos/count',
    { schema: { response: { 200: batchResultSchema, ...errorResponses } } },
    () => service.trashCount(),
  );
  api.get(
    '/trash/photos',
    {
      schema: { response: { 200: trashListSchema, ...errorResponses } },
    },
    () => service.list(),
  );
  api.post(
    '/trash/photos/empty-preview',
    {
      schema: {
        body: emptyTrashOptionsSchema,
        response: { 200: emptyTrashPreviewSchema, ...errorResponses },
      },
    },
    () => service.purgePreview(),
  );
  api.post(
    '/trash/photos/empty',
    {
      schema: {
        body: emptyTrashRequestSchema,
        response: { 200: deletionResultSchema, ...errorResponses },
      },
    },
    (request) => service.purge(request.body, cleanup),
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
  api.post(
    '/trash/photos/purge-preview',
    {
      schema: {
        body: photoDeleteBodySchema,
        response: { 200: emptyTrashPreviewSchema, ...errorResponses },
      },
    },
    (request) => service.purgePreview(request.body.photoIds),
  );
  const response = { 200: deletionResultSchema, ...errorResponses };
  api.post(
    '/trash/photos/purge',
    { schema: { body: purgeTrashRequestSchema, response } },
    (request) => service.purge(request.body, cleanup, request.body.photoIds),
  );
  api.post(
    '/photos/delete-copies',
    { schema: { body: deletionRequestSchema, response } },
    (request) => service.moveCopies(request.body),
  );
  api.get(
    '/deletions/:taskId',
    {
      schema: {
        params: deletionTaskParamsSchema,
        response: { 200: deletionProgressSchema, ...errorResponses },
      },
    },
    (request) => service.progress(request.params.taskId),
  );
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
        response: { 200: deletionResultSchema, ...errorResponses },
      },
    },
    (request) => service.retry(request.body.taskId, request.body.fileIds),
  );
};
