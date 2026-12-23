import { randomBytes } from 'node:crypto';

import { demoOwnerId, libraryId, Prisma, type PrismaClient, visiblePhotos } from '@day-r/db';
import {
  faceModelSchema,
  type FaceAction,
  type FaceSettings,
  type PeopleQuery,
  type PersonAction,
  type PersonDto,
} from '@day-r/dto';

import { BadRequestError, NotFoundError } from '../http-errors.ts';
import { literalLike, normalizeTagName } from './search-text.ts';

const crop = {
  faceId: true,
  photoId: true,
  personId: true,
  x: true,
  y: true,
  width: true,
  height: true,
} as const;
const withName = { ...crop, Person: { select: { name: true } } } as const;
function faceDto({ Person, ...face }: Prisma.FaceGetPayload<{ select: typeof withName }>) {
  return { ...face, name: Person.name };
}

export function createPeopleService(db: PrismaClient) {
  async function settings(): Promise<FaceSettings> {
    const state = await db.faceIndex.findUnique({ where: { id: libraryId() } });
    const model = faceModelSchema.parse(state?.model ?? 'standard');
    const visible = await visiblePhotos(db);
    const [total, counts] = await Promise.all([
      db.photo.count({ where: visible }),
      db.faceScan.groupBy({
        by: ['failed', 'empty'],
        where: { model, Photo: visible },
        _count: true,
      }),
    ]);
    const count = (field?: 'failed' | 'empty') =>
      counts.reduce((sum, row) => sum + (!field || row[field] ? row._count : 0), 0);
    return {
      enabled: state?.enabled ?? false,
      model,
      installed: faceModelSchema.options.filter((key) => state?.[key]),
      active: state?.active ? faceModelSchema.parse(state.active) : null,
      busy: state?.busy ?? false,
      error: state?.error && demoOwnerId() !== null ? 'recognition' : (state?.error ?? null),
      total,
      processed: count(),
      failed: count('failed'),
      empty: count('empty'),
    };
  }

  async function clearPreview() {
    const indexId = libraryId();
    const [faces, people] = await db.$transaction([
      db.face.count({ where: { Person: { indexId } } }),
      db.person.count({ where: { indexId, mergedInto: null } }),
    ]);
    return { faces, people };
  }

  async function configure(action: FaceAction) {
    const id = libraryId();
    await db.$transaction(
      async (tx) => {
        const state = await tx.faceIndex.upsert({
          where: { id },
          create: { id },
          update: { revision: { increment: 1 } },
        });
        const reset = { error: null, download: false, uninstall: false, busy: false };
        await tx.queueTask.updateMany({
          where: {
            libraryId: id,
            type: 'face-recognition',
            status: { in: ['pending', 'running'] },
          },
          data: { status: 'cancelled', updatedAt: new Date() },
        });
        if (
          action.action === 'enable' ||
          action.action === 'retry' ||
          action.action === 'rebuild'
        ) {
          await tx.queueTask.create({
            data: {
              libraryId: id,
              taskId: randomBytes(6).toString('base64url'),
              type: 'face-recognition',
            },
          });
        }
        if (action.action === 'enable') {
          await tx.faceIndex.update({
            where: { id },
            data: {
              ...reset,
              enabled: true,
              model: action.model,
              download: action.download,
              busy: true,
            },
          });
        } else if (action.action === 'retry' || action.action === 'rebuild') {
          if (!state.enabled) throw new BadRequestError('Enable recognition before retrying');
          if (action.action === 'rebuild' && (state.busy || state.model !== state.active))
            throw new BadRequestError('Finish model setup before rebuilding recognition');
          await tx.faceScan.deleteMany({
            where: {
              model: state.model,
              ...(action.action === 'retry' && { failed: true }),
              Photo: await visiblePhotos(tx),
            },
          });
          await tx.faceIndex.update({ where: { id }, data: { error: null, busy: true } });
        } else {
          const uninstall = action.action === 'uninstall';
          if (uninstall && state.enabled) throw new BadRequestError('Disable recognition first');
          if (action.action === 'clear') {
            await tx.faceScan.deleteMany({ where: { Photo: { libraryId: id } } });
            await tx.person.deleteMany({ where: { indexId: id } });
          }
          await tx.faceIndex.update({
            where: { id },
            data: {
              ...reset,
              enabled: false,
              uninstall,
              busy: uninstall,
              ...(action.action === 'clear' && { active: null }),
            },
          });
        }
      },
      { timeout: 60000 },
    );
    return settings();
  }

  async function list({ skip, take, group, q, personId }: PeopleQuery) {
    const indexId = libraryId();
    const filter = Prisma.sql`
      FROM "Person" p JOIN "FaceIndex" i ON p."indexId"=i.id JOIN "Face" f ON f."personId"=p."personId"
      JOIN "Photo" ph ON ph."photoId"=f."photoId" AND ph."libraryId"=i.id AND ph."trashedAt" IS NULL
      WHERE i.id=${indexId} AND i.enabled AND p.hidden=${group === 'hidden'}
      AND EXISTS (
        SELECT 1 FROM "PhotoFile" pf JOIN "ContentSource" s ON s.id=pf."sourceId"
        WHERE pf."photoId"=f."photoId" AND s."libraryId"=i.id AND s.enabled AND NOT EXISTS (
          SELECT 1 FROM "ContentSourceExclusion" e
          WHERE e."sourceId"=s.id AND LEFT(pf."relativePath", CHAR_LENGTH(e."relativePath")+1)=CONCAT(e."relativePath", '/')
        )
      )
      ${q ? Prisma.sql`AND p."normalizedName" LIKE ${`%${literalLike(normalizeTagName(q))}%`}` : Prisma.empty}
      ${personId ? Prisma.sql`AND (p."personId"=${personId} OR p."personId"=(SELECT "mergedInto" FROM "Person" WHERE "indexId"=${indexId} AND "personId"=${personId}))` : Prisma.empty}
      GROUP BY p."personId", p.name
      ${group === 'single' ? Prisma.sql`HAVING p.name IS NULL AND COUNT(DISTINCT f."photoId")=1` : Prisma.empty}
      ${group === 'main' ? Prisma.sql`HAVING p.name IS NOT NULL OR COUNT(DISTINCT f."photoId")>1` : Prisma.empty}`;
    const [rows, totals] = await Promise.all([
      db.$queryRaw<{ personId: string; photos: bigint }[]>`
        SELECT p."personId", COUNT(DISTINCT f."photoId") AS photos ${filter}
        ORDER BY p.name IS NULL, photos DESC, p."personId" LIMIT ${take} OFFSET ${skip}`,
      db.$queryRaw<
        { total: bigint }[]
      >`SELECT COUNT(*) AS total FROM (SELECT p."personId" ${filter}) groupsFound`,
    ]);
    const visible = await visiblePhotos(db);
    const records = await db.person.findMany({
      where: {
        indexId,
        personId: { in: rows.map((row) => row.personId) },
        Index: { enabled: true },
        hidden: group === 'hidden',
      },
      select: {
        personId: true,
        name: true,
        hidden: true,
        coverId: true,
        Face: {
          where: { Photo: visible },
          select: crop,
          take: 1,
          orderBy: [{ quality: 'desc' }, { faceId: 'asc' }],
        },
      },
    });
    const covers = await db.face.findMany({
      where: {
        Photo: visible,
        Person: { indexId },
        faceId: { in: records.flatMap((p) => (p.coverId ? [p.coverId] : [])) },
      },
      select: crop,
    });
    const people: PersonDto[] = [];
    for (const row of rows) {
      const person = records.find((p) => p.personId === row.personId);
      if (!person) continue;
      const cover =
        covers.find((c) => c.faceId === person.coverId && c.personId === person.personId) ??
        person.Face[0];
      if (cover)
        people.push({
          personId: person.personId,
          name: person.name,
          hidden: person.hidden,
          count: Number(row.photos),
          cover: { ...cover, name: person.name },
        });
    }
    return { people, skip, take, total: Number(totals[0].total) };
  }

  async function faces(personId: string, { skip, take }: Pick<PeopleQuery, 'skip' | 'take'>) {
    const where = {
      personId,
      Photo: await visiblePhotos(db),
      Person: { indexId: libraryId(), Index: { enabled: true } },
    };
    const [rows, total] = await Promise.all([
      db.face.findMany({
        where,
        select: withName,
        orderBy: [{ quality: 'desc' }, { faceId: 'asc' }],
        skip,
        take,
      }),
      db.face.count({ where }),
    ]);
    return { faces: rows.map(faceDto), skip, take, total };
  }

  async function forPhoto(photoId: string) {
    const rows = await db.face.findMany({
      where: {
        photoId,
        Photo: await visiblePhotos(db),
        Person: { indexId: libraryId(), hidden: false, Index: { enabled: true } },
      },
      select: withName,
      orderBy: { x: 'asc' },
    });
    return rows.map(faceDto);
  }

  async function change(personId: string, action: PersonAction) {
    const indexId = libraryId();
    return db.$transaction(async (tx) => {
      const lock = await tx.faceIndex.updateMany({
        where: { id: indexId, enabled: true },
        data: { revision: { increment: 1 } },
      });
      const where = { personId, indexId, mergedInto: null };
      const visible = await visiblePhotos(tx);
      const Face = { some: { Photo: visible } };
      if (!lock.count || !(await tx.person.findUnique({ where: { ...where, Face } })))
        throw new NotFoundError('Person');
      switch (action.action) {
        case 'rename':
          await tx.person.update({
            where,
            data: { name: action.name, normalizedName: normalizeTagName(action.name) },
          });
          break;
        case 'hide':
          await tx.person.update({ where, data: { hidden: action.hidden } });
          break;
        case 'cover':
          if (
            !(await tx.face.findUnique({
              where: { faceId: action.faceId, personId, Person: { indexId }, Photo: visible },
            }))
          )
            throw new NotFoundError('Face');
          await tx.person.update({ where, data: { coverId: action.faceId } });
          break;
        case 'merge':
        case 'move': {
          const target = action.targetId ?? randomBytes(6).toString('base64url');
          if (target === personId) throw new BadRequestError('Choose another person');
          if (!action.targetId) await tx.person.create({ data: { personId: target, indexId } });
          else if (!(await tx.person.findUnique({ where: { ...where, personId: target, Face } }))) {
            throw new NotFoundError('Person');
          }
          const ids = action.action === 'move' ? action.faceIds : undefined;
          const moved = await tx.face.updateMany({
            where: {
              personId,
              Person: { indexId },
              Photo: ids ? visible : { libraryId: indexId },
              ...(ids && { faceId: { in: ids } }),
            },
            data: { personId: target, manual: true },
          });
          if (!moved.count || (ids && moved.count !== ids.length)) throw new NotFoundError('Face');
          if (ids) {
            await tx.person.updateMany({
              where: { ...where, coverId: { in: ids } },
              data: { coverId: null },
            });
          } else {
            await tx.person.updateMany({
              where: { indexId, OR: [{ personId }, { mergedInto: personId }] },
              data: { mergedInto: target, name: null, normalizedName: null, coverId: null },
            });
          }
          return { personId: target };
        }
      }
      return { personId };
    });
  }
  async function searchNames() {
    return db.person.findMany({
      where: {
        indexId: libraryId(),
        Index: { enabled: true },
        name: { not: null },
        mergedInto: null,
        hidden: false,
        Face: { some: { Photo: await visiblePhotos(db) } },
      },
      select: { personId: true, name: true },
    });
  }
  return { settings, clearPreview, configure, list, faces, forPhoto, change, searchNames };
}
