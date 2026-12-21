import { createHash, randomUUID } from 'node:crypto';
import { access, constants, lstat } from 'node:fs/promises';
import { dirname, relative, resolve, sep } from 'node:path';

import {
  currentMember,
  libraryId,
  Prisma,
  SourceChangedError,
  visibleFiles,
  visiblePhotos,
  type Library,
  type PrismaClient,
} from '@day-r/db';
import type {
  DeletionHistory,
  DeletionRequest,
  DuplicatesQuery,
  EmptyTrashRequest,
} from '@day-r/dto';
import {
  isTrashPath,
  libraryStorage,
  resolveStorageDirectory,
  StorageAccessError,
  storageDisplayPath,
  storageSourceContains,
  type StorageConfig,
} from '@day-r/queue';

import { BadRequestError, NotFoundError } from '../http-errors.ts';
import { photoPreview } from './photo-preview.ts';

const fileSelect = {
  id: true,
  photoId: true,
  filePath: true,
  relativePath: true,
  sourceId: true,
  missingSince: true,
  indexedSize: true,
  indexedMtimeNs: true,
  Source: {
    select: {
      libraryId: true,
      path: true,
      revision: true,
      enabled: true,
      Exclusions: { select: { relativePath: true } },
    },
  },
  Photo: { select: { hash: true } },
} satisfies Prisma.PhotoFileSelect;
type Copy = Prisma.PhotoFileGetPayload<{ select: typeof fileSelect }>;

function deletionStorage(storage: StorageConfig) {
  const member = currentMember();
  if (member.role !== 'OWNER' || (!member.systemAdmin && !member.managedPath))
    throw new NotFoundError('File operation');
  return libraryStorage(storage, member.managedPath);
}

function validPath(file: Copy, storage: StorageConfig) {
  const root = file.Source.path;
  return (
    file.Source.libraryId === libraryId() &&
    storageSourceContains(storage, root, file.filePath) &&
    !!file.relativePath &&
    resolve(root, file.relativePath) === file.filePath &&
    relative(root, file.filePath).split(sep).join('/') === file.relativePath &&
    !file.relativePath.includes('\\')
  );
}

function authorized(file: Copy, storage: StorageConfig) {
  return (
    (currentMember().systemAdmin || file.Source.path === storage.managedRoot) &&
    validPath(file, storage)
  );
}

async function verifyDirectories(files: Copy[], storage: StorageConfig) {
  const parents = new Map(files.map((file) => [dirname(file.filePath), file]));
  for (const file of parents.values()) {
    if (!(await directoryIdentity(file, storage)))
      throw new SourceChangedError('Source or parent directory unavailable');
  }
}

function displayPath(storage: StorageConfig, path: string) {
  return !currentMember().systemAdmin && storage.managedRoot
    ? `/${relative(storage.managedRoot, path).split(sep).join('/')}`
    : storageDisplayPath(storage, path);
}

function excluded(file: Copy) {
  const source = file.Source;
  return (
    !source.enabled ||
    isTrashPath(file.filePath) ||
    source.Exclusions.some(({ relativePath }) => file.relativePath.startsWith(`${relativePath}/`))
  );
}

function blocked(file: Copy) {
  if (excluded(file)) return 'Source paused or path excluded';
  if (file.missingSince || file.indexedSize === null || file.indexedMtimeNs === null)
    return 'File unavailable or not verified; rescan first';
  return null;
}

async function directoryIdentity(file: Copy, storage: StorageConfig) {
  const root = file.Source.path;
  const parent = dirname(file.filePath);
  try {
    if ((await resolveStorageDirectory(storage, parent)) !== parent) return;
    await access(root, constants.R_OK | constants.X_OK);
    const source = await lstat(root, { bigint: true });
    const directory = parent === root ? source : await lstat(parent, { bigint: true });
    if (!source.isDirectory() || !directory.isDirectory() || source.dev !== directory.dev) return;
    return `${source.dev}:${source.ino}:${directory.ino}`;
  } catch (error) {
    if (!(error instanceof StorageAccessError || (error instanceof Error && 'code' in error)))
      throw error;
    // An inaccessible directory is not proof that the original was removed.
    return undefined;
  }
}

