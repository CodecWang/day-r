import { join } from 'node:path';

import multipart from '@fastify/multipart';
import type { FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';

import { currentMember, withMember, type PrismaClient } from '@day-r/db';
import {
  photoSuggestionsQuerySchema,
  semanticQuerySchema,
  semanticSettingsSchema,
  semanticStatusSchema,
  type SemanticStatus,
} from '@day-r/dto';
import {
  cleanupResources,
  getAppDataPaths,
  type StorageConfig,
  InvalidSemanticModel,
  semanticFilesPresent,
  verifySemanticModel,
} from '@day-r/queue';

import type { Database } from './database.ts';
import { PRIVATE_NO_STORE } from './http-cache.ts';
import { errorResponses, installErrorHandler } from './http-errors.ts';
import { installLibraries } from './libraries.ts';
import { permitted } from './permissions.ts';
import { albumRoutes } from './routes/album.ts';
import { contentSourceRoutes } from './routes/content-sources.ts';
import { deletionRoutes } from './routes/deletion.ts';
import { downloadRoutes } from './routes/downloads.ts';
import { ingestionRoutes } from './routes/ingestion.ts';
import { mapRoutes } from './routes/map.ts';
import { peopleRoutes } from './routes/people.ts';
import { photoRoutes } from './routes/photo.ts';
import { storageRoutes } from './routes/storage.ts';
import { tagRoutes } from './routes/tag.ts';
import { createAlbumService } from './services/album.ts';
import { createContentSourceService } from './services/content-sources.ts';
import { createIngestionService, type IngestionOptions } from './services/ingestion.ts';
import { createMapData } from './services/map-data.ts';
import { createPhotoService } from './services/photo.ts';
import { parseSemanticQuery } from './services/semantic-query.ts';
import { createStorageService } from './services/storage.ts';
import { createTagService } from './services/tag.ts';
import { installShares } from './shares.ts';

export interface AppOptions {
  database: Database;
  client?: PrismaClient;
  storage: StorageConfig;
  ingestion?: IngestionOptions;
}

function publicRoute(method: string, route: string | undefined) {
  return (
    route === '/health' ||
    (method === 'POST' &&
      (route === '/api/v1/public/shared' || route === '/api/v1/public/shared/:photoId/preview'))
  );
}

export async function app(fastify: FastifyInstance, options: AppOptions) {
  const storageService = createStorageService(
    options.storage,
    options.database.library,
    options.client,
  );
  const paths = getAppDataPaths(options.storage.appDataRoot);

  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);
  installErrorHandler(fastify);
  fastify.addHook('onSend', async (_, reply, payload) => {
    if (reply.statusCode >= 400 || !reply.hasHeader('Cache-Control')) {
      reply.header('Cache-Control', PRIVATE_NO_STORE);
    }
    return payload;
  });
  fastify.addHook('onRequest', (request, reply, done) => {
    if (publicRoute(request.method, request.routeOptions.url)) return done();
    void options.database.membership(request).then((member) => {
      if (!member) {
        reply.code(401).send({ error: { code: 'UNAUTHORIZED', message: 'Sign in required' } });
        return;
      }
      if (member === 'forbidden') {
        reply
          .code(403)
          .send({ error: { code: 'MEMBERSHIP_REQUIRED', message: 'Library membership required' } });
        return;
      }
      const expected = request.headers['x-dayr-library'];
      if (expected !== undefined && expected !== String(member.libraryId)) {
        reply.code(409).send({ error: { code: 'LIBRARY_CHANGED', message: 'Library changed' } });
        return;
      }
      withMember(member, done);
    }, done);
  });
  fastify.addHook('preHandler', async (request, reply) => {
    const route = request.routeOptions.url;
    if (!route || publicRoute(request.method, route)) return;
    if (!permitted(currentMember(), request.method, route, request.body))
      return reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'Permission denied' } });
  });
  if (options.client) {
    installLibraries(fastify, options.client, options.storage, options.database.library);
    installShares(fastify, options.client, paths.root);
  }
  await fastify.register(downloadRoutes, {
    prefix: '/api/v1',
    daos: options.database.daos,
    storage: options.storage,
  });
  await fastify.register(deletionRoutes, {
    prefix: '/api/v1',
    service: options.database.deletion,
    cleanup: () =>
      cleanupResources(options.database.library, paths.root, (error, message) =>
        fastify.log.warn({ err: error }, message),
      ),
  });
  await fastify.register(peopleRoutes, {
    prefix: '/api/v1/people',
    dataRoot: paths.root,
    service: options.database.people,
    publish: options.ingestion?.publish,
  });
  const semantic = options.database.semantic;
  const models = join(paths.root, 'models');
  async function modelStatus(status: SemanticStatus) {
    if (currentMember().role !== 'OWNER') return status;
    const [installed, records] = await Promise.all([
      semanticFilesPresent(models),
      semantic.recordCount(),
    ]);
    return { ...status, installed, records };
  }
  const response = { 200: semanticStatusSchema, ...errorResponses };
  fastify
    .withTypeProvider<ZodTypeProvider>()
    .get('/api/v1/semantic', { schema: { response } }, async () => {
      return modelStatus(await semantic.status());
    });
  fastify
    .withTypeProvider<ZodTypeProvider>()
    .patch(
      '/api/v1/semantic',
      { schema: { body: semanticSettingsSchema, response } },
      async (request, reply) => {
        if (request.body.action === 'enable') {
          try {
            await verifySemanticModel(models);
          } catch (error) {
            if (!(error instanceof InvalidSemanticModel)) throw error;
            return reply
              .code(400)
              .send({ error: { code: 'INVALID_SEMANTIC_MODEL', message: error.message } });
          }
        }
        const status = await semantic.configure(request.body.action);
        void options.ingestion?.publish?.();
        return modelStatus(status);
      },
    );
  await fastify.register(tagRoutes, {
    prefix: '/api/v1/tags',
    service: createTagService(options.database),
  });
  fastify.get('/health', async () => ({ status: 'ok' }));
  const maps = await createMapData(paths.root);
  fastify.withTypeProvider<ZodTypeProvider>().get(
    '/api/v1/semantic/parse',
    {
      schema: {
        querystring: photoSuggestionsQuerySchema,
        response: { 200: semanticQuerySchema, ...errorResponses },
      },
    },
    async (request) => {
      const [places, people] = await Promise.all([
        maps.places(),
        options.database.people.searchNames(),
      ]);
      return parseSemanticQuery(request.query.q, places?.labels ?? [], people);
    },
  );
  fastify.addHook('onClose', () => maps.packages.close());
  const photoService = createPhotoService(options.database, maps.places, options.storage);
  await fastify.register(mapRoutes, { prefix: '/api/v1/map', service: photoService, maps });
  await fastify.register(photoRoutes, {
    prefix: '/api/v1/photos',
    service: photoService,
  });
  await fastify.register(albumRoutes, {
    prefix: '/api/v1/albums',
    service: createAlbumService(options.database),
    photoService,
  });
  await fastify.register(contentSourceRoutes, {
    prefix: '/api/v1/content-sources',
    service: createContentSourceService(
      options.database,
      storageService,
      paths.root,
      (error, message) => fastify.log.warn({ err: error }, message),
    ),
  });
  await fastify.register(storageRoutes, {
    prefix: '/api/v1/storage',
    service: storageService,
    maps,
  });

  if (options.ingestion) {
    await fastify.register(multipart, {
      limits: { fileSize: 50 * 1024 * 1024, files: 10, fields: 2, parts: 12 },
    });
    await fastify.register(ingestionRoutes, {
      prefix: '/api/v1/photos',
      service: createIngestionService(
        options.database,
        options.ingestion,
        storageService,
        paths.root,
      ),
      mediaRoot: paths.root,
      listen: options.ingestion.listen,
      membership: options.database.membership,
    });
  }
}
