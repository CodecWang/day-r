import { createHash, randomBytes } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { currentMember, type Library, type PrismaClient } from '@day-r/db';
import { storageLabels } from '@day-r/dto';
import { storageDisplayPath, type StorageConfig } from '@day-r/queue';

import { NotFoundError } from './http-errors.ts';
import { deleteLibrary, deletionPreview, transferLibrary } from './services/library-lifecycle.ts';
import { storageLocations, setDefaultRoot } from './services/private-library.ts';

const memberRole = z.strictObject({ role: z.enum(['EDITOR', 'VIEWER']) });
const memberParams = z.strictObject({ userId: z.coerce.number().int().positive() });

export function invitationDigest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function installLibraries(
  server: FastifyInstance,
  db: PrismaClient,
  storage: StorageConfig,
  library: Library,
) {
  const api = server.withTypeProvider<ZodTypeProvider>();
  api.get('/api/v1/libraries', async () => {
    const { userId, libraryId, systemAdmin } = currentMember();
    const rows = await db.libraryMember.findMany({
      where: { userId },
      select: {
        role: true,
        Library: {
          select: {
            id: true,
            name: true,
            managedPath: true,
            _count: { select: { Members: true } },
            Sources: { select: { path: true, enabled: true }, orderBy: { id: 'asc' } },
          },
        },
      },
      orderBy: { libraryId: 'asc' },
    });
    return {
      currentId: libraryId,
      libraries: rows.map(({ role, Library: row }) => {
        const paths = row.Sources.map(({ path }) => storageDisplayPath(storage, path));
        const labels = systemAdmin ? paths : storageLabels(paths);
        return {
          id: row.id,
          name: row.name,
          role,
          memberCount: row._count.Members,
          sources: row.Sources.map(({ path, enabled }, i) => ({
            label: labels[i],
            enabled,
            managed: path === row.managedPath,
          })),
        };
      }),
    };
  });

  api.get('/api/v1/storage/locations', async () => {
    const locations = await storageLocations(db, storage);
    const retained = await db.retainedLibrary.findMany({ orderBy: { id: 'asc' } });
    return {
      ...locations,
      retained: retained.map((row) => ({ ...row, path: storageDisplayPath(storage, row.path) })),
    };
  });
  api.put(
    '/api/v1/storage/locations',
    { schema: { body: z.strictObject({ path: z.string().min(1) }) } },
    async (request) => {
      await setDefaultRoot(db, storage, request.body.path);
      return { ok: true };
    },
  );
  const name = z.string().trim().min(1).max(64);
  api.patch(
    '/api/v1/libraries/current',
    { schema: { body: z.strictObject({ name }) } },
    async (request) => {
      const { libraryId, userId } = currentMember();
      await db.library.update({
        where: { id: libraryId, Members: { some: { userId, role: 'OWNER' } } },
        data: { name: request.body.name },
      });
      return { ok: true };
    },
  );
  api.post('/api/v1/libraries/leave', async () => {
    const { userId, libraryId } = currentMember();
    await db.libraryMember.delete({
      where: { userId_libraryId: { userId, libraryId }, role: { not: 'OWNER' } },
    });
    return { ok: true };
  });
  api.post(
    '/api/v1/libraries/transfer',
    { schema: { body: z.strictObject({ userId: z.int().positive() }) } },
    async (request) => {
      await transferLibrary(db, request.body.userId);
      return { ok: true };
    },
  );
  api.get('/api/v1/libraries/deletion-preview', async () => deletionPreview(db));
  api.delete(
    '/api/v1/libraries/current',
    {
      schema: {
        body: z.strictObject({
          name: z.string().min(1).max(64),
          deleteManaged: z.boolean().default(false),
        }),
      },
    },
    async (request) => deleteLibrary(db, library, storage, request.body, request.log),
  );

  api.get('/api/v1/libraries/members', async () => {
    const { userId, libraryId } = currentMember();
    const [members, invitations] = await Promise.all([
      db.libraryMember.findMany({
        where: { libraryId },
        select: { userId: true, role: true, User: { select: { name: true } } },
        orderBy: { userId: 'asc' },
      }),
      db.libraryInvitation.findMany({
        where: { libraryId, expiresAt: { gt: new Date() } },
        select: { id: true, role: true, expiresAt: true },
        orderBy: { expiresAt: 'desc' },
      }),
    ]);
    return {
      userId,
      members: members.map(({ User, ...member }) => ({ ...member, username: User.name })),
      invitations,
    };
  });

  api.post('/api/v1/libraries/invitations', { schema: { body: memberRole } }, async (request) => {
    const { libraryId } = currentMember();
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 86400_000);
    await db.libraryInvitation.deleteMany({ where: { libraryId, expiresAt: { lte: new Date() } } });
    await db.libraryInvitation.create({
      data: { libraryId, role: request.body.role, digest: invitationDigest(token), expiresAt },
    });
    return { token, expiresAt };
  });

  api.delete(
    '/api/v1/libraries/invitations/:id',
    {
      schema: { params: z.strictObject({ id: z.uuid() }) },
    },
    async (request) => {
      await db.libraryInvitation.delete({
        where: { id: request.params.id, libraryId: currentMember().libraryId },
      });
      return { ok: true };
    },
  );

  api.patch(
    '/api/v1/libraries/members/:userId',
    {
      schema: { params: memberParams, body: memberRole },
    },
    async (request) => {
      const { count } = await db.libraryMember.updateMany({
        where: {
          libraryId: currentMember().libraryId,
          userId: request.params.userId,
          role: { not: 'OWNER' },
        },
        data: { role: request.body.role },
      });
      if (!count) throw new NotFoundError('Member');
      return { ok: true };
    },
  );

  api.delete(
    '/api/v1/libraries/members/:userId',
    { schema: { params: memberParams } },
    async (request) => {
      const { count } = await db.libraryMember.deleteMany({
        where: {
          libraryId: currentMember().libraryId,
          userId: request.params.userId,
          role: { not: 'OWNER' },
        },
      });
      if (!count) throw new NotFoundError('Member');
      return { ok: true };
    },
  );
}
