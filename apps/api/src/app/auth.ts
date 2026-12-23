import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { prismaAdapter } from '@better-auth/prisma-adapter';
import rateLimit from '@fastify/rate-limit';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { hashPassword } from 'better-auth/crypto';
import { username } from 'better-auth/plugins/username';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { Prisma, type MemberScope, type PrismaClient } from '@day-r/db';
import type { StorageConfig } from '@day-r/queue';

import type { Database } from './database.ts';
import { PRIVATE_NO_STORE } from './http-cache.ts';
import { installRequestErrors } from './http-errors.ts';
import { invitationDigest } from './libraries.ts';
import { demoRoute } from './permissions.ts';
import { createPrivateLibrary } from './services/private-library.ts';

const credentials = z.strictObject({
  username: z.string().regex(/^[a-zA-Z0-9_.]{3,32}$/),
  password: z.string().min(12).max(128),
});
const claim = credentials.extend({ code: z.string().regex(/^[a-f0-9]{32}$/) });
const invitation = z.strictObject({ token: z.string().regex(/^[a-f0-9]{64}$/) });
const joinLibrary = invitation.extend({ registration: credentials.optional() });
const usernameChange = z.strictObject({
  currentPassword: credentials.shape.password,
  newUsername: credentials.shape.username,
});
const passwordChange = z
  .strictObject({
    currentPassword: credentials.shape.password,
    newPassword: credentials.shape.password,
  })
  .refine(({ currentPassword, newPassword }) => currentPassword !== newPassword);

async function signingSecret(root: string) {
  if (process.env.BETTER_AUTH_SECRET !== undefined)
    return z.string().min(32).parse(process.env.BETTER_AUTH_SECRET);
  const file = join(root, 'auth.secret');
  await mkdir(root, { recursive: true });
  try {
    await writeFile(file, randomBytes(48).toString('base64url'), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  }
  return z
    .string()
    .min(32)
    .parse(await readFile(file, 'utf8'));
}

function cookies(request: FastifyRequest) {
  return new Headers({ cookie: request.headers.cookie ?? '' });
}

function reject(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ error: { code, message } });
}

function newIdentity(username: string, password: string, id: string = randomUUID()) {
  return {
    id,
    username: username.toLowerCase(),
    displayUsername: username,
    name: username,
    email: `${id}@dayr.invalid`,
    accounts: {
      create: { id: randomUUID(), providerId: 'credential', accountId: id, password },
    },
  };
}

