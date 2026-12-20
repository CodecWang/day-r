import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import { currentMember } from '@day-r/db';
import {
  downloadParamsSchema,
  photoParamsSchema,
  prepareDownloadSchema,
  preparedDownloadSchema,
} from '@day-r/dto';
import { libraryStorage, type StorageConfig } from '@day-r/queue';

import type { ApiDaos } from '../database.ts';
import { errorResponses, NotFoundError } from '../http-errors.ts';
import { createDownloads, reopen, safeName, streamArchive } from '../services/downloads.ts';
import { openOriginal } from '../services/originals.ts';

function attachment(reply: FastifyReply, filename: string) {
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16)}`,
  );
  reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encoded}`);
  reply.header('X-Content-Type-Options', 'nosniff');
}

function byteRange(header: string, size: number) {
  const parts = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!parts || (!parts[1] && !parts[2])) return null;
  const start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]));
  const end = parts[1] && parts[2] ? Math.min(size - 1, Number(parts[2])) : size - 1;
  return start <= end ? { start, end } : null;
}

async function sendOriginal(
  request: FastifyRequest,
  reply: FastifyReply,
  file: NonNullable<Awaited<ReturnType<typeof openOriginal>>>,
  filename = safeName(file.filename),
) {
  const { handle, size, hash } = file;
  const etag = `"${hash}"`;
  const { range, 'if-range': validator } = request.headers;
  reply.header('Accept-Ranges', 'bytes').header('ETag', etag);
  let start = 0;
  let end = size - 1;
  if (range && request.method === 'GET' && (!validator || validator === etag)) {
    const slice = byteRange(range, size);
    if (!slice) {
      await handle.close();
      return reply.code(416).header('Content-Range', `bytes */${size}`).send();
    }
    ({ start, end } = slice);
    reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  attachment(reply, filename);
  reply.type('application/octet-stream').header('Content-Length', end - start + 1);
  if (request.method === 'HEAD' || !size || reply.raw.destroyed) {
    await handle.close();
    return reply.send();
  }
  return reply.send(handle.createReadStream({ start, end }));
}

function busy(reply: FastifyReply) {
  return reply.code(429).send({
    error: { code: 'DOWNLOAD_BUSY', message: 'Too many downloads. Try again later.' },
  });
}

export const downloadRoutes: FastifyPluginAsyncZod<{
  daos: ApiDaos;
  storage: StorageConfig;
}> = async (api, { daos, storage }) => {
  const downloads = createDownloads(daos);
  function resolver(reply: FastifyReply) {
    const controller = new AbortController();
    reply.raw.once('close', () => controller.abort());
    const scoped = libraryStorage(storage, currentMember().managedPath);
    return (id: string) => openOriginal(daos, id, scoped, controller.signal);
  }
  const active = new Map<number, number>();
  let total = 0;
  api.addHook('preHandler', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const { userId } = currentMember();
    const count = active.get(userId) ?? 0;
    if (count >= 4 || total >= 16) return busy(reply);
    active.set(userId, count + 1);
    total++;
    reply.raw.once('close', () => {
      total--;
      const remaining = (active.get(userId) ?? 1) - 1;
      if (remaining) active.set(userId, remaining);
      else active.delete(userId);
    });
  });

  api.route({
    method: ['HEAD', 'GET'],
    url: '/photos/:photoId/download',
    schema: { params: photoParamsSchema },
    handler: async (request, reply) => {
      const file = await resolver(reply)(request.params.photoId);
      if (!file) throw new NotFoundError('Original');
      return sendOriginal(request, reply, file);
    },
  });
  api.post(
    '/downloads',
    {
      schema: {
        body: prepareDownloadSchema,
        response: { 200: preparedDownloadSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const result = await downloads.prepare(request.body, resolver(reply));
      if (result === 'busy') return busy(reply);
      if (result === 'limit') {
        return reply.code(413).send({
          error: { code: 'DOWNLOAD_LIMIT', message: 'Select at most 100 photos and 1 GiB' },
        });
      }
      return result;
    },
  );
  api.get(
    '/downloads/:downloadId/file',
    { exposeHeadRoute: false, schema: { params: downloadParamsSchema } },
    async (request, reply) => {
      const { filename, entries } = downloads.get(request.params.downloadId);
      if (entries.length === 1) {
        return sendOriginal(request, reply, await reopen(resolver(reply), entries[0]), filename);
      }
      attachment(reply, filename);
      reply.type('application/zip');
      return reply.send(streamArchive(resolver(reply), entries));
    },
  );
};
