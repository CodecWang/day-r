import type { FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { Database } from './database.ts';
import { installErrorHandler } from './http-errors.ts';
import { albumRoutes } from './routes/album.ts';
import { photoRoutes } from './routes/photo.ts';
import { settingRoutes } from './routes/setting.ts';
import { createAlbumService } from './services/album.ts';
import { createPhotoService } from './services/photo.ts';
import { createSettingService } from './services/setting.ts';
import { createIngestionService, type IngestionOptions } from './services/ingestion.ts';
import { ingestionRoutes } from './routes/ingestion.ts';
import { createStorageConfig, mediaPaths, type StorageConfig } from '@day-r/queue';
import { createStorageService } from './services/storage.ts';
import { storageRoutes } from './routes/storage.ts';

export interface AppOptions {
  database: Database;
  storage: StorageConfig;
  ingestion?: IngestionOptions;
}

export async function app(fastify: FastifyInstance, options: AppOptions) {
  const config = createStorageConfig(options.storage);
  const storage = createStorageService(config);
  const paths = mediaPaths(config.data.mountPath ?? config.data.path);
  fastify.setValidatorCompiler(validatorCompiler);
  fastify.setSerializerCompiler(serializerCompiler);
  installErrorHandler(fastify);
  fastify.get('/health', async () => ({ status: 'ok' }));

  await fastify.register(photoRoutes, {
    prefix: '/api/v1/photos',
    service: createPhotoService(options.database),
  });
  await fastify.register(albumRoutes, {
    prefix: '/api/v1/albums',
    service: createAlbumService(options.database),
    photoService: createPhotoService(options.database),
  });
  await fastify.register(settingRoutes, {
    prefix: '/api/v1/settings',
    service: createSettingService(options.database, storage),
  });
  await fastify.register(storageRoutes, { prefix: '/api/v1/storage', service: storage });
  if (options.ingestion) {
    await fastify.register(multipart, {
      limits: { fileSize: 50 * 1024 * 1024, files: 10, fields: 2, parts: 12 },
    });
    await fastify.register(ingestionRoutes, {
      prefix: '/api/v1/photos',
      service: createIngestionService(options.database, options.ingestion, storage, paths.root),
      mediaRoot: paths.root,
    });
  }
}
