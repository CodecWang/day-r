import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { aroundEach, expect, it } from 'vitest';

import { createDaos, PrismaClient, visibleFiles, withLibrary, withMember } from '@day-r/db';

import { createPeopleService } from './people.ts';
import { photoFilterWhere } from './photo-filters.ts';

const url = process.env['PEOPLE_TEST_DATABASE_URL'];
aroundEach((run) => withMember({ userId: 1, libraryId: 1, role: 'OWNER', systemAdmin: true }, run));

it.skipIf(!url)(
  'keeps people, cover choices, merged links and photo filters consistent on MySQL',
  async () => {
    if (!url || !new URL(url).pathname.endsWith('_people_test')) {
      throw new Error('Use an empty disposable database ending in _people_test');
    }
    const db = new PrismaClient({ adapter: new PrismaMariaDb(url) });
    const service = createPeopleService(db);
    const page = { skip: 0, take: 10 };
    const photos = ['photo001', 'photo002'];
    const dao = createDaos(db);
    const search = (personIds: string[]) => dao.photo.count(photoFilterWhere({ personIds }));
    try {
      expect(await db.photo.count()).toBe(0);
      expect(await db.faceIndex.count()).toBe(0);
      expect(await db.queueTask.count({ where: { type: 'face-recognition' } })).toBe(0);
      await db.library.upsert({
        where: { id: 1 },
        create: { id: 1, name: 'Default' },
        update: {},
      });
      await service.configure({ action: 'enable', model: 'standard', download: false });
      const path = '/people-test';
      const source = await db.contentSource.create({ data: { path } });
      const other = await db.library.create({ data: { name: 'Other' } });
      const libraries = { in: [1, other.id] };
      try {
        const queued = await db.queueTask.findFirstOrThrow({
          where: { libraryId: 1, type: 'face-recognition', status: 'pending' },
        });
        const photo = (photoId: string) => ({
          photoId,
          hash: photoId.padEnd(32, '0'),
          ratio: 1,
          blurHash: '',
          timelineAt: new Date(),
          timelineLocal: new Date(),
          modifiedTime: new Date(),
        });
        await db.photo.createMany({ data: photos.map(photo) });
        for (const [photoId, relativePath] of [
          [photos[0], 'temp-backup/one.jpg'],
          [photos[0], 'temp/other.jpg'],
          [photos[1], 'temp/two.jpg'],
        ]) {
          await dao.photoFile.upsertByPath(photoId, `${path}/${relativePath}`, {
            sourceId: source.id,
            relativePath,
          });
        }
        const files = await visibleFiles(db);
        for (const q of ['one.jpg', 'other.jpg']) {
          expect(await dao.photo.count(photoFilterWhere({ q }, undefined, files))).toBe(1);
        }
        expect(await dao.photo.count(photoFilterWhere({ q: '.jpg' }, undefined, files))).toBe(2);
        const a = 'person01';
        const b = 'person02';
        await db.person.createMany({ data: [{ personId: a }, { personId: b }] });
        const box = { x: 0, y: 0, width: 0.1, height: 0.2, landmarks: [], quality: 1 };
        await db.face.createMany({
          data: [
            { ...box, faceId: 'face0001', personId: a, photoId: photos[0] },
            { ...box, faceId: 'face0002', personId: a, photoId: photos[1] },
            { ...box, faceId: 'face0003', personId: b, photoId: photos[0] },
          ],
        });
        expect((await service.list({ ...page, group: 'single' })).people[0].personId).toBe(b);
        await service.change(a, { action: 'rename', name: '林_100%' });
        await service.change(a, { action: 'cover', faceId: 'face0002' });
        const foreign = 'person00';
        const photoId = 'photo003';
        const faceId = 'face0004';
        await withLibrary(other.id, async () => {
          await service.configure({ action: 'enable', model: 'standard', download: false });
          const otherSource = await db.contentSource.create({
            data: { libraryId: other.id, path: '/other-people-test' },
          });
          await db.photo.create({
            data: { ...photo(photos[0]), photoId, libraryId: other.id },
          });
          await dao.photoFile.upsertByPath(photoId, `${otherSource.path}/one.jpg`, {
            sourceId: otherSource.id,
            relativePath: 'one.jpg',
          });
          await db.faceScan.create({ data: { photoId, model: 'standard' } });
          await db.person.create({ data: { personId: foreign, indexId: other.id } });
          await db.face.create({ data: { ...box, faceId, personId: foreign, photoId } });
          await service.change(foreign, { action: 'rename', name: '林_100%' });
          expect(await service.settings()).toMatchObject({ total: 1, processed: 1 });
          expect(await service.forPhoto(photos[0])).toEqual([]);
          expect((await service.faces(a, page)).total).toBe(0);
          expect((await service.list({ ...page, group: 'all', personId: a })).total).toBe(0);
        });
        expect(await db.queueTask.findUniqueOrThrow({ where: { id: queued.id } })).toMatchObject({
          status: 'pending',
        });
        await expect(service.change(foreign, { action: 'hide', hidden: true })).rejects.toThrow(
          'Person not found',
        );
        await expect(service.change(a, { action: 'merge', targetId: foreign })).rejects.toThrow(
          'Person not found',
        );
        await expect(service.change(a, { action: 'cover', faceId })).rejects.toThrow(
          'Face not found',
        );
        await expect(
          service.change(a, { action: 'move', faceIds: ['face0002', faceId] }),
        ).rejects.toThrow('Face not found');
        const main = await service.list({ ...page, group: 'main', q: '林_100%' });
        expect(main.total).toBe(1);
        expect(main.people[0]).toMatchObject({ count: 2, cover: { faceId: 'face0002' } });
        const exclusion = await db.contentSourceExclusion.create({
          data: { sourceId: source.id, relativePath: 'temp' },
        });
        expect((await service.list({ ...page, group: 'main' })).people[0]).toMatchObject({
          count: 1,
          cover: { faceId: 'face0001' },
        });
        expect((await service.faces(a, page)).total).toBe(1);
        expect(await service.forPhoto(photos[1])).toEqual([]);
        expect((await service.settings()).total).toBe(1);
        expect(await search([a])).toBe(1);
        expect(
          await dao.photo.count(
            photoFilterWhere({ q: 'other.jpg' }, undefined, await visibleFiles(db)),
          ),
        ).toBe(0);
        expect((await dao.photo.findByPhotoId(photos[0]))?.PhotoFile).toHaveLength(1);
        await db.contentSourceExclusion.delete({ where: { id: exclusion.id } });
        await db.contentSource.update({ where: { id: source.id }, data: { enabled: false } });
        expect((await service.list({ ...page, group: 'all' })).total).toBe(0);
        await db.contentSource.update({ where: { id: source.id }, data: { enabled: true } });
        expect((await service.list({ ...page, group: 'main' })).people[0].cover.faceId).toBe(
          'face0002',
        );
        expect(await search([a, b])).toBe(2);
        expect(await dao.photo.count(photoFilterWhere({ scopePersonId: a, personIds: [b] }))).toBe(
          1,
        );
        expect(await dao.photo.count(photoFilterWhere({ q: '林_100%' }))).toBe(2);
        await service.change(b, { action: 'hide', hidden: true });
        expect(await search([b])).toBe(0);
        expect(await search([a, b])).toBe(2);
        expect(await service.forPhoto(photos[0])).toHaveLength(1);
        await service.change(b, { action: 'hide', hidden: false });
        await service.change(b, { action: 'merge', targetId: a });
        expect(await search([b])).toBe(2);
        expect((await service.list({ ...page, group: 'all', personId: b })).people[0].count).toBe(
          2,
        );
        const moved = await service.change(a, { action: 'move', faceIds: ['face0002'] });
        expect(await search([moved.personId])).toBe(1);
        expect(await search([b, moved.personId])).toBe(2);
        expect((await service.list({ ...page, group: 'main' })).people[0].cover.faceId).not.toBe(
          'face0002',
        );
        await db.faceIndex.update({ where: { id: 1 }, data: { busy: false, active: 'standard' } });
        await db.faceScan.create({ data: { photoId: photos[0], model: 'standard' } });
        await service.configure({ action: 'rebuild' });
        expect(await db.faceScan.count({ where: { Photo: { libraryId: 1 } } })).toBe(0);
        expect(await search([moved.personId])).toBe(1);
        expect(await search([b, moved.personId])).toBe(2);
        await service.configure({ action: 'disable' });
        expect((await db.queueTask.findUniqueOrThrow({ where: { id: queued.id } })).status).toBe(
          'cancelled',
        );
        expect(await search([a])).toBe(0);
        expect(await service.forPhoto(photos[0])).toEqual([]);
        const buffalo = { action: 'enable', model: 'buffalo_m', download: false } as const;
        await expect(service.configure(buffalo)).rejects.toThrow('Clear face data');
        expect(await service.settings()).toMatchObject({ enabled: false, active: 'standard' });
        await service.configure({ ...buffalo, model: 'light' });
        await service.configure({ action: 'clear' });
        await service.configure(buffalo);
        await db.faceIndex.update({
          where: { id: 1 },
          data: { active: 'buffalo_m', buffalo_m: true, busy: false },
        });
        await expect(service.configure({ ...buffalo, model: 'light' })).rejects.toThrow(
          'Clear face data',
        );
        expect(await service.settings()).toMatchObject({
          enabled: true,
          installed: expect.arrayContaining(['buffalo_m']),
        });
        expect(await db.face.count({ where: { Photo: { libraryId: 1 } } })).toBe(0);
        expect(await db.photo.count({ where: { libraryId: 1 } })).toBe(2);
        await withLibrary(other.id, async () => {
          expect(await service.settings()).toMatchObject({ enabled: true, processed: 1 });
          expect(await service.forPhoto(photoId)).toMatchObject([{ faceId, personId: foreign }]);
          const split = await service.change(foreign, { action: 'move', faceIds: [faceId] });
          expect((await service.faces(split.personId, page)).total).toBe(1);
          expect(
            await db.queueTask.count({
              where: { libraryId: other.id, type: 'face-recognition', status: 'pending' },
            }),
          ).toBe(1);
        });
      } finally {
        await db.photo.deleteMany({ where: { libraryId: libraries } });
        await db.contentSource.deleteMany({
          where: { OR: [{ id: source.id }, { libraryId: other.id }] },
        });
        await db.person.deleteMany({ where: { indexId: libraries } });
        await db.faceIndex.deleteMany({ where: { id: libraries } });
        await db.queueTask.deleteMany({
          where: { libraryId: libraries, type: 'face-recognition' },
        });
        await db.library.delete({ where: { id: other.id } });
      }
    } finally {
      await db.$disconnect();
    }
  },
);
