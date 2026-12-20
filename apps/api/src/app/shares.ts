import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import type { PrismaClient } from '@day-r/db';
import { idSchema, shareCreateSchema, shareTokenSchema } from '@day-r/dto';

import { BadRequestError, NotFoundError } from './http-errors.ts';
import { createShareService } from './services/shares.ts';

const manage = '/api/v1/albums/:albumId/shares';
const received = '/api/v1/shared';
const anonymous = '/api/v1/public/shared';

function valid<T>(schema: z.ZodType<T>, value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) throw new NotFoundError('Share');
  return result.data;
}

export function installShares(server: FastifyInstance, db: PrismaClient, root: string) {
  const shares = createShareService(db, root);
  const smallBody = { bodyLimit: 1024 };
  const sendPreview = async (
    reply: FastifyReply,
    access: { token: string } | { shareId: string },
    photoId: string,
  ) => {
    const stream = await shares.preview(access, valid(idSchema, photoId));
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .type('image/avif')
      .send(stream);
  };

  server.get<{ Params: { albumId: string } }>(manage, ({ params }) =>
    shares.list(valid(idSchema, params.albumId)),
  );
  server.post<{ Params: { albumId: string } }>(manage, smallBody, async ({ params, body }) => {
    const parsed = shareCreateSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestError('Invalid share details');
    return shares.create(valid(idSchema, params.albumId), parsed.data);
  });
  server.delete<{ Params: { albumId: string; shareId: string } }>(
    `${manage}/:shareId`,
    async ({ params }, reply) => {
      await shares.revoke(valid(idSchema, params.albumId), valid(z.uuid(), params.shareId));
      return reply.code(204).send();
    },
  );
  server.get(received, () => shares.received());
  server.get<{ Params: { shareId: string } }>(`${received}/:shareId`, ({ params }) =>
    shares.gallery({ shareId: valid(z.uuid(), params.shareId) }),
  );
  server.get<{ Params: { shareId: string; photoId: string } }>(
    `${received}/:shareId/:photoId/preview`,
    ({ params }, reply) =>
      sendPreview(reply, { shareId: valid(z.uuid(), params.shareId) }, params.photoId),
  );
  server.post(anonymous, smallBody, ({ body }) => shares.gallery(valid(shareTokenSchema, body)));
  server.post<{ Params: { photoId: string } }>(
    `${anonymous}/:photoId/preview`,
    smallBody,
    ({ body, params }, reply) => sendPreview(reply, valid(shareTokenSchema, body), params.photoId),
  );
}
