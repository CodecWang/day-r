import { randomBytes } from 'node:crypto';

import type { Prisma } from '@day-r/db';
import type { TagListDto, TagListQuery, TagWriteBody } from '@day-r/dto';

import type { Database } from '../database.ts';
import { NotFoundError } from '../http-errors.ts';

const normalizeName = (name: string) => name.toLowerCase().normalize('NFC');

export function createTagService(database: Database) {
  return {
    async list(query: TagListQuery): Promise<TagListDto> {
      if (query.albumId && !(await database.daos.album.findByAlbumId(query.albumId))) {
        throw new NotFoundError('Album');
      }
      const where: Prisma.TagWhereInput = {
        ...(query.tagIds && { tagId: { in: query.tagIds } }),
        ...(query.search && { normalizedName: { contains: normalizeName(query.search) } }),
        ...(query.albumId && {
          PhotoTag: { some: { Photo: { AlbumPhoto: { some: { albumId: query.albumId } } } } },
        }),
      };
      const [tags, total] = await Promise.all([
        database.daos.tag.list(where, query.skip, query.take, query.albumId),
        database.daos.tag.count(where),
      ]);
      return {
        tags: tags.map(({ _count, ...tag }) => ({ ...tag, photosCount: _count.PhotoTag })),
        total,
        skip: query.skip,
        take: query.take,
      };
    },
    create({ name }: TagWriteBody) {
      return database.daos.tag.create(
        randomBytes(6).toString('base64url'),
        name,
        normalizeName(name),
      );
    },
    update(tagId: string, { name }: TagWriteBody) {
      return database.daos.tag.update(tagId, name, normalizeName(name));
    },
    async delete(tagId: string) {
      await database.daos.tag.delete(tagId);
      return { count: 1 };
    },
  };
}

export type TagService = ReturnType<typeof createTagService>;
