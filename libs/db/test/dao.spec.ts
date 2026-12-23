import {
  afterAll,
  afterEach,
  aroundEach,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  vi,
} from 'vitest';

import {
  createAlbumDao,
  createAlbumPhotoDao,
  createDaos,
  createExifDao,
  createPhotoDao,
  createTagDao,
  createPrismaClient,
  withLibrary,
  withMember,
  type AlbumListOptions,
  type DaoClient,
  type Prisma,
} from '../src/index.js';
import { photoDetailsInclude } from '../src/lib/dao/select-fields.js';

function createClient() {
  return createPrismaClient('postgresql://dao_test@localhost/dao_test');
}

const client = createClient();
const transactionClient = createClient();
const files = {
  OR: [
    {
      sourceId: 1,
      Source: { libraryId: 1, enabled: true, revision: 1 },
      NOT: [
        { relativePath: { startsWith: '.dayr-private/', mode: 'insensitive' } },
        { relativePath: { contains: '/.dayr-private/', mode: 'insensitive' } },
        { relativePath: { startsWith: '.dayr-trash/', mode: 'insensitive' } },
        { relativePath: { contains: '/.dayr-trash/', mode: 'insensitive' } },
      ],
    },
  ],
};
const visible = { libraryId: 1, trashedAt: null, PhotoFile: { some: files } };
const Album = { libraryId: 1, demoOwnerId: null };
const Pins = { where: { userId: 1 }, select: { userId: true } };
const Ratings = { where: { userId: 1 }, select: { rating: true } };
const Favorites = { where: { userId: 1 }, select: { userId: true } };

aroundEach((run) => withMember({ userId: 1, libraryId: 1, role: 'OWNER', systemAdmin: true }, run));