async function inspectCopy(
  file: Copy,
  storage: StorageConfig,
): Promise<{ reason: string | null; missing?: string }> {
  if (excluded(file)) return { reason: 'Source paused or path excluded' };
  const directory = await directoryIdentity(file, storage);
  if (!directory) return { reason: 'Source or parent directory unavailable' };
  let stat;
  try {
    stat = await lstat(file.filePath, { bigint: true });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error)) throw error;
    const missing =
      error.code === 'ENOENT' && (await directoryIdentity(file, storage)) === directory
        ? directory
        : undefined;
    return { reason: `File or parent directory unavailable (${error.code})`, missing };
  }
  const reason = blocked(file);
  if (reason) return { reason };
  try {
    if (
      !stat.isFile() ||
      stat.nlink !== 1n ||
      stat.size !== file.indexedSize ||
      stat.mtimeNs !== file.indexedMtimeNs
    )
      return { reason: 'Linked or changed file; rescan first' };
    await access(dirname(file.filePath), constants.W_OK | constants.X_OK);
    const root = await lstat(file.Source.path, { bigint: true });
    if (!root.isDirectory() || root.dev !== stat.dev)
      return { reason: 'File is on a different mount' };
    await access(file.Source.path, constants.W_OK | constants.X_OK);
    return { reason: null };
  } catch (error) {
    if (!(error instanceof Error && 'code' in error)) throw error;
    return { reason: `File or parent directory unavailable (${error.code})` };
  }
}

async function previewCopy(file: Copy, storage: StorageConfig) {
  return {
    id: file.id,
    photoId: file.photoId,
    path: displayPath(storage, file.filePath),
    sourceId: file.sourceId,
    revision: file.Source.revision,
    reason: (await inspectCopy(file, storage)).reason,
  };
}

function indexedGroups() {
  const id = libraryId();
  return Prisma.sql`
    FROM "PhotoFile" f
    JOIN "Photo" p ON p."photoId"=f."photoId" AND p."libraryId"=${id}
    JOIN "ContentSource" s ON s.id=f."sourceId" AND s."libraryId"=${id}
    WHERE p."trashedAt" IS NULL AND s.enabled AND f."missingSince" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "ContentSourceExclusion" e WHERE e."sourceId"=s.id
        AND LEFT(f."relativePath", CHAR_LENGTH(e."relativePath")+1)=CONCAT(e."relativePath", '/')
      )
    GROUP BY f."photoId"`;
}

async function lockPhotos(tx: Prisma.TransactionClient, ids: string[], purge: boolean) {
  const rows = await tx.$queryRaw<{ photoId: string; hash: string }[]>`
    SELECT "photoId", hash FROM "Photo" WHERE "libraryId"=${libraryId()}
    AND "photoId" IN (${Prisma.join(ids)})
    AND "trashedAt" IS ${purge ? Prisma.sql`NOT NULL` : Prisma.sql`NULL`}
    ORDER BY "photoId" FOR UPDATE`;
  if (rows.length !== ids.length || rows.some((row) => !ids.includes(row.photoId)))
    throw new SourceChangedError('Photo selection changed; reload and confirm again');
  return rows;
}

function deletionJob(file: Copy, taskId: string, purge: boolean) {
  const { libraryId, userId } = currentMember();
  const { indexedSize, indexedMtimeNs, sourceId, relativePath, filePath, photoId } = file;
  if (blocked(file) || indexedSize === null || indexedMtimeNs === null)
    throw new SourceChangedError('File or source changed; preview the selection again');
  return {
    taskId,
    libraryId,
    userId,
    photoId,
    hash: file.Photo.hash,
    sourceId,
    revision: file.Source.revision,
    relativePath,
    filePath,
    fileId: file.id,
    indexedSize,
    indexedMtimeNs,
    purge,
  };
}

