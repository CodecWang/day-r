import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  maintenanceBodySchema,
  photoParamsSchema,
  scanBodySchema,
  taskAcceptedSchema,
  taskDtoSchema,
  taskParamsSchema,
  taskListQuerySchema,
  taskListDtoSchema,
  taskActivityDtoSchema,
  taskActivityQuerySchema,
  thumbnailQuerySchema,
  uploadFieldsSchema,
  uploadPreflightSchema,
  uploadConflictsSchema,
} from '@day-r/dto';
import { getAppDataPaths, resolveWithin, type IngestionJob } from '@day-r/queue';

import type { Database } from '../database.ts';
import { BadRequestError, errorResponses } from '../http-errors.ts';
import type { IngestionOptions, IngestionService } from '../services/ingestion.ts';

export const ingestionRoutes: FastifyPluginAsyncZod<{
  service: IngestionService;
  listen?: IngestionOptions['listen'];
  mediaRoot: string;
  membership: Database['membership'];
}> = async (api, { service, mediaRoot, listen, membership }) => {
  const paths = getAppDataPaths(mediaRoot);
  await mkdir(paths.uploads, { recursive: true });
  const streams = new Set<ServerResponse>();
  api.addHook('preClose', async () => {
    for (const stream of streams) stream.end();
  });
  api.get('/tasks/events', async (request, reply) => {
    if (!listen) return reply.code(503).send();
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    streams.add(stream);
    const send = (frame: string) => {
      if (!stream.write(frame)) stream.end();
    };
    const unsubscribe = listen((connected) =>
      send(`data: ${connected ? 'changed' : 'offline'}\n\n`),
    );
    const heartbeat = setInterval(() => {
      void membership(request).then(
        (member) => {
          if (!member || member === 'forbidden') stream.end();
          else if (!stream.writableEnded) send(': heartbeat\n\n');
        },
        (error: unknown) => {
          request.log.error({ err: error }, 'Session check failed');
          stream.end();
        },
      );
    }, 15000);
    stream.once('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      streams.delete(stream);
    });
  });
  api.get(
    '/tasks',
    {
      schema: {
        querystring: taskListQuerySchema,
        response: { 200: taskListDtoSchema, ...errorResponses },
      },
    },
    (request) => service.list(request.query),
  );
  api.get(
    '/tasks/activity',
    {
      schema: {
        querystring: taskActivityQuerySchema,
        response: { 200: taskActivityDtoSchema, ...errorResponses },
      },
    },
    (request) => service.activity(request.query.since),
  );
  api.get(
    '/tasks/:taskId',
    {
      schema: {
        params: taskParamsSchema,
        response: { 200: taskDtoSchema, ...errorResponses },
      },
    },
    (request) => service.status(request.params.taskId),
  );
  api.post(
    '/scan',
    {
      schema: { body: scanBodySchema, response: { 202: taskAcceptedSchema, ...errorResponses } },
    },
    async (request, reply) =>
      reply
        .code(202)
        .send(
          await service.scan(
            request.body?.photoDirs,
            request.body?.confirmEmpty,
            request.body?.deep,
          ),
        ),
  );

  for (const type of ['metadata-refresh', 'preview'] as const) {
    api.post(
      `/${type}`,
      {
        schema: {
          body: maintenanceBodySchema,
          response: { 202: taskAcceptedSchema, ...errorResponses },
        },
      },
      async (request, reply) =>
        reply.code(202).send(await service.maintain(type, request.body?.force)),
    );
  }

  for (const type of ['scan', 'upload'] as const) {
    api.get(
      `/${type}/:taskId`,
      {
        schema: { params: taskParamsSchema, response: { 200: taskDtoSchema, ...errorResponses } },
      },
      (request) => service.status(request.params.taskId, type),
    );
  }

  api.post(
    '/upload/preflight',
    {
      schema: {
        body: uploadPreflightSchema,
        response: { 200: uploadConflictsSchema, ...errorResponses },
      },
    },
    (request) => service.uploadPreflight(request.body.targetDir, request.body.names),
  );

  api.post(
    '/upload',
    {
      schema: { response: { 202: taskAcceptedSchema, ...errorResponses } },
    },
    async (request, reply) => {
      const taskId = randomBytes(6).toString('base64url');
      const directory = resolveWithin(paths.uploads, taskId);
      await mkdir(directory);
      const files: Extract<IngestionJob, { type: 'upload' }>['files'] = [];
      let albumIds: unknown = [];
      let targetDir: string | undefined;
      const fieldsSeen = new Set<string>();
      let handedOff = false;
      try {
        for await (const part of request.parts()) {
          if (part.type === 'file') {
            if (part.fieldname !== 'files') {
              part.file.resume();
              throw new BadRequestError('Use the files multipart field for images');
            }
            const path = randomBytes(6).toString('base64url');
            await pipeline(
              part.file,
              createWriteStream(resolveWithin(directory, path), { flags: 'wx' }),
            );
            if (part.file.truncated) {
              throw new api.multipartErrors.RequestFileTooLargeError();
            }
            files.push({ name: part.filename || path, path });
          } else {
            if (
              !['albumIds', 'targetDir'].includes(part.fieldname) ||
              typeof part.value !== 'string' ||
              fieldsSeen.has(part.fieldname)
            ) {
              throw new BadRequestError(
                'Use each of the albumIds and targetDir fields at most once',
              );
            }
            fieldsSeen.add(part.fieldname);
            if (part.fieldname === 'targetDir') {
              targetDir = part.value;
              continue;
            }
            try {
              albumIds = JSON.parse(part.value);
            } catch (error) {
              throw new BadRequestError('albumIds must be a JSON array', { cause: error });
            }
          }
        }
        const fields = uploadFieldsSchema.safeParse({ albumIds, targetDir });
        if (!fields.success || files.length === 0)
          throw new BadRequestError('Invalid upload fields or no files');
        handedOff = true;
        return reply
          .code(202)
          .send(await service.upload(taskId, files, fields.data.albumIds, fields.data.targetDir));
      } catch (error) {
        if (!handedOff) await rm(directory, { recursive: true, force: true });
        throw error;
      }
    },
  );

  api.get(
    '/:photoId/thumbnails/trash',
    {
      onRequest: async (_, reply) => {
        reply.header('Cache-Control', 'no-store');
      },
      schema: {
        params: photoParamsSchema,
        querystring: thumbnailQuerySchema,
        response: { 200: z.instanceof(Readable), ...errorResponses },
      },
    },
    async (request, reply) => {
      const preview = await service.thumbnail(request.params.photoId, {
        trash: request.query.type,
      });
      if (!('stream' in preview)) throw new Error('Expected a trash preview stream');
      return reply.type(preview.contentType).send(preview.stream);
    },
  );

  api.get(
    '/:photoId/thumbnails',
    {
      onRequest: async (_, reply) => {
        reply.header('Cache-Control', 'no-store');
      },
      schema: {
        params: photoParamsSchema,
        querystring: thumbnailQuerySchema,
        response: { 200: z.instanceof(Readable), 304: z.undefined(), ...errorResponses },
      },
    },
    async (request, reply) => {
      const preview = await service.thumbnail(
        request.params.photoId,
        request.query.type,
        request.headers['if-none-match'],
      );
      reply.header('ETag', preview.etag).header('Cache-Control', 'private, no-cache');
      if (!('stream' in preview)) return reply.code(304).send(undefined);
      return reply.type(preview.contentType).send(preview.stream);
    },
  );
};
