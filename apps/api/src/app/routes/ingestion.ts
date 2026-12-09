import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { z } from 'zod';
import {
  photoParamsSchema,
  taskAcceptedSchema,
  taskDtoSchema,
  taskParamsSchema,
  thumbnailQuerySchema,
  uploadFieldsSchema,
} from '@day-r/dto';
import { mediaPaths, resolveWithin, type IngestionJob } from '@day-r/queue';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { BadRequestError, errorResponses } from '../http-errors.ts';
import type { IngestionService } from '../services/ingestion.ts';

export const ingestionRoutes: FastifyPluginAsyncZod<{
  service: IngestionService;
  mediaRoot: string;
}> = async (api, { service, mediaRoot }) => {
  const paths = mediaPaths(mediaRoot);
  await mkdir(paths.uploads, { recursive: true });
  api.post(
    '/scan',
    {
      schema: { response: { 202: taskAcceptedSchema, ...errorResponses } },
    },
    async (_request, reply) => reply.code(202).send(await service.scan()),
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
            if (part.fieldname !== 'albumIds' || typeof part.value !== 'string') {
              throw new BadRequestError('Only the albumIds JSON field is supported');
            }
            try {
              albumIds = JSON.parse(part.value);
            } catch (error) {
              throw new BadRequestError('albumIds must be a JSON array', { cause: error });
            }
          }
        }
        const fields = uploadFieldsSchema.safeParse({ albumIds });
        if (!fields.success || files.length === 0)
          throw new BadRequestError('Invalid upload fields or no files');
        handedOff = true;
        return reply.code(202).send(await service.upload(taskId, files, fields.data.albumIds));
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
