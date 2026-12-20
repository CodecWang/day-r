import { createHash } from 'node:crypto';

import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import { type MemberScope, type Prisma, type PrismaClient, withMember } from '@day-r/db';

import { installErrorHandler } from './http-errors.ts';
import { installShares } from './shares.ts';

const shareId = '859a098d-f993-46ac-a751-42cd6ee36162';
const url = '/api/v1/albums/album001/shares';

function setup(role: MemberScope['role'] = 'OWNER') {
  const db = {
    authUser: {
      findFirst:
        vi.fn<(args: Prisma.AuthUserFindFirstArgs) => Promise<{ appUserId: number } | null>>(),
    },
    albumShare: {
      create: vi
        .fn<(args: Prisma.AlbumShareCreateArgs) => Promise<{ id: string }>>()
        .mockResolvedValue({ id: shareId }),
      delete: vi.fn<(args: Prisma.AlbumShareDeleteArgs) => Promise<void>>(),
      findMany: vi
        .fn<(args: Prisma.AlbumShareFindManyArgs) => Promise<unknown[]>>()
        .mockResolvedValue([]),
    },
    $queryRaw: vi.fn<(...args: unknown[]) => Promise<unknown[]>>().mockResolvedValue([]),
  };
  const server = Fastify();
  installErrorHandler(server);
  server.addHook('onRequest', (request, _, done) => {
    if (request.url.startsWith('/api/v1/public/')) return done();
    withMember({ userId: 2, libraryId: 7, role, systemAdmin: true }, done);
  });
  installShares(server, db as unknown as PrismaClient, process.cwd());
  return { db, server };
}

describe('read-only album shares', () => {
  it('does not let a system administrator acting as editor grant or revoke', async () => {
    const { server, db } = setup('EDITOR');
    expect((await server.inject({ method: 'POST', url, payload: { days: 1 } })).statusCode).toBe(
      404,
    );
    expect((await server.inject({ method: 'DELETE', url: `${url}/${shareId}` })).statusCode).toBe(
      404,
    );
    expect(db.albumShare.create).not.toHaveBeenCalled();
    expect(db.albumShare.delete).not.toHaveBeenCalled();
    await server.close();
  });

  it('only connects accounts outside the scoped library without adding membership', async () => {
    const { server, db } = setup();
    const payload = { username: 'Alice' };
    expect((await server.inject({ method: 'POST', url, payload })).statusCode).toBe(400);
    expect(db.authUser.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { username: 'alice', appUser: { Memberships: { none: { libraryId: 7 } } } },
      }),
    );
    db.authUser.findFirst.mockResolvedValue({ appUserId: 5 });
    expect((await server.inject({ method: 'POST', url, payload })).json()).toEqual({ id: shareId });
    expect(db.albumShare.create.mock.calls[0][0].data).toEqual({
      Album: { connect: { albumId: 'album001', libraryId: 7 } },
      Recipient: { connect: { id: 5 } },
    });
    await server.inject({ method: 'DELETE', url: `${url}/${shareId}` });
    expect(db.albumShare.delete.mock.calls[0][0].where).toEqual({
      id: shareId,
      Album: { albumId: 'album001', libraryId: 7 },
    });
    await server.close();
  });

  it('returns a one-time token but stores only its digest and a bounded expiry', async () => {
    const { server, db } = setup();
    for (const payload of [{}, { days: 0 }, { days: 31 }, { days: 1, username: 'Alice' }]) {
      expect((await server.inject({ method: 'POST', url, payload })).statusCode).toBe(400);
    }
    const start = Date.now();
    const { token } = (await server.inject({ method: 'POST', url, payload: { days: 1 } })).json();
    const digest = createHash('sha256').update(token).digest('hex');
    const { data } = db.albumShare.create.mock.calls[0][0];
    expect(data.digest).toBe(digest);
    expect(JSON.stringify(data)).not.toContain(token);
    expect(data.expiresAt).toBeInstanceOf(Date);
    const expiry = Number(data.expiresAt);
    expect(expiry).toBeGreaterThanOrEqual(start + 86_400_000);
    expect(expiry).toBeLessThanOrEqual(Date.now() + 86_400_000);

    const read = { method: 'POST', url: '/api/v1/public/shared', payload: { token } } as const;
    db.$queryRaw.mockResolvedValueOnce([{ title: 'Trip', photos: ['photo001'] }]);
    expect((await server.inject(read)).json()).toEqual({ title: 'Trip', photos: ['photo001'] });
    // A previously successful read must not authorize a subsequent preview.
    const preview = await server.inject({ ...read, url: `${read.url}/photo001/preview` });
    expect(preview.statusCode).toBe(404);
    expect(preview.body).not.toContain(token);
    for (const call of db.$queryRaw.mock.calls) {
      const params = JSON.stringify(call);
      expect(params).toContain(digest);
      expect(params).not.toContain(token);
      expect(params).toContain('CURRENT_TIMESTAMP');
      expect(params).toContain('trashedAt');
      expect(params).toContain('ContentSourceExclusion');
    }
    await server.close();
  });
});