export async function installAuth(
  server: FastifyInstance,
  db: PrismaClient,
  storage: StorageConfig,
): Promise<Database['membership']> {
  const demo =
    z.enum(['true', 'false']).default('false').parse(process.env.DAYR_DEMO_MODE) === 'true';
  const guestPrefix = 'demo:';
  const guestLifetimeSeconds = 3600;
  const port = process.env.WEB_PORT ?? '1224';
  const origins = process.env.BETTER_AUTH_URL
    ? [new URL(process.env.BETTER_AUTH_URL).origin]
    : [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
  const origin = new URL(origins[0]);
  if (
    process.env.DAYR_DEV_TLS_PREFIX &&
    process.env.NODE_ENV !== 'production' &&
    origin.protocol === 'https:'
  ) {
    const local = new URL(origin);
    local.hostname = 'localhost';
    origins.push(local.origin);
  }
  if (
    origin.protocol !== 'https:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
  )
    throw new Error('BETTER_AUTH_URL requires HTTPS outside localhost');
  const auth = betterAuth({
    baseURL: origin.origin,
    ...(origin.protocol === 'https:' && origins.length > 1 && { trustedOrigins: origins }),
    secret: await signingSecret(storage.appDataRoot),
    database: prismaAdapter(db, { provider: 'postgresql', transaction: true }),
    user: { modelName: 'authUser' },
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
    plugins: [username({ maxUsernameLength: 32 })],
    session: {
      expiresIn: demo ? guestLifetimeSeconds : 7 * 86400,
      disableSessionRefresh: true,
      additionalFields: { activeLibraryId: { type: 'number', required: false, input: false } },
    },
    advanced: {
      cookiePrefix: demo ? 'dayr-demo' : 'dayr',
      useSecureCookies: origin.protocol === 'https:',
    },
  });

  async function membership(id: string, libraryId?: number | null): Promise<MemberScope | null> {
    const row = await db.libraryMember.findFirst({
      where: { libraryId: libraryId ?? undefined, User: { Identity: { id } } },
      orderBy: { libraryId: 'asc' },
      select: {
        userId: true,
        libraryId: true,
        role: true,
        User: { select: { systemAdmin: true } },
        Library: { select: { managedPath: true } },
      },
    });
    if (!row) return null;
    if (demo && (row.libraryId !== 1 || row.role !== 'VIEWER' || row.User.systemAdmin)) return null;
    const { User, Library, ...member } = row;
    return { ...member, demo, systemAdmin: User.systemAdmin, managedPath: Library.managedPath };
  }

  async function session(request: FastifyRequest) {
    const current = await auth.api.getSession({ headers: cookies(request) });
    if (!current || current.user.id.startsWith(guestPrefix) !== demo) return null;
    return current;
  }
  const unclaimed = async () =>
    !(await db.authUser.findUnique({
      where: { appUserId: 1 },
      select: { id: true },
    }));
  async function sendSession(
    reply: FastifyReply,
    id: string,
    name: string | null | undefined,
    expiresAt: Date,
    sessionId: string,
    activeLibraryId?: number | null,
  ) {
    // Only a session refresh can select a replacement after removal, never a media request.
    const member =
      (activeLibraryId && (await membership(id, activeLibraryId))) || (await membership(id));
    if (!member)
      return reply.send({
        setupRequired: false,
        user: null,
        unassigned: name,
        expiresAt: expiresAt.toISOString(),
      });
    if (member.libraryId !== activeLibraryId) {
      await db.session.update({
        where: { id: sessionId },
        data: { activeLibraryId: member.libraryId },
      });
    }
    return reply.send({
      setupRequired: false,
      user: {
        ...(demo && { demo: true }),
        username: name,
        userId: member.userId,
        libraryId: member.libraryId,
        role: member.role,
        systemAdmin: member.systemAdmin,
        managed: !!member.managedPath,
      },
      expiresAt: expiresAt.toISOString(),
    });
  }

  server.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', PRIVATE_NO_STORE);
    if (demo && !demoRoute(request.method, request.routeOptions.url))
      return reject(reply, 403, 'FORBIDDEN', 'Unavailable in demo mode');
    if (request.method === 'GET' || request.method === 'HEAD') return;
    const { origin } = request.headers;
    if (
      request.headers['x-dayr-request'] !== '1' ||
      (origin !== undefined && !origins.includes(origin))
    )
      return reject(reply, 403, 'FORBIDDEN', 'Request origin or header not allowed');
  });

  await server.register(rateLimit, { global: false });
  const limits = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, bodyLimit: 4096 };
  server.get('/api/v1/auth/session', async (request, reply) => {
    const current = await session(request);
    if (!current)
      return {
        setupRequired: !demo && (await unclaimed()),
        user: null,
        expiresAt: null,
        ...(demo && { demo: true }),
      };
    return sendSession(
      reply,
      current.user.id,
      current.user.displayUsername,
      current.session.expiresAt,
      current.session.id,
      current.session.activeLibraryId,
    );
  });

  async function login(body: z.infer<typeof credentials>, reply: FastifyReply) {
    try {
      const { headers, response } = await auth.api.signInUsername({ body, returnHeaders: true });
      const record = await db.session.findUniqueOrThrow({
        where: { token: response.token },
        select: { id: true, expiresAt: true },
      });
      reply.header('set-cookie', headers.getSetCookie());
      return sendSession(
        reply,
        response.user.id,
        response.user.displayUsername,
        record.expiresAt,
        record.id,
      );
    } catch (error) {
      if (error instanceof APIError && error.status === 'UNAUTHORIZED')
        return reject(reply, 401, 'INVALID_CREDENTIALS', 'Invalid username or password');
      throw error;
    }
  }

  if (demo) {
    const searchLimit = server.createRateLimit({
      max: 30,
      timeWindow: '1 minute',
      keyGenerator: () => 'demo-search',
    });
    server.addHook('preHandler', async (request, reply) => {
      if (request.routeOptions.url?.replace(/\/$/, '') !== '/api/v1/photos') return;
      const query = request.query;
      if (!query || typeof query !== 'object' || !('mode' in query) || !query.mode) return;
      const limit = await searchLimit(request);
      if (!limit.isAllowed && limit.isExceeded) {
        reply.header('Retry-After', limit.ttlInSeconds);
        return reject(reply, 429, 'RATE_LIMITED', 'Demo search limit reached');
      }
    });
    // Guest identities have a reserved ID prefix, never a user-chosen name.
    const purgeGuests = () =>
      db.user.deleteMany({
        where: {
          systemAdmin: false,
          Identity: {
            id: { startsWith: guestPrefix },
            createdAt: { lt: new Date(Date.now() - guestLifetimeSeconds * 1000) },
            sessions: { none: { expiresAt: { gt: new Date() } } },
          },
        },
      });
    await purgeGuests();
    const timer = setInterval(() => {
      void purgeGuests().catch((error: unknown) =>
        server.log.error(error, 'Demo guest cleanup failed'),
      );
    }, 600_000).unref();
    server.addHook('onClose', async () => {
      clearInterval(timer);
    });
    server.post('/api/v1/auth/demo', limits, async (request, reply) => {
      const current = await session(request);
      if (current)
        return sendSession(
          reply,
          current.user.id,
          current.user.displayUsername,
          current.session.expiresAt,
          current.session.id,
          current.session.activeLibraryId,
        );
      const username = `guest_${randomBytes(10).toString('hex')}`;
      const password = randomBytes(32).toString('hex');
      const identity = newIdentity(
        username,
        await hashPassword(password),
        guestPrefix + randomUUID(),
      );
      await db.$transaction(async (tx) => {
        const guest = await tx.user.create({
          data: {
            name: 'Guest',
            Identity: { create: { ...identity, displayUsername: 'Guest' } },
            Memberships: { create: { libraryId: 1, role: 'VIEWER' } },
          },
          select: { id: true },
        });
        // Seed the default administrator's pins on private copies, never on shared originals.
        const samples = await tx.album.findMany({
          where: { libraryId: 1, demoOwnerId: null },
          select: {
            title: true,
            coverId: true,
            featured: true,
            startDate: true,
            endDate: true,
            createdDay: true,
            createdAt: true,
            Pins: { where: { userId: 1 }, select: { pinnedAt: true } },
            AlbumPhoto: { select: { photoId: true, createdAt: true } },
          },
        });
        if (!samples.length) return;
        const links: Prisma.AlbumPhotoCreateManyInput[] = [];
        const pins: Prisma.AlbumPinCreateManyInput[] = [];
        const copies = samples.map(({ AlbumPhoto, Pins, ...album }) => {
          const albumId = randomBytes(6).toString('base64url');
          if (Pins[0]) pins.push({ userId: guest.id, albumId, pinnedAt: Pins[0].pinnedAt });
          for (const link of AlbumPhoto) links.push({ albumId, ...link });
          return { albumId, libraryId: 1, demoOwnerId: guest.id, ...album };
        });
        await tx.album.createMany({ data: copies });
        if (pins.length) await tx.albumPin.createMany({ data: pins });
        if (links.length) await tx.albumPhoto.createMany({ data: links });
      });
      return login({ username, password }, reply);
    });
  }

  server.post('/api/v1/auth/login', limits, async (request, reply) => {
    const result = credentials.safeParse(request.body);
    if (!result.success)
      return reject(reply, 400, 'VALIDATION_ERROR', 'Invalid credentials format');
    return login(result.data, reply);
  });

  server.post('/api/v1/auth/setup', limits, async (request, reply) => {
    const result = claim.safeParse(request.body);
    if (!result.success) return reject(reply, 400, 'VALIDATION_ERROR', 'Invalid setup details');
    if (!(await unclaimed())) return reject(reply, 409, 'ALREADY_CLAIMED', 'Already initialized');
    const { code, username, password } = result.data;
    const digest = createHash('sha256').update(code).digest('hex');
    const hashed = await hashPassword(password);
    const claimed = await db.$transaction(async (tx) => {
      const consumed = await tx.adminSetup.deleteMany({
        where: { userId: 1, digest, expiresAt: { gt: new Date() } },
      });
      if (!consumed.count) return false;
      await tx.user.update({
        where: {
          id: 1,
          systemAdmin: true,
          Identity: null,
          Memberships: { some: { libraryId: 1, role: 'OWNER' } },
        },
        data: {
          name: username,
          Identity: { create: newIdentity(username, hashed) },
        },
      });
      return true;
    });
    if (!claimed) return reject(reply, 401, 'INVALID_SETUP_CODE', 'Invalid or expired setup code');
    return login({ username, password }, reply);
  });

  server.post('/api/v1/auth/invitation', limits, async (request, reply) => {
    const parsed = invitation.safeParse(request.body);
    if (!parsed.success) return reject(reply, 400, 'INVALID_INVITATION', 'Invalid invitation');
    const row = await db.libraryInvitation.findUnique({
      where: { digest: invitationDigest(parsed.data.token), expiresAt: { gt: new Date() } },
      select: { Library: { select: { id: true, name: true } }, role: true },
    });
    if (!row) return reject(reply, 404, 'INVALID_INVITATION', 'Invitation unavailable');
    return {
      name: row.Library.name,
      role: row.role,
      primary: row.Library.id === 1 && row.Library.name === 'Default',
    };
  });

  server.post('/api/v1/auth/join', limits, async (request, reply) => {
    const parsed = joinLibrary.safeParse(request.body);
    if (!parsed.success)
      return reject(reply, 400, 'VALIDATION_ERROR', 'Invalid invitation details');
    const { registration, token } = parsed.data;
    const current = await session(request);
    if (current && registration)
      return reject(reply, 409, 'ALREADY_SIGNED_IN', 'Already signed in');
    if (!current && !registration) return reject(reply, 401, 'UNAUTHORIZED', 'Sign in required');
    const digest = invitationDigest(token);
    const invite = await db.libraryInvitation.findUnique({
      where: { digest, expiresAt: { gt: new Date() } },
    });
    if (!invite) return reject(reply, 404, 'INVALID_INVITATION', 'Invitation unavailable');
    const identity =
      registration && newIdentity(registration.username, await hashPassword(registration.password));
    try {
      const accepted = await db.$transaction(async (tx) => {
        // A conflict rolls back consumption, including a duplicate username or existing membership.
        const consumed = await tx.libraryInvitation.deleteMany({
          where: { id: invite.id, digest, expiresAt: { gt: new Date() } },
        });
        if (!consumed.count) return false;
        const { libraryId, role } = invite;
        if (identity) {
          await tx.user.create({
            data: {
              name: identity.name,
              Identity: { create: identity },
              Memberships: { create: { libraryId, role } },
            },
          });
        } else if (current) {
          const { appUserId } = await tx.authUser.findUniqueOrThrow({
            where: { id: current.user.id },
          });
          await tx.libraryMember.create({ data: { userId: appUserId, libraryId, role } });
          await tx.session.update({
            where: { id: current.session.id },
            data: { activeLibraryId: libraryId },
          });
        }
        return true;
      });
      if (!accepted) return reject(reply, 404, 'INVALID_INVITATION', 'Invitation unavailable');
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        return reject(reply, 409, registration ? 'USERNAME_TAKEN' : 'ALREADY_MEMBER', 'Conflict');
      throw error;
    }
    if (registration) return login(registration, reply);
    return { libraryId: invite.libraryId };
  });

  await server.register(async (libraries) => {
    installRequestErrors(libraries);
    libraries.post('/api/v1/libraries', limits, async (request, reply) => {
      const current = await session(request);
      if (!current) return reject(reply, 401, 'UNAUTHORIZED', 'Sign in required');
      const parsed = z
        .strictObject({
          name: z.string().trim().min(1).max(64),
          root: z.string().min(1).optional(),
          paths: z.array(z.string().min(1)).min(1).max(100).optional(),
        })
        .refine(({ root, paths }) => !(root && paths))
        .safeParse(request.body);
      if (!parsed.success) return reject(reply, 400, 'VALIDATION_ERROR', 'Invalid library name');
      const { appUser } = await db.authUser.findUniqueOrThrow({
        where: { id: current.user.id },
        select: { appUser: { select: { id: true, systemAdmin: true } } },
      });
      const { name, ...options } = parsed.data;
      if ((options.paths || options.root) && !appUser.systemAdmin)
        return reject(reply, 403, 'FORBIDDEN', 'Administrator required');
      const libraryId = await createPrivateLibrary(db, appUser.id, name, storage, options);
      await db.session.update({
        where: { id: current.session.id },
        data: { activeLibraryId: libraryId },
      });
      return { libraryId };
    });
  });

  server.post('/api/v1/libraries/switch', async (request, reply) => {
    const current = await session(request);
    if (!current) return reject(reply, 401, 'UNAUTHORIZED', 'Sign in required');
    const parsed = z
      .strictObject({ libraryId: z.number().int().positive() })
      .safeParse(request.body);
    if (!parsed.success) return reject(reply, 400, 'VALIDATION_ERROR', 'Invalid library');
    const { libraryId } = parsed.data;
    if (!(await membership(current.user.id, libraryId)))
      return reject(reply, 403, 'FORBIDDEN', 'Library membership required');
    await db.session.update({
      where: { id: current.session.id },
      data: { activeLibraryId: libraryId },
    });
    return { libraryId };
  });

  async function signOut(request: FastifyRequest, reply: FastifyReply) {
    const { headers } = await auth.api.signOut({ headers: cookies(request), returnHeaders: true });
    return reply.header('set-cookie', headers.getSetCookie()).code(204).send();
  }

  function changeError(reply: FastifyReply, error: unknown) {
    if (error instanceof APIError && error.body?.code === 'INVALID_PASSWORD')
      return reject(reply, 400, 'INVALID_CURRENT_PASSWORD', 'Incorrect current password');
    if (error instanceof APIError && error.status === 'UNAUTHORIZED')
      return reject(reply, 401, 'UNAUTHORIZED', 'Sign in required');
    throw error;
  }

  server.post('/api/v1/auth/change-username', limits, async (request, reply) => {
    const current = await session(request);
    if (!current) return reject(reply, 401, 'UNAUTHORIZED', 'Sign in required');
    if (!(await membership(current.user.id)))
      return reject(reply, 403, 'FORBIDDEN', 'Library membership required');
    const result = usernameChange.safeParse(request.body);
    if (!result.success || result.data.newUsername === current.user.displayUsername)
      return reject(reply, 400, 'VALIDATION_ERROR', 'Invalid username change');
    const { currentPassword, newUsername } = result.data;
    try {
      await auth.api.verifyPassword({
        headers: cookies(request),
        body: { password: currentPassword },
      });
    } catch (error) {
      return changeError(reply, error);
    }
    await db.authUser.update({
      where: { id: current.user.id },
      data: {
        username: newUsername.toLowerCase(),
        displayUsername: newUsername,
        name: newUsername,
        appUser: { update: { name: newUsername } },
      },
    });
    return sendSession(
      reply,
      current.user.id,
      newUsername,
      current.session.expiresAt,
      current.session.id,
      current.session.activeLibraryId,
    );
  });

  server.post('/api/v1/auth/change-password', limits, async (request, reply) => {
    const current = await session(request);
    if (!current) return reject(reply, 401, 'UNAUTHORIZED', 'Sign in required');
    if (!(await membership(current.user.id)))
      return reject(reply, 403, 'FORBIDDEN', 'Library membership required');
    const result = passwordChange.safeParse(request.body);
    if (!result.success) return reject(reply, 400, 'VALIDATION_ERROR', 'Invalid password change');
    try {
      await auth.api.changePassword({
        headers: cookies(request),
        body: { ...result.data, revokeOtherSessions: true },
      });
    } catch (error) {
      return changeError(reply, error);
    }
    // Better Auth issues a replacement session; DayR requires a fresh sign-in instead.
    await db.session.deleteMany({ where: { userId: current.user.id } });
    return signOut(request, reply);
  });

  server.post('/api/v1/auth/logout', async (request, reply) => {
    const current = await session(request);
    if (demo && current) {
      await db.user.deleteMany({
        where: { systemAdmin: false, Identity: { id: current.user.id } },
      });
    } else if (current) await db.session.deleteMany({ where: { id: current.session.id } });
    return signOut(request, reply);
  });

  return async (request: FastifyRequest) => {
    const current = await session(request);
    if (!current) return null;
    if (!current.session.activeLibraryId) return 'forbidden';
    return (await membership(current.user.id, current.session.activeLibraryId)) ?? 'forbidden';
  };
}
