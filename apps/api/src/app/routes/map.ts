import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  localMapSourceSchema,
  mapImportSchema,
  mapPackageActionSchema,
  mapPackagesSchema,
  mapPointsDtoSchema,
  mapQuerySchema,
} from '@day-r/dto';

import { matchesIfNoneMatch, PRIVATE_REVALIDATE } from '../http-cache.ts';
import { BadRequestError, errorResponses } from '../http-errors.ts';
import type { MapData } from '../services/map-data.ts';
import type { PhotoService } from '../services/photo.ts';

export const mapRoutes: FastifyPluginAsyncZod<{ service: PhotoService; maps: MapData }> = async (
  api,
  { service, maps },
) => {
  const packages = maps.packages;
  const response = { 200: mapPackagesSchema, ...errorResponses };
  api.get('/packages', { schema: { response } }, () => packages.status());
  api.get(
    '/packages/progress',
    {
      schema: {
        response: { 200: mapPackagesSchema.shape.job.unwrap().nullable(), ...errorResponses },
      },
    },
    () => packages.progress(),
  );
  api.post(
    '/packages',
    { schema: { body: mapPackageActionSchema, response } },
    async ({ body }) => {
      switch (body.action) {
        case 'download':
          await packages.download(body.id, body.sha256, body);
          break;
        case 'cancel':
          packages.cancel();
          break;
        case 'remove':
          await packages.remove(body.id);
          break;
        case 'select':
          await packages.select(body.id);
          break;
      }
      return packages.status();
    },
  );
  api.addContentTypeParser('application/octet-stream', (_request, stream, done) =>
    done(null, stream),
  );
  api.post('/import', { schema: { querystring: mapImportSchema, response } }, async (request) => {
    if (request.headers['content-type'] !== 'application/octet-stream')
      throw new BadRequestError('Expected a map file');
    await packages.importFile(request.query, request.raw);
    return packages.status();
  });
  api.get(
    '/source',
    { schema: { response: { 200: localMapSourceSchema, ...errorResponses } } },
    () => maps.source(),
  );
  api.get(
    '/tiles/:sha256/:z/:x/:y',
    {
      schema: {
        params: z
          .strictObject({
            sha256: z.string().regex(/^[a-f0-9]{64}$/),
            z: z.coerce.number().int().min(0).max(26),
            x: z.coerce.number().int().nonnegative(),
            y: z.coerce.number().int().nonnegative(),
          })
          .refine(({ z, x, y }) => x < 2 ** z && y < 2 ** z),
      },
    },
    async ({ params, headers }, reply) => {
      const { sha256, z, x, y } = params;
      const tile = await maps.tile(sha256, z, x, y);
      if (!tile) return reply.code(204).send();
      const etag = `"${sha256}-${z}-${x}-${y}"`;
      reply.header('ETag', etag).header('Cache-Control', PRIVATE_REVALIDATE);
      if (matchesIfNoneMatch(headers['if-none-match'], etag)) return reply.code(304).send();
      return reply.type(tile.mime).header('X-Content-Type-Options', 'nosniff').send(tile.data);
    },
  );
  api.get(
    '/points',
    {
      schema: {
        querystring: mapQuerySchema,
        response: { 200: mapPointsDtoSchema, ...errorResponses },
      },
    },
    (request) => service.mapPoints(request.query),
  );
};
