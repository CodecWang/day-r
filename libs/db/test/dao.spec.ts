import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { afterAll, afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  createAlbumDao,
  createAlbumPhotoDao,
  createDaos,
  createExifDao,
  createPhotoDao,
  createTagDao,
  PrismaClient,
  type AlbumListOptions,
  type DaoClient,
  type Prisma,
} from '../src/index.js';
import { photoDetailsInclude } from '../src/lib/dao/select-fields.js';

function createClient() {
  return new PrismaClient({
    adapter: new PrismaMariaDb({
      host: 'localhost',
      user: 'dao_test',
      database: 'dao_test',
    }),
  });
}

const client = createClient();
const transactionClient = createClient();
const files = { OR: [{ sourceId: 1, Source: { enabled: true, revision: 1 }, NOT: [] }] };
const visible = { PhotoFile: { some: files } };

beforeEach(() => {
  const source = {
    id: 1,
    path: '/photos',
    enabled: true,
    revision: 1,
    lastScannedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    Exclusions: [],
  };
  vi.spyOn(client.contentSource, 'findMany').mockResolvedValue([source]);
});

const previewSelect = {
  photoId: true,
  blurHash: true,
  timelineAt: true,
  ratio: true,
  Thumbnail: {
    select: { type: true, size: true, width: true, height: true, format: true, filePath: true },
  },
} as const;
type PreviewPhoto = {
  photoId: string;
  blurHash: string;
  timelineAt: Date;
  ratio: number;
  Thumbnail: {
    type: string;
    size: number;
    width: number;
    height: number;
    format: string;
    filePath: string;
  }[];
};

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await Promise.all([client.$disconnect(), transactionClient.$disconnect()]);
});