async function purgeOrphans(tx: Prisma.TransactionClient, photoIds: string[]) {
  const libraryId = currentMember().libraryId;
  const previews = await tx.thumbnail.findMany({
    where: { photoId: { in: photoIds } },
    select: { filePath: true },
  });
  await tx.album.updateMany({
    where: { libraryId, coverId: { in: photoIds } },
    data: { coverId: null },
  });
  const removed = await tx.photo.deleteMany({
    where: {
      libraryId,
      photoId: { in: photoIds },
      trashedAt: { not: null },
      PhotoFile: { none: {} },
    },
  });
  if (removed.count !== photoIds.length)
    throw new SourceChangedError('Trash changed; confirm again');
  return previews.map((row) => row.filePath);
}

async function assertIdle(db: Prisma.TransactionClient, photoIds?: string[]) {
  const pending = await db.fileDeletion.findFirst({
    where: {
      libraryId: libraryId(),
      status: 'pending',
      purge: true,
      ...(photoIds && { photoId: { in: photoIds } }),
    },
    select: { id: true },
  });
  if (pending) throw new SourceChangedError('A file move is still pending');
}

async function purgePlan(
  db: Prisma.TransactionClient,
  storage: StorageConfig,
  ids?: string[],
  lock = false,
) {
  const photos = await db.$queryRaw<{ photoId: string; hash: string; trashedAt: Date }[]>`
    SELECT "photoId", hash, "trashedAt" FROM "Photo"
    WHERE "libraryId"=${libraryId()} AND "trashedAt" IS NOT NULL
    ${ids ? Prisma.sql`AND "photoId" IN (${Prisma.join(ids)})` : Prisma.empty}
    ORDER BY "photoId" ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`;
  if (ids && (photos.length !== ids.length || photos.some((row) => !ids.includes(row.photoId))))
    throw new SourceChangedError('Trash changed; confirm again');
  await assertIdle(db, ids);
  const digest = createHash('sha256').update(
    JSON.stringify([libraryId(), ids ? 'selected' : 'all', photos]),
  );
  const eligible: Copy[] = [];
  const missing: number[] = [];
  const orphaned = new Set(photos.map((row) => row.photoId));
  let skipped = 0;
  let restricted = false;
  for (let i = 0; i < photos.length; i += 500) {
    const files = await db.photoFile.findMany({
      where: {
        photoId: { in: photos.slice(i, i + 500).map((photo) => photo.photoId) },
        Photo: { libraryId: libraryId(), trashedAt: { not: null } },
      },
      select: fileSelect,
      orderBy: { id: 'asc' },
    });
    // Limit concurrent filesystem probes on network mounts.
    for (let j = 0; j < files.length; j += 16) {
      const batch = files.slice(j, j + 16);
      if (batch.some((file) => file.Source.libraryId !== libraryId()))
        throw new SourceChangedError('Photo source is outside this library');
      const checks = await Promise.all(
        batch.map((file) => (authorized(file, storage) ? inspectCopy(file, storage) : null)),
      );
      for (const [index, file] of batch.entries()) {
        const check = checks[index];
        const allowed = check?.reason === null;
        digest.update(
          JSON.stringify([
            file.id,
            file.photoId,
            file.filePath,
            file.sourceId,
            file.Source.revision,
            file.indexedSize?.toString(),
            file.indexedMtimeNs?.toString(),
            check ? (check.missing ?? allowed) : 'restricted',
          ]),
        );
        if (
          !check &&
          !currentMember().systemAdmin &&
          file.Source.path !== currentMember().managedPath
        )
          restricted = true;
        if (check?.missing) {
          missing.push(file.id);
          continue;
        }
        orphaned.delete(file.photoId);
        if (allowed) eligible.push(file);
        else skipped++;
      }
    }
  }
  return {
    count: photos.length,
    missing,
    eligible,
    skipped,
    restricted,
    orphaned: [...orphaned],
    snapshot: digest.digest('hex'),
  };
}

