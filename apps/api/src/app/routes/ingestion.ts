import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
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
} from '@day-r/dto';
import { getAppDataPaths, resolveWithin, type IngestionJob } from '@day-r/queue';

import { BadRequestError, errorResponses } from '../http-errors.ts';
import type { IngestionService } from '../services/ingestion.ts';

export const ingestionRoutes: FastifyPluginAsyncZod<{
  service: IngestionService;
  mediaRoot: string;
}> = async (api, { service, mediaRoot }) => {
  const paths = getAppDataPaths(mediaRoot);
  await mkdir(paths.uploads, { recursive: true });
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
      reply.code(202).send(await service.scan(request.body?.photoDirs, request.body?.confirmEmpty)),
  );

  api.post(
    '/metadata-refresh',
    {
      schema: {
        body: z.strictObject({}).nullish(),
        response: { 202: taskAcceptedSchema, ...errorResponses },
      },
    },
    async (_request, reply) => reply.code(202).send(await service.refreshMetadata()),
  );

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
    '/:photoId/thumbnails',
    {
      schema: {
        params: photoParamsSchema,
        querystring: thumbnailQuerySchema,
        response: { 200: z.instanceof(Readable), ...errorResponses },
      },
    },
    async (request, reply) => {
      const { stream, contentType } = await service.thumbnail(
        request.params.photoId,
        request.query.type,
      );
      return reply.type(contentType).header('Cache-Control', 'public, max-age=86400').send(stream);
    },
  );
};