beforeEach(() => {
  const source = {
    libraryId: 1,
    id: 1,
    path: '/photos',
    enabled: true,
    revision: 1,
    lastScannedAt: null,
    lastScannedRevision: null,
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
  it('paginates within unpinned albums after skipping the current member’s pins', async () => {
    const count = vi.spyOn(client.album, 'count').mockResolvedValue(2);
    const findMany = vi.spyOn(client.album, 'findMany').mockResolvedValue([]);
    const dao = createAlbumDao(client);
    await withMember({ userId: 7, libraryId: 3, role: 'EDITOR', systemAdmin: false }, () =>
      dao.list({
        where: { featured: true },
        orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
        skip: 3,
        take: 5,
      }),
    );
    expect(count).toHaveBeenCalledWith({
      where: { libraryId: 3, demoOwnerId: null, featured: true, Pins: { some: { userId: 7 } } },
    });
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { libraryId: 3, demoOwnerId: null, featured: true, Pins: { none: { userId: 7 } } },
        orderBy: [{ createdAt: 'desc' }],
        skip: 1,
        take: 5,
      }),
    );
  });

  it('scopes favorite reads and writes to the signed-in member and visible library', async () => {
    const write = vi.spyOn(client, '$executeRaw').mockResolvedValue(1);
    const read = vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);
    const dao = createPhotoDao(client);
    await withMember({ userId: 9, libraryId: 2, role: 'VIEWER', systemAdmin: false }, async () => {
      await dao.list();
      await dao.setFavorite(['photo001'], true);
      await dao.setFavorite(['photo001'], false);
    });
    expect(read.mock.calls[0][0]).toMatchObject({
      where: { libraryId: 2, trashedAt: null },
      select: { Favorites: { where: { userId: 9 } } },
    });
    for (const [, user, filter] of write.mock.calls) {
      expect(user).toBe(9);
      expect(filter).toMatchObject({ values: [2, 'photo001'] });
      expect((filter as Prisma.Sql).text).toContain('p."trashedAt" IS NULL');
    }
    await expect(withLibrary(2, () => dao.setFavorite(['photo001'], false))).rejects.toThrow(
      'Personal state',
    );
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('limits rating removal to the member and rejects workers accessing personal state', async () => {
    const remove = vi.spyOn(client.photoRating, 'deleteMany').mockResolvedValue({ count: 1 });
    const dao = createPhotoDao(client);
    await withMember({ userId: 9, libraryId: 2, role: 'EDITOR', systemAdmin: false }, () =>
      dao.updateAttributes(['photo001'], null),
    );
    await expect(withLibrary(2, () => dao.updateAttributes(['photo001'], null))).rejects.toThrow(
      'Personal state',
    );
    expect(remove).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 9, photoId: { in: ['photo001'] }, Photo: { libraryId: 2, trashedAt: null } },
    });
  });

  it('limits trash previews to trashed photos with visible sources in this library', async () => {
    const findFirst = vi.spyOn(client.thumbnail, 'findFirst').mockResolvedValue(null);
    const dao = createDaos(client).thumbnail;
    await dao.findTrashPreview('photo001', 'lg');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          photoId: 'photo001',
          type: 'lg',
          format: 'avif',
          Photo: { ...visible, trashedAt: { not: null } },
        },
      }),
    );
  });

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
      where: {
        photoId: 'photo001',
        type: 'sm',
        Photo: { libraryId: 1, trashedAt: null, PhotoFile: { some: { OR: [] } } },
      },
    });
  });

  it('reads assigned photo tags in association-time order with stable same-second ties', async () => {
    const findUnique = vi.spyOn(client.photo, 'findUnique').mockResolvedValue(null);
    await createPhotoDao(client).findByPhotoId('photo001');
    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { photoId: 'photo001', ...visible },
      include: expect.objectContaining({
        PhotoFile: { where: files },
        Ratings,
        PhotoTag: {
          where: { Tag: { libraryId: 1, demoOwnerId: null } },
          select: { Tag: { select: { tagId: true, name: true, demoOwnerId: true } } },
          orderBy: [{ createdAt: 'asc' }, { tagId: 'asc' }],
        },
      }),
    });
  });

  it('orders paginated tags by library usage with stable ties while keeping album counts scoped', async () => {
    const tag = (name: string, count: number) => ({
      id: count,
      libraryId: 1,
      name,
      tagId: name,
      demoOwnerId: null,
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
      where: {
        libraryId: 1,
        demoOwnerId: null,
        PhotoTag: { some: { AND: [some, { Photo: visible }] } },
      },
      orderBy: [{ normalizedName: 'asc' }, { tagId: 'asc' }],
      select: {
        tagId: true,
        name: true,
        demoOwnerId: true,
        _count: { select: { PhotoTag: { where: { Photo: visible } } } },
      },
    });
    expect(findMany).toHaveBeenNthCalledWith(2, {
      where: { libraryId: 1, demoOwnerId: null, tagId: { in: ['c'] } },
      select: {
        tagId: true,
        _count: {
          select: {
            PhotoTag: {
              where: {
                Photo: { AND: visible, AlbumPhoto: { some: { albumId: 'album001', Album } } },
              },
            },
          },
        },
      },
    });
  });

  it('groups camera values in the requested scope and excludes empty values', async () => {
    const groupBy = vi.spyOn(client.exif, 'groupBy');
    vi.mocked(client.exif.groupBy, { deep: true, partial: true }).mockResolvedValue([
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
      where: {
        albumId: 'album001',
        photoId: { in: ['photo001', 'photo002'] },
        Album,
        Photo: visible,
      },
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
      where: { ...Album, Pins: { some: { userId: 1 } } },
      orderBy: [options.orderBy],
      select: {
        albumId: true,
        demoOwnerId: true,
        title: true,
        coverId: true,
        Pins,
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
        temporary?: boolean;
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

  it('displays a visible alternative without replacing the stored cover when it is trashed', async () => {
    const albumId = 'album001';
    const hidden = {
      albumId,
      Pins: [],
      coverId: 'photo001',
      Photo: null,
      _count: { AlbumPhoto: 1 },
    };
    const fallback = { albumId, AlbumPhoto: [{ Photo: { photoId: 'photo002' } }] };
    vi.spyOn(client.album, 'findMany');
    vi.mocked(client.album.findMany, { deep: true, partial: true })
      .mockResolvedValueOnce([hidden])
      .mockResolvedValueOnce([fallback]);
    const update = vi.spyOn(client.album, 'update');
    await expect(createAlbumDao(client).list()).resolves.toMatchObject([
      { coverId: 'photo002', Photo: { photoId: 'photo002' } },
    ]);
    expect(client.album.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { ...Album, albumId: { in: [albumId] } },
        select: expect.objectContaining({
          AlbumPhoto: expect.objectContaining({ where: { Photo: visible }, take: 1 }),
        }),
      }),
    );
    expect(update).not.toHaveBeenCalled();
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
        AlbumPhoto: { some: { albumId: 'album001', Album } },
        AND: { AND: [visible, where] },
      },
      orderBy: { timelineLocal: 'desc' },
      take: 20,
      select: { ...previewSelect, timelineLocal: true, createdAt: true, Favorites },
    });
    expectTypeOf(result).branded.toEqualTypeOf<
      (PreviewPhoto & { createdAt: Date; timelineLocal: Date; Favorites: { userId: number }[] })[]
    >();
  });

  it('supports album photo listing without extra filters', async () => {
    const findMany = vi.spyOn(client.photo, 'findMany').mockResolvedValue([]);

    await createPhotoDao(client).listByAlbumId('album001');

    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        AlbumPhoto: { some: { albumId: 'album001', Album } },
        AND: visible,
      },
      select: { ...previewSelect, timelineLocal: true, createdAt: true, Favorites },
    });
  });

  it('uses the injected transaction for adding photos and changing the cover', async () => {
    vi.spyOn(transactionClient.contentSource, 'findMany').mockResolvedValue([]);
    vi.spyOn(transactionClient.album, 'findUnique');
    vi.mocked(transactionClient.album.findUnique, { partial: true }).mockResolvedValue({
      albumId: 'album001',
    });
    vi.spyOn(transactionClient.photo, 'findMany');
    vi.mocked(transactionClient.photo.findMany, { deep: true, partial: true }).mockResolvedValue([
      { photoId: 'photo001' },
      { photoId: 'photo002' },
    ]);
    const addPhotos = vi
      .spyOn(transactionClient.albumPhoto, 'createMany')
      .mockResolvedValue({ count: 2 });
    const updateCover = vi
      .spyOn(transactionClient.album, 'update')
      .mockRejectedValue(new Error('Cover update failed'));
    const rootAddPhotos = vi.spyOn(client.albumPhoto, 'createMany');
    const rootUpdateCover = vi.spyOn(client.album, 'update');
    const dao = createDaos(transactionClient);

    await expect(
      dao.album.addPhotos('album001', ['photo001', 'photo002', 'foreign1']),
    ).resolves.toEqual({
      count: 2,
    });
    expect(transactionClient.album.findUnique).toHaveBeenCalledWith({
      where: { ...Album, albumId: 'album001' },
      select: { albumId: true },
    });
    expect(transactionClient.photo.findMany).toHaveBeenCalledWith({
      where: {
        libraryId: 1,
        trashedAt: null,
        PhotoFile: { some: { OR: [] } },
        photoId: { in: ['photo001', 'photo002', 'foreign1'] },
      },
      select: { photoId: true },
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
      where: { ...Album, albumId: 'album001' },
      data: {
        Photo: {
          connect: {
            photoId: 'photo001',
            AND: { libraryId: 1, trashedAt: null, PhotoFile: { some: { OR: [] } } },
          },
        },
      },
      select: {
        albumId: true,
        demoOwnerId: true,
        title: true,
        coverId: true,
        Pins,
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
      where: { albumId: 'album001', photoId: { in: ['photo001'] }, Album, Photo: visible },
    });
    expect(deletePhotos).not.toHaveBeenCalled();
  });

  it('clears only covers referencing the photos being deleted', async () => {
    const updateMany = vi.spyOn(client.album, 'updateMany').mockResolvedValue({ count: 2 });
    const dao = createAlbumDao(client);

    await expect(dao.clearCoversByPhotoIds(['photo001'])).resolves.toEqual({ count: 2 });

    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { libraryId: 1, coverId: { in: ['photo001'] }, Photo: { libraryId: 1 } },
      data: { coverId: null },
    });
  });

  it('looks up album membership by its composite key', async () => {
    const findUnique = vi.spyOn(client.albumPhoto, 'findUnique').mockResolvedValue(null);

    await expect(
      createAlbumPhotoDao(client).findByAlbumAndPhotoId('album001', 'photo001'),
    ).resolves.toBeNull();

    expect(findUnique).toHaveBeenCalledExactlyOnceWith({
      where: {
        albumId_photoId: { albumId: 'album001', photoId: 'photo001' },
        Album,
        Photo: visible,
      },
    });
  });

  it('upserts EXIF metadata under the specified photo ID', async () => {
    const upsert = vi.spyOn(client.exif, 'upsert').mockRejectedValue(new Error('Write failed'));
    const data = { cameraMake: 'Camera', iso: 100, gpsLatitude: null };

    await expect(createExifDao(client).upsertByPhotoId('photo001', data)).rejects.toThrow(
      'Write failed',
    );

    expect(upsert).toHaveBeenCalledExactlyOnceWith({
      where: { photoId: 'photo001', Photo: { libraryId: 1 } },
      create: { ...data, Photo: { connect: { photoId: 'photo001', libraryId: 1 } } },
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
      where: { libraryId_hash: { libraryId: 1, hash: 'missing' }, trashedAt: null },
      include: photoDetailsInclude(),
    });
    expect(findUnique).toHaveBeenNthCalledWith(2, {
      where: { photoId: 'photo001', ...visible },
      include: { ...photoDetailsInclude(), PhotoFile: { where: files }, Ratings, Favorites },
    });
  });
});