describe('DAO', () => {
  it('rechecks visibility for previews after a configuration change', async () => {
    const findFirst = vi.spyOn(client.thumbnail, 'findFirst').mockResolvedValue(null);
    const dao = createDaos(client);
    await dao.thumbnail.findByPhotoIdAndType('photo001', 'sm');
    expect(findFirst).toHaveBeenLastCalledWith({
      where: { photoId: 'photo001', type: 'sm', Photo: visible },
    });
    vi.mocked(client.contentSource.findMany).mockResolvedValue([]);
    await dao.thumbnail.findByPhotoIdAndType('photo001', 'sm');
    expect(findFirst).toHaveBeenLastCalledWith({
      where: { photoId: 'photo001', type: 'sm', Photo: { PhotoFile: { some: { OR: [] } } } },
    });
  });

  it('reads assigned photo tags in association-time order with stable same-second ties', async () => {
    const findUnique = vi.spyOn(client.photo, 'findUnique').mockResolvedValue(null);
    await createPhotoDao(client).findByPhotoId('photo001');
    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { photoId: 'photo001', ...visible },
      include: expect.objectContaining({
        PhotoFile: { where: files },
        PhotoTag: {
          select: { Tag: { select: { tagId: true, name: true } } },
          orderBy: [{ createdAt: 'asc' }, { tagId: 'asc' }],
        },
      }),
    });
  });

  it('orders paginated tags by library usage with stable ties while keeping album counts scoped', async () => {
    const tag = (name: string, count: number) => ({
      id: count,
      name,
      tagId: name,
      normalizedName: name,
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { PhotoTag: count },
    });
    const findMany = vi
      .spyOn(client.tag, 'findMany')
      .mockResolvedValueOnce([tag('a', 1), tag('b', 3), tag('c', 3)])
      .mockResolvedValueOnce([tag('c', 2)]);
    const some = { Photo: { AlbumPhoto: { some: { albumId: 'album001' } } } };
    const where = { PhotoTag: { some } };
    const result = await createTagDao(client).list(where, 1, 1, 'album001');
    expect(result).toMatchObject([{ tagId: 'c', _count: { PhotoTag: 2 } }]);
    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: { PhotoTag: { some: { AND: [some, { Photo: visible }] } } },
      orderBy: [{ normalizedName: 'asc' }, { tagId: 'asc' }],
      select: {
        tagId: true,
        name: true,
        _count: { select: { PhotoTag: { where: { Photo: visible } } } },
      },
    });
    expect(findMany).toHaveBeenNthCalledWith(2, {
      where: { tagId: { in: ['c'] } },
      select: {
        tagId: true,
        _count: {
          select: {
            PhotoTag: { where: { Photo: { AND: visible, ...some.Photo } } },
          },
        },
      },
    });
  });

  it('groups camera values in the requested scope and excludes empty values', async () => {
    const groupBy = vi.spyOn(client.exif, 'groupBy').mockResolvedValue([
      { cameraMake: 'Nikon', cameraModel: 'Z 6', iso: 800, exposureTime: 1, fNumber: 8 },
      { cameraMake: 'Canon', cameraModel: 'EOS', iso: 100, exposureTime: 0.008, fNumber: 2.8 },
      { cameraMake: 'Canon', cameraModel: 'EOS R', iso: 100, exposureTime: 0.008, fNumber: 2.8 },
      { cameraMake: 'Canon', cameraModel: '', iso: null, exposureTime: null, fNumber: null },
      { cameraMake: 'Only brand', cameraModel: null, iso: null, exposureTime: null, fNumber: null },
      {
        cameraMake: null,
        cameraModel: 'Unknown brand model',
        iso: 160,
        exposureTime: 0.001,
        fNumber: 1.78,
      },
      { cameraMake: '  ', cameraModel: null, iso: 0, exposureTime: null, fNumber: null },
    ]);
    const where = { AlbumPhoto: { some: { albumId: 'album001' } } };
    expect(await createPhotoDao(client).listCameraOptions(where)).toEqual({
      iso: [100, 160, 800],
      exposureTime: [0.001, 0.008, 1],
      fNumber: [1.78, 2.8, 8],
      cameras: [
        { make: 'Canon', models: ['EOS', 'EOS R'] },
        { make: 'Nikon', models: ['Z 6'] },
        { make: 'Only brand', models: [] },
      ],
    });
    expect(groupBy).toHaveBeenCalledExactlyOnceWith({
      by: ['cameraMake', 'cameraModel', 'iso', 'exposureTime', 'fNumber'],
      where: { Photo: { AND: [visible, where] } },
    });
  });

  it('reads membership only for the requested album and page of photo IDs', async () => {
    const findMany = vi.spyOn(client.albumPhoto, 'findMany').mockResolvedValue([]);
    await createAlbumDao(client).findPhotoIds('album001', ['photo001', 'photo002']);
    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: { albumId: 'album001', photoId: { in: ['photo001', 'photo002'] }, Photo: visible },
      select: { photoId: true },
    });
  });
  it('lists albums with a stable summary and photo counts', async () => {
    const findMany = vi.spyOn(client.album, 'findMany').mockResolvedValue([]);
    const options = {
      where: { pinned: true },
      orderBy: { createdAt: 'desc' },
      skip: 10,
      take: 20,
    } satisfies AlbumListOptions;

    const result = await createAlbumDao(client).list(options);

    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      ...options,
      select: {
        albumId: true,
        title: true,
        coverId: true,
        pinned: true,
        featured: true,
        startDate: true,
        endDate: true,
        createdDay: true,
        createdAt: true,
        _count: { select: { AlbumPhoto: { where: { Photo: visible } } } },
        Photo: { where: visible, select: previewSelect },
      },
    });
    expectTypeOf(result).toEqualTypeOf<
      {
        albumId: string;
        title: string;
        coverId: string | null;
        pinned: boolean;
        featured: boolean;
        startDate: Date | null;
        endDate: Date | null;
        createdDay: Date;
        createdAt: Date;
        _count: { AlbumPhoto: number };
        Photo: PreviewPhoto | null;
      }[]
    >();
  });

  it('retains the album restriction when additional photo filters are supplied', async () => {
    const findMany = vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);
    const where = {
      ratio: { gt: 1 },
      AlbumPhoto: { some: { albumId: 'album002' } },
    };

    const result = await createPhotoDao(client).listByAlbumId('album001', {
      where,
      orderBy: { timelineLocal: 'desc' },
      take: 20,
    });

    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        AlbumPhoto: { some: { albumId: 'album001' } },
        AND: { AND: [visible, where] },
      },
      orderBy: { timelineLocal: 'desc' },
      take: 20,
      select: { ...previewSelect, timelineLocal: true, createdAt: true },
    });
    expectTypeOf(result).toEqualTypeOf<
      (PreviewPhoto & { createdAt: Date; timelineLocal: Date })[]
    >();
  });

  it('supports album photo listing without extra filters', async () => {
    const findMany = vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);

    await createPhotoDao(client).listByAlbumId('album001');

    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        AlbumPhoto: { some: { albumId: 'album001' } },
        AND: visible,
      },
      select: { ...previewSelect, timelineLocal: true, createdAt: true },
    });
  });

  it('projects only the timeline date for photos in the requested album', async () => {
    const findMany = vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);

    await createPhotoDao(client).listDates('createdAt', {
      AlbumPhoto: { some: { albumId: 'album001' } },
    });

    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: { AND: [visible, { AlbumPhoto: { some: { albumId: 'album001' } } }] },
      select: { createdAt: true },
    });
  });

  it('uses the injected transaction for adding photos and changing the cover', async () => {
    const addPhotos = vi
      .spyOn(transactionClient.albumPhoto, 'createMany')
      .mockResolvedValue({ count: 2 });
    const updateCover = vi
      .spyOn(transactionClient.album, 'update')
      .mockRejectedValue(new Error('Cover update failed'));
    const rootAddPhotos = vi.spyOn(client.albumPhoto, 'createMany');
    const rootUpdateCover = vi.spyOn(client.album, 'update');
    const dao = createDaos(transactionClient);

    await expect(dao.album.addPhotos('album001', ['photo001', 'photo002'])).resolves.toEqual({
      count: 2,
    });
    await expect(dao.album.setCover('album001', 'photo001')).rejects.toThrow('Cover update failed');

    expect(addPhotos).toHaveBeenCalledExactlyOnceWith({
      data: [
        { albumId: 'album001', photoId: 'photo001' },
        { albumId: 'album001', photoId: 'photo002' },
      ],
      skipDuplicates: true,
    });
    expect(updateCover).toHaveBeenCalledExactlyOnceWith({
      where: { albumId: 'album001' },
      data: { coverId: 'photo001' },
      select: {
        albumId: true,
        title: true,
        coverId: true,
        pinned: true,
        featured: true,
        startDate: true,
        endDate: true,
      },
    });
    expect(rootAddPhotos).not.toHaveBeenCalled();
    expect(rootUpdateCover).not.toHaveBeenCalled();
    expectTypeOf<Prisma.TransactionClient>().toExtend<DaoClient>();
  });

  it('removes only the requested album memberships', async () => {
    const removePhotos = vi.spyOn(client.albumPhoto, 'deleteMany').mockResolvedValue({ count: 1 });
    const deletePhotos = vi.spyOn(client.photo, 'deleteMany');

    await createAlbumDao(client).removePhotos('album001', ['photo001']);

    expect(removePhotos).toHaveBeenCalledExactlyOnceWith({
      where: { albumId: 'album001', photoId: { in: ['photo001'] }, Photo: visible },
    });
    expect(deletePhotos).not.toHaveBeenCalled();
  });

  it('clears only covers referencing the photos being deleted', async () => {
    const updateMany = vi.spyOn(client.album, 'updateMany').mockResolvedValue({ count: 2 });
    const dao = createAlbumDao(client);

    await expect(dao.clearCoversByPhotoIds(['photo001'])).resolves.toEqual({ count: 2 });

    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { coverId: { in: ['photo001'] } },
      data: { coverId: null },
    });
  });

  it('looks up album membership by its composite key', async () => {
    const findUnique = vi.spyOn(client.albumPhoto, 'findUnique').mockResolvedValue(null);

    await expect(
      createAlbumPhotoDao(client).findByAlbumAndPhotoId('album001', 'photo001'),
    ).resolves.toBeNull();

    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { albumId_photoId: { albumId: 'album001', photoId: 'photo001' }, Photo: visible },
    });
  });

  it('upserts EXIF metadata under the specified photo ID', async () => {
    const upsert = vi.spyOn(client.exif, 'upsert').mockRejectedValue(new Error('Write failed'));
    const data = { cameraMake: 'Camera', iso: 100, gpsLatitude: null };

    await expect(createExifDao(client).upsertByPhotoId('photo001', data)).rejects.toThrow(
      'Write failed',
    );

    expect(upsert).toHaveBeenCalledExactlyOnceWith({
      where: { photoId: 'photo001' },
      create: { ...data, photoId: 'photo001' },
      update: { ...data, updatedAt: expect.any(Date) },
    });
  });

  it('returns null for a missing photo and propagates database errors unchanged', async () => {
    const error = new Error('Database unavailable');
    const findUnique = vi
      .spyOn(client.photo, 'findUnique')
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(error);
    const dao = createPhotoDao(client);

    await expect(dao.findByHash('missing')).resolves.toBeNull();
    await expect(dao.findByPhotoId('photo001')).rejects.toBe(error);
    expect(findUnique).toHaveBeenNthCalledWith(1, {
      where: { hash: 'missing' },
      include: photoDetailsInclude,
    });
    expect(findUnique).toHaveBeenNthCalledWith(2, {
      where: { photoId: 'photo001', ...visible },
      include: { ...photoDetailsInclude, PhotoFile: { where: files } },
    });
  });
});
