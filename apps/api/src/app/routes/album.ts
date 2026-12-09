import {
  albumCoverBodySchema,
  albumCreateBodySchema,
  albumDeleteBodySchema,
  albumDtoSchema,
  albumGroupsDtoSchema,
  albumListQuerySchema,
  albumParamsSchema,
  albumPhotosBodySchema,
  albumUpdateBodySchema,
  batchResultSchema,
  photoGroupsDtoSchema,
  photoListQuerySchema,
} from '@day-r/dto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errorResponses } from '../http-errors.ts';
import type { AlbumService } from '../services/album.ts';
import type { PhotoService } from '../services/photo.ts';

export const albumRoutes: FastifyPluginAsyncZod<{
  service: AlbumService;
  photoService: PhotoService;
}> = async (api, { service, photoService }) => {
  api.get(
    '/',
    {
      schema: {
        querystring: albumListQuerySchema,
        response: { 200: albumGroupsDtoSchema, ...errorResponses },
      },
    },
    (request) => service.list(request.query),
  );

  api.post(
    '/',
    {
      schema: {
        body: albumCreateBodySchema,
        response: { 201: albumDtoSchema, ...errorResponses },
      },
    },
    async (request, reply) => reply.code(201).send(await service.create(request.body)),
  );

  api.delete(
    '/',
    {
      schema: {
        body: albumDeleteBodySchema,
        response: { 200: batchResultSchema, ...errorResponses },
      },
    },
    (request) => service.deleteByAlbumIds(request.body.albumIds),
  );

  api.get(
    '/:albumId',
    {
      schema: {
        params: albumParamsSchema,
        response: { 200: albumDtoSchema, ...errorResponses },
      },
    },
    (request) => service.findByAlbumId(request.params.albumId),
  );

  api.put(
    '/:albumId',
    {
      schema: {
        params: albumParamsSchema,
        body: albumUpdateBodySchema,
        response: { 200: albumDtoSchema, ...errorResponses },
      },
    },
    (request) => service.update(request.params.albumId, request.body),
  );

  api.put(
    '/:albumId/cover',
    {
      schema: {
        params: albumParamsSchema,
        body: albumCoverBodySchema,
        response: { 200: albumDtoSchema, ...errorResponses },
      },
    },
    (request) => service.setCover(request.params.albumId, request.body.photoId),
  );

  api.get(
    '/:albumId/photos',
    {
      schema: {
        params: albumParamsSchema,
        querystring: photoListQuerySchema,
        response: { 200: photoGroupsDtoSchema, ...errorResponses },
      },
    },
    (request) => photoService.list(request.query, request.params.albumId),
  );

  api.post(
    '/:albumId/photos',
    {
      schema: {
        params: albumParamsSchema,
        body: albumPhotosBodySchema,
        response: { 200: batchResultSchema, ...errorResponses },
      },
    },
    (request) => service.addPhotos(request.params.albumId, request.body.photoIds),
  );

  api.delete(
    '/:albumId/photos',
    {
      schema: {
        params: albumParamsSchema,
        body: albumPhotosBodySchema,
        response: { 200: batchResultSchema, ...errorResponses },
      },
    },
    (request) => service.removePhotos(request.params.albumId, request.body.photoIds),
  );
};
