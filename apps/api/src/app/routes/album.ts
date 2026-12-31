import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import {
  albumCoverBodySchema,
  albumCreateBodySchema,
  albumDatesSchema,
  albumDeleteBodySchema,
  albumDtoSchema,
  albumListDtoSchema,
  albumListQuerySchema,
  albumParamsSchema,
  albumPhotosBodySchema,
  albumPhotoPickerDtoSchema,
  albumPhotosPatchBodySchema,
  albumPhotosPatchResultSchema,
  albumUpdateBodySchema,
  batchResultSchema,
  photoListDtoSchema,
  photoFilterOptionsDtoSchema,
  photoListQuerySchema,
  photoTimelineDtoSchema,
  photoTimelineQuerySchema,
} from '@day-r/dto';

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
        response: { 200: albumListDtoSchema, ...errorResponses },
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
    '/:albumId/capture-range',
    {
      schema: {
        params: albumParamsSchema,
        response: { 200: albumDatesSchema, ...errorResponses },
      },
    },
    (request) => service.captureRange(request.params.albumId),
  );

  api.get(
    '/:albumId/photos',
    {
      schema: {
        params: albumParamsSchema,
        querystring: photoListQuerySchema,
        response: { 200: photoListDtoSchema, ...errorResponses },
      },
    },
    (request) => photoService.list(request.query, request.params.albumId),
  );

  api.get(
    '/:albumId/photos/filter-options',
    {
      schema: {
        params: albumParamsSchema,
        response: { 200: photoFilterOptionsDtoSchema, ...errorResponses },
      },
    },
    (request) => photoService.filterOptions(request.params.albumId),
  );

  api.get(
    '/:albumId/photos/timeline',
    {
      schema: {
        params: albumParamsSchema,
        querystring: photoTimelineQuerySchema,
        response: { 200: photoTimelineDtoSchema, ...errorResponses },
      },
    },
    (request) => photoService.timeline(request.query, request.params.albumId),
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

  api.get(
    '/:albumId/photo-picker',
    {
      schema: {
        params: albumParamsSchema,
        querystring: photoListQuerySchema,
        response: { 200: albumPhotoPickerDtoSchema, ...errorResponses },
      },
    },
    async (request) => {
      const page = await photoService.list(request.query);
      const membership = await service.photoMembership(
        request.params.albumId,
        page.groups.flatMap((group) => group.photos.map((photo) => photo.photoId)),
        page.total !== undefined,
      );
      return { ...page, ...membership };
    },
  );

  api.patch(
    '/:albumId/photos',
    {
      schema: {
        params: albumParamsSchema,
        body: albumPhotosPatchBodySchema,
        response: { 200: albumPhotosPatchResultSchema, ...errorResponses },
      },
    },
    (request) => service.patchPhotos(request.params.albumId, request.body),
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