export function createDeletionService(db: PrismaClient, library: Library, storage: StorageConfig) {
  return {
    async purgePreview(ids?: string[]) {
      const { count, eligible, skipped, orphaned, snapshot, restricted } = await purgePlan(
        db,
        deletionStorage(storage),
        ids,
      );
      return {
        count,
        eligible: eligible.length,
        skipped,
        orphaned: orphaned.length,
        snapshot,
        ...(restricted && { restricted }),
      };
    },

    async purge({ snapshot }: EmptyTrashRequest, cleanup: () => Promise<number>, ids?: string[]) {
      return library.exclusive(async () => {
        const { thumbnails, count, taskId } = await db.$transaction(
          async (tx) => {
            const plan = await purgePlan(tx, deletionStorage(storage), ids, true);
            if (plan.snapshot !== snapshot || (!plan.eligible.length && !plan.orphaned.length))
              throw new SourceChangedError('Trash or eligible files changed; confirm again');
            for (let i = 0; i < plan.missing.length; i += 500) {
              const batch = plan.missing.slice(i, i + 500);
              const removed = await tx.photoFile.deleteMany({
                where: {
                  id: { in: batch },
                  Photo: { libraryId: libraryId(), trashedAt: { not: null } },
                },
              });
              if (removed.count !== batch.length)
                throw new SourceChangedError('Trash changed; confirm again');
            }
            const taskId = plan.eligible.length ? randomUUID() : null;
            if (taskId) {
              for (let i = 0; i < plan.eligible.length; i += 500) {
                await tx.fileDeletion.createMany({
                  data: plan.eligible
                    .slice(i, i + 500)
                    .map((file) => deletionJob(file, taskId, true)),
                });
              }
            }
            const thumbnails: string[] = [];
            // Photos with any indexed copy stay in trash until the worker moves the last one.
            for (let i = 0; i < plan.orphaned.length; i += 500)
              thumbnails.push(...(await purgeOrphans(tx, plan.orphaned.slice(i, i + 500))));
            const count =
              plan.orphaned.length + new Set(plan.eligible.map((file) => file.photoId)).size;
            return { thumbnails, count, taskId };
          },
          { timeout: 60_000 },
        );
        if (thumbnails.length) {
          await library.rememberThumbnails(thumbnails);
          await cleanup();
        }
        return { count, taskId };
      });
    },

    async storageSummary() {
      const writable: number[] = [];
      for (const source of await library.sources()) {
        if (!source.enabled) continue;
        try {
          await access(source.path, constants.W_OK | constants.X_OK);
          writable.push(source.id);
        } catch (error) {
          if (
            !(
              error instanceof Error &&
              'code' in error &&
              ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EROFS'].includes(String(error.code))
            )
          )
            throw error;
        }
      }
      const writableSource = writable.length
        ? Prisma.sql`s.id IN (${Prisma.join(writable)})`
        : Prisma.sql`FALSE`;
      const [row] = await db.$queryRaw<
        {
          files: Prisma.Decimal | null;
          bytes: Prisma.Decimal | null;
          duplicates: Prisma.Decimal | null;
          redundant: Prisma.Decimal | null;
          movable: Prisma.Decimal | null;
        }[]
      >`
        SELECT SUM(n) files, SUM(n * sizeBytes) bytes, SUM(n - 1) duplicates,
          SUM((n - 1) * sizeBytes) redundant,
          SUM(LEAST(eligible, GREATEST(verified - 1, 0)) * sizeBytes) movable
        FROM (
          SELECT COUNT(*) n, COALESCE(MAX(p."fileSize"), MAX(f."indexedSize"), 0) sizeBytes,
            COUNT(*) FILTER (WHERE f."indexedSize" IS NOT NULL AND f."indexedMtimeNs" IS NOT NULL) verified,
            COUNT(*) FILTER (WHERE ${writableSource}
              AND f."indexedSize" IS NOT NULL AND f."indexedMtimeNs" IS NOT NULL) eligible
          ${indexedGroups()}
        ) grouped`;
      // Count references independently of original copies, including previews retained in trash.
      const [previews] = await db.$queryRaw<
        { local: Prisma.Decimal | null; logical: Prisma.Decimal | null; indexed: bigint | null }[]
      >`
        SELECT SUM(library_bytes) AS local, SUM(reference_bytes) AS logical, SUM(path_bytes) AS indexed
        FROM (
          SELECT SUM(t.size) FILTER (WHERE p."libraryId" = ${libraryId()}) AS library_bytes,
            SUM(t.size) AS reference_bytes, MAX(t.size) AS path_bytes
          FROM "Thumbnail" t
          JOIN "Photo" p ON p."photoId" = t."photoId"
          GROUP BY t."filePath"
        ) paths`;
      const installationLogicalBytes = Number(previews.logical);
      const installationIndexedBytes = Number(previews.indexed);
      return {
        files: Number(row.files),
        bytes: Number(row.bytes),
        duplicateFiles: Number(row.duplicates),
        duplicateBytes: Number(row.redundant),
        movableBytes: Number(row.movable),
        previews: {
          libraryLogicalBytes: Number(previews.local),
          installationLogicalBytes,
          installationIndexedBytes,
          installationSavedBytes: installationLogicalBytes - installationIndexedBytes,
        },
      };
    },

    async duplicates({ skip, take }: DuplicatesQuery) {
      const scoped = deletionStorage(storage);
      const { rows, photos } = await db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ photoId: string }[]>`
          SELECT f."photoId" ${indexedGroups()}
          HAVING COUNT(*) > 1
          ORDER BY (COUNT(*) - 1) * COALESCE(MAX(p."fileSize"), MAX(f."indexedSize"), 0) DESC, f."photoId"
          LIMIT ${take + 1} OFFSET ${skip}`;
        const photos = await tx.photo.findMany({
          where: {
            libraryId: libraryId(),
            trashedAt: null,
            photoId: { in: rows.slice(0, take).map((row) => row.photoId) },
          },
          select: {
            photoId: true,
            fileSize: true,
            blurHash: true,
            ratio: true,
            timelineAt: true,
            Thumbnail: true,
            PhotoFile: {
              where: { ...(await visibleFiles(tx)), missingSince: null },
              select: fileSelect,
              orderBy: { id: 'asc' },
            },
          },
        });
        return { rows, photos };
      });
      const byId = new Map(photos.map((photo) => [photo.photoId, photo]));
      const items = [];
      for (const { photoId } of rows.slice(0, take)) {
        const photo = byId.get(photoId);
        if (!photo || photo.PhotoFile.length < 2) continue;
        const copies = photo.PhotoFile.filter((file) => authorized(file, scoped));
        if (copies.length < 2) continue;
        const size =
          photo.fileSize ?? photo.PhotoFile.find((file) => file.indexedSize !== null)?.indexedSize;
        items.push({
          photo: photoPreview(photo),
          bytes: size == null ? null : Number(size),
          files: await Promise.all(copies.map((file) => previewCopy(file, scoped))),
        });
      }
      return { items, hasMore: rows.length > take };
    },

    async trash(photoIds: string[]) {
      return db.photo.updateMany({
        where: { ...(await visiblePhotos(db)), photoId: { in: photoIds } },
        data: { trashedAt: new Date(), trashedById: currentMember().userId },
      });
    },

    async trashCount() {
      const count = await db.photo.count({
        where: { libraryId: libraryId(), trashedAt: { not: null } },
      });
      return { count };
    },

    async list() {
      const pending = new Set(
        (
          await db.fileDeletion.findMany({
            where: { libraryId: libraryId(), purge: true, status: 'pending' },
            select: { photoId: true },
          })
        ).map((row) => row.photoId),
      );
      const rows = await db.photo.findMany({
        where: { libraryId: libraryId(), trashedAt: { not: null } },
        orderBy: [{ trashedAt: 'desc' }, { photoId: 'asc' }],
        select: {
          photoId: true,
          trashedAt: true,
          blurHash: true,
          ratio: true,
          timelineAt: true,
          Thumbnail: true,
          PhotoFile: {
            where: { ...(await visibleFiles(db)), missingSince: null },
            select: { fileName: true },
            orderBy: { id: 'asc' },
            take: 1,
          },
        },
      });
      return {
        items: rows.map((row) => ({
          photoId: row.photoId,
          trashedAt: row.trashedAt!.toISOString(),
          fileName: row.PhotoFile[0]?.fileName || row.photoId,
          available: row.PhotoFile.length > 0,
          pending: pending.has(row.photoId),
          photo: photoPreview(row.PhotoFile.length ? row : { ...row, blurHash: '', Thumbnail: [] }),
        })),
      };
    },

    async restore(ids: string[]) {
      return db.$transaction(async (tx) => {
        await lockPhotos(tx, ids, true);
        await assertIdle(tx, ids);
        const rows = await tx.photo.findMany({
          where: { libraryId: libraryId(), photoId: { in: ids } },
          select: {
            PhotoFile: {
              where: { ...(await visibleFiles(tx)), missingSince: null },
              select: { filePath: true },
            },
          },
        });
        for (const row of rows) {
          let available = false;
          for (const file of row.PhotoFile) {
            try {
              if ((await lstat(file.filePath)).isFile()) {
                await access(file.filePath, constants.R_OK);
                available = true;
                break;
              }
            } catch (error) {
              if (
                !(
                  error instanceof Error &&
                  'code' in error &&
                  ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(String(error.code))
                )
              )
                throw error;
            }
          }
          if (!available)
            throw new SourceChangedError('Original unavailable; reconnect the source and rescan');
        }
        return tx.photo.updateMany({
          where: { libraryId: libraryId(), photoId: { in: ids }, trashedAt: { not: null } },
          data: { trashedAt: null, trashedById: null },
        });
      });
    },

    async preview(photoIds: string[]) {
      const scoped = deletionStorage(storage);
      const files = await db.photoFile.findMany({
        where: {
          photoId: { in: photoIds },
          Photo: { libraryId: libraryId() },
          Source: { libraryId: libraryId() },
        },
        select: fileSelect,
        orderBy: { id: 'asc' },
      });
      const copies = files.filter((file) => authorized(file, scoped));
      const retainedCopy =
        photoIds.length === 1 &&
        copies.length > 0 &&
        !currentMember().systemAdmin &&
        files.some(
          (file) =>
            file.Source.path !== scoped.managedRoot && validPath(file, scoped) && !blocked(file),
        );
      return {
        files: await Promise.all(copies.map((file) => previewCopy(file, scoped))),
        ...(retainedCopy && { retainedCopy }),
      };
    },

    async moveCopies({ photoIds, deleteFileIds, sourceVersions }: DeletionRequest) {
      const scoped = deletionStorage(storage);
      const { libraryId } = currentMember();
      if (!deleteFileIds.length) throw new BadRequestError('Select copies to move');
      const taskId = randomUUID();
      return library.exclusive(async () => {
        await db.$transaction(async (tx) => {
          await lockPhotos(tx, photoIds, false);
          const files = await tx.photoFile.findMany({
            where: {
              id: { in: deleteFileIds },
              photoId: { in: photoIds },
              Source: { libraryId },
            },
            select: fileSelect,
          });
          if (
            files.length !== deleteFileIds.length ||
            files.some((file) => !authorized(file, scoped))
          )
            throw new NotFoundError('Selected file');
          const retained = await tx.photoFile.findMany({
            where: {
              ...(await visibleFiles(tx)),
              photoId: { in: photoIds },
              missingSince: null,
              id: { notIn: deleteFileIds },
            },
            select: { photoId: true },
          });
          if (new Set(retained.map((file) => file.photoId)).size !== photoIds.length)
            throw new SourceChangedError('Keep a usable copy or move the photo to trash');
          const data = files.map((file) => {
            if (
              !sourceVersions.some(
                (v) => v.id === file.sourceId && v.revision === file.Source.revision,
              )
            )
              throw new SourceChangedError('File or source changed; preview the selection again');
            return deletionJob(file, taskId, false);
          });
          await verifyDirectories(files, scoped);
          await tx.fileDeletion.createMany({ data });
        });
        return { count: deleteFileIds.length, taskId };
      });
    },

    async progress(taskId: string) {
      const { userId, systemAdmin } = currentMember();
      const groups = await db.fileDeletion.groupBy({
        by: ['status'],
        where: { libraryId: libraryId(), taskId, ...(!systemAdmin && { userId }) },
        _count: { _all: true },
      });
      if (!groups.length) throw new NotFoundError('File operation');
      const count = (status: string) =>
        groups.find((group) => group.status === status)?._count._all ?? 0;
      return { pending: count('pending'), failed: count('failed') };
    },

    async history(): Promise<DeletionHistory> {
      const scoped = deletionStorage(storage);
      const rows = await db.fileDeletion.findMany({
        where: { libraryId: libraryId() },
        orderBy: { id: 'desc' },
        select: { taskId: true, id: true, filePath: true, status: true, error: true },
      });
      const groups = new Map<string, DeletionHistory['items'][number]>();
      for (const { taskId, id, filePath, status, error } of rows) {
        if (
          !currentMember().systemAdmin &&
          (!scoped.managedRoot ||
            resolve(filePath) !== filePath ||
            !storageSourceContains(scoped, scoped.managedRoot, filePath))
        )
          continue;
        if (
          status !== 'pending' &&
          status !== 'moved' &&
          status !== 'deleted' &&
          status !== 'failed'
        )
          throw new Error('Unexpected deletion status');
        const item = groups.get(taskId) ?? { taskId, files: [] };
        item.files.push({ id, path: displayPath(scoped, filePath), status, error });
        groups.set(taskId, item);
      }
      return { items: [...groups.values()] };
    },

    async retry(taskId: string, fileIds: number[]) {
      const scoped = deletionStorage(storage);
      const { libraryId, userId } = currentMember();
      return library.exclusive(async () => {
        return db.$transaction(async (tx) => {
          const failed = await tx.fileDeletion.findMany({
            where: { libraryId, taskId, id: { in: fileIds }, status: 'failed' },
          });
          if (failed.length !== fileIds.length) throw new NotFoundError('Failed deletion');
          const purges = failed.filter((row) => row.purge);
          if (purges.length) {
            const ids = [...new Set(purges.map((row) => row.photoId))];
            await lockPhotos(tx, ids, true);
            await assertIdle(tx, ids);
          }
          const current = await tx.photoFile.findMany({
            where: { id: { in: failed.map((row) => row.fileId) }, Photo: { libraryId } },
            select: { ...fileSelect, Photo: { select: { hash: true, trashedAt: true } } },
          });
          const byId = new Map(current.map((file) => [file.id, file]));
          for (const row of failed) {
            const file = byId.get(row.fileId);
            if (
              !file ||
              !authorized(file, scoped) ||
              file.filePath !== row.filePath ||
              file.relativePath !== row.relativePath ||
              file.sourceId !== row.sourceId
            )
              throw new NotFoundError('Failed deletion');
            if (
              file.photoId !== row.photoId ||
              file.Source.revision !== row.revision ||
              file.Photo.hash !== row.hash ||
              file.indexedSize !== row.indexedSize ||
              file.indexedMtimeNs !== row.indexedMtimeNs ||
              blocked(file) ||
              (row.purge
                ? !file.Photo.trashedAt || file.Photo.trashedAt > row.createdAt
                : file.Photo.trashedAt)
            )
              throw new SourceChangedError('Photo or source changed; confirm again');
          }
          await verifyDirectories(current, scoped);
          const next = randomUUID();
          const data = failed.map(
            ({
              photoId,
              hash,
              sourceId,
              revision,
              fileId,
              filePath,
              relativePath,
              indexedSize,
              indexedMtimeNs,
              purge,
            }) => ({
              taskId: next,
              libraryId,
              userId,
              photoId,
              hash,
              sourceId,
              revision,
              fileId,
              filePath,
              relativePath,
              indexedSize,
              indexedMtimeNs,
              purge,
            }),
          );
          const { count } = await tx.fileDeletion.createMany({ data });
          return { count, taskId: next };
        });
      });
    },
  };
}
