import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

import { Prisma, SourceChangedError, SourceInUseError } from '@day-r/db';
import { errorResponseSchema } from '@day-r/dto';
import { StorageAccessError } from '@day-r/queue';

export const errorResponses = {
  400: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
  413: errorResponseSchema,
  415: errorResponseSchema,
  500: errorResponseSchema,
  503: errorResponseSchema,
};

export class NotFoundError extends Error {
  constructor(resource: string) {
    super(`${resource} not found`);
  }
}

export class BadRequestError extends Error {}
export class ManagedStorageError extends Error {
  readonly code:
    | 'NO_WRITABLE_ROOT'
    | 'DEFAULT_ROOT_REQUIRED'
    | 'ROOT_UNAVAILABLE'
    | 'ROOT_FULL'
    | 'RESERVED_DIRECTORY'
    | 'SOURCE_IN_USE'
    | 'CONFLICT';

  constructor(code: ManagedStorageError['code'], message: string = code, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}
export class ServiceUnavailableError extends Error {}
export class TagNameConflictError extends Error {
  constructor() {
    super('A tag with this name already exists');
  }
}

export function installErrorHandler(fastify: FastifyInstance) {
  fastify.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  installRequestErrors(fastify);
}

export function installRequestErrors(fastify: FastifyInstance) {
  fastify.setErrorHandler((error, request, reply) => {
    if (error instanceof ManagedStorageError) {
      return reply.code(409).send({ error: { code: error.code, message: error.message } });
    }
    if (error instanceof StorageAccessError) {
      const status = error.kind === 'invalid' ? 400 : error.kind === 'missing' ? 404 : 503;
      if (status === 503) request.log.error({ err: error }, 'Storage access failed');
      return reply.code(status).send({
        error: {
          code:
            status === 400
              ? 'INVALID_REQUEST'
              : status === 404
                ? 'NOT_FOUND'
                : 'STORAGE_UNAVAILABLE',
          message: error.message,
        },
      });
    }
    if (error instanceof BadRequestError) {
      return reply.code(400).send({ error: { code: 'INVALID_REQUEST', message: error.message } });
    }
    if (error instanceof SourceChangedError) {
      const code = error instanceof SourceInUseError ? 'SOURCE_IN_USE' : 'CONFLICT';
      return reply.code(409).send({ error: { code, message: error.message } });
    }
    if (error instanceof TagNameConflictError) {
      return reply.code(409).send({ error: { code: 'TAG_NAME_CONFLICT', message: error.message } });
    }
    if (error instanceof ServiceUnavailableError) {
      request.log.error({ err: error }, 'Queue submission failed');
      return reply.code(503).send({ error: { code: 'QUEUE_UNAVAILABLE', message: error.message } });
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Request validation failed' },
      });
    }

    if (error instanceof NotFoundError) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: error.message },
      });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2025') {
        return reply.code(404).send({
          error: { code: 'NOT_FOUND', message: 'Record not found' },
        });
      }
      if (error.code === 'P2002' || error.code === 'P2003') {
        return reply.code(409).send({
          error: { code: 'CONFLICT', message: 'A database constraint prevents this operation' },
        });
      }
    }

    if (error instanceof Error && 'statusCode' in error) {
      const status = error.statusCode;
      if (status === 429) {
        return reply
          .code(status)
          .send({ error: { code: 'RATE_LIMITED', message: 'Too many requests' } });
      }
      if (status === 400 || status === 413 || status === 415) {
        return reply.code(status).send({
          error: { code: 'INVALID_REQUEST', message: 'Invalid request body or content type' },
        });
      }
    }

    request.log.error({ err: error }, 'Request failed');
    return reply.code(500).send({
      error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' },
    });
  });
}
