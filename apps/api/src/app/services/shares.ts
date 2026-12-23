import { createHash, randomBytes } from 'node:crypto';
import { open, realpath } from 'node:fs/promises';

import { currentMember, Prisma, type PrismaClient, userId, visibleFileSql } from '@day-r/db';
import type { ShareCreate } from '@day-r/dto';
import { getAppDataPaths, resolveWithin } from '@day-r/queue';

import { BadRequestError, NotFoundError } from '../http-errors.ts';

type Access = { token: string } | { shareId: string };
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

function ownerAlbum(albumId: string) {
  const { libraryId, role } = currentMember();
  if (role !== 'OWNER') throw new NotFoundError('Album');
  return { albumId, libraryId, demoOwnerId: null };
}

// A single snapshot checks the grant, album membership and source visibility,
// including when the recipient's active library is different from the album's.
function authorizedAlbum(access: Access) {
  const grant =
    'token' in access
      ? Prisma.sql`s.digest = ${digest(access.token)} AND s."recipientId" IS NULL
                   AND s."expiresAt" > CURRENT_TIMESTAMP`
      : Prisma.sql`s.id = ${access.shareId} AND s."recipientId" = ${userId()}
                   AND s.digest IS NULL AND s."expiresAt" IS NULL`;
  return Prisma.sql`SELECT a."albumId", a."libraryId", a.title
    FROM "AlbumShare" s JOIN "Album" a ON a."albumId" = s."albumId"
    WHERE ${grant}`;
}

const visibleMember = Prisma.sql`p."libraryId" = a."libraryId" AND p."trashedAt" IS NULL
  AND ${visibleFileSql()}`;

export function createShareService(db: PrismaClient, root: string) {
  return {
    async list(albumId: string) {
      const { Shares } = await db.album.findUniqueOrThrow({
        where: ownerAlbum(albumId),
        select: {
          Shares: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              expiresAt: true,
              createdAt: true,
              Recipient: { select: { Identity: { select: { displayUsername: true } } } },
            },
          },
        },
      });
      return Shares.map(({ id, expiresAt, createdAt, Recipient }) => ({
        id,
        username: Recipient?.Identity?.displayUsername ?? null,
        expiresAt: expiresAt?.toISOString() ?? null,
        createdAt: createdAt.toISOString(),
      }));
    },

    async create(albumId: string, input: ShareCreate) {
      const where = ownerAlbum(albumId);
      const Album = { connect: where };
      if ('username' in input) {
        const recipient = await db.authUser.findFirst({
          where: {
            username: input.username.toLowerCase(),
            appUser: { Memberships: { none: { libraryId: where.libraryId } } },
          },
          select: { appUserId: true },
        });
        if (!recipient) throw new BadRequestError('Select an account outside this library');
        return db.albumShare.create({
          data: { Album, Recipient: { connect: { id: recipient.appUserId } } },
          select: { id: true },
        });
      }
      const token = randomBytes(32).toString('base64url');
      const { id } = await db.albumShare.create({
        data: {
          Album,
          digest: digest(token),
          expiresAt: new Date(Date.now() + input.days * 86_400_000),
        },
        select: { id: true },
      });
      return { id, token };
    },

    async revoke(albumId: string, id: string) {
      await db.albumShare.delete({
        where: { id, Album: ownerAlbum(albumId) },
        select: { id: true },
      });
    },

    async received() {
      const rows = await db.albumShare.findMany({
        where: { recipientId: userId(), digest: null, expiresAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, Album: { select: { title: true } } },
      });
      return rows.map(({ id, Album }) => ({ id, title: Album.title }));
    },

    async gallery(access: Access) {
      const [gallery] = await db.$queryRaw<{ title: string; photos: string[] }[]>`
        SELECT a.title, ARRAY(
          SELECT p."photoId"
          FROM "AlbumPhoto" ap JOIN "Photo" p ON p."photoId" = ap."photoId"
          WHERE ap."albumId" = a."albumId" AND ${visibleMember}
          ORDER BY p."timelineLocal" DESC, p."photoId"
        ) AS photos FROM (${authorizedAlbum(access)}) a`;
      if (!gallery) throw new NotFoundError('Share');
      return gallery;
    },

    async preview(access: Access, photoId: string) {
      const [row] = await db.$queryRaw<{ filePath: string }[]>`
        SELECT t."filePath" FROM (${authorizedAlbum(access)}) a
        JOIN "AlbumPhoto" ap ON ap."albumId" = a."albumId"
        JOIN "Photo" p ON p."photoId" = ap."photoId"
        JOIN "Thumbnail" t ON t."photoId" = p."photoId"
        WHERE p."photoId" = ${photoId} AND ${visibleMember}
          AND t.format = 'avif' AND t.type IN ('sm', 'md', 'lg')
        ORDER BY t.width DESC LIMIT 1`;
      if (!row) throw new NotFoundError('Preview');
      try {
        const directory = await realpath(getAppDataPaths(root).thumbnails);
        const path = await realpath(resolveWithin(directory, row.filePath));
        const file = await open(resolveWithin(directory, path), 'r');
        return file.createReadStream();
      } catch {
        throw new NotFoundError('Preview');
      }
    },
  };
}
