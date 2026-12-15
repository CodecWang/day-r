import { test, expect, type Locator, type Page } from '@playwright/test';

const singleDensityTest = test.extend({ deviceScaleFactor: 1 });
const touchTest = test.extend({ hasTouch: true });
const date = '2026-01-02T03:04:05.000Z';
const newSource = (path: string) => ({ path, enabled: true, exclusions: [] as string[] });
const version = (id: number, revision = 1) => ({ id, revision });
const savedSource = (path: string, id: number) => ({
  ...newSource(path),
  ...version(id),
  lastScannedAt: null,
});
const albumDefaults = { featured: false, startDate: null, endDate: null };
const smallAvif = Buffer.from(
  'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAD0AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAALQAAAB4AAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAABFbWRhdBIACgk4Haz7tICGg0gyLhgbCYwSgAPKAAAAAAAQTGMMlAUD01SMbCM8kcmoddBMYwyUBQPTVIxsIzyRyao=',
  'base64',
);
const photo = (index: number, ratio = 1.5) => ({
  photoId: `p${String(index).padStart(7, '0')}`,
  ratio,
  blurHash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
  timelineAt: date,
  thumbnails: [
    {
      type: 'md',
      size: 100,
      width: Math.round(ratio * 240),
      height: 240,
      format: 'avif',
      version: '1111111111111111',
    },
    {
      type: 'lg',
      size: 400,
      width: Math.round(ratio * 240) * 4,
      height: 960,
      format: 'avif',
      version: '2222222222222222',
    },
  ],
});

async function mockApi(
  page: Page,
  count: number | ((take: number) => number) = 2,
  ratios?: readonly number[],
  sourcePaths = ['/photos'],
) {
  const createPhotos = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...photo(index + 1, ratios?.length ? ratios[index % ratios.length] : 1.5),
    }));
  let generated = typeof count === 'number';
  let photos = createPhotos(typeof count === 'number' ? count : 0);
  const tags = [
    { tagId: 'tag00001', name: '旅行' },
    { tagId: 'tag00002', name: '风景' },
  ];
  const attributes = new Map<string, { rating: number | null; tagIds: string[] }>();
  const getAttributes = (id: string) => attributes.get(id) ?? { rating: null, tagIds: [] };
  const detailAttributes = (id: string) => ({
    rating: getAttributes(id).rating,
    tags: tags.filter((tag) => getAttributes(id).tagIds.includes(tag.tagId)),
  });
  const albums = [
    {
      albumId: 'album001',
      ...albumDefaults,
      title: 'Weekend',
      coverId: null as string | null,
      pinned: false,
    },
  ];
  const membership = new Set(photos.map((item) => item.photoId));
  const pagination = {
    pageSize: 0,
    membership,
    addTag: (tagId: string, name: string) => {
      tags.push({ tagId, name });
    },
    setPhotoTags: (photoId: string, tagIds: string[]) => {
      attributes.set(photoId, { rating: null, tagIds });
    },
  };
  let nextId = sourcePaths.length + 1;
  let contentSources = { sources: sourcePaths.map((path, index) => savedSource(path, index + 1)) };
  let recognition = {
    enabled: false,
    model: 'standard',
    installed: [] as string[],
    active: null as string | null,
    error: null,
    busy: false,
    total: 2,
    processed: 2,
    failed: 0,
    empty: 0,
  };
  const people = ['person01', 'person02'].map((personId, index) => ({
    personId,
    name: '林',
    hidden: false,
    count: 2,
    cover: {
      personId,
      name: '林',
      photoId: 'p0000001',
      faceId: `face000${index + 1}`,
      x: index * 0.5,
      y: 0.1,
      width: 0.2,
      height: 0.3,
    },
  }));
  let polls = 0;
  let imported = false;
  let task:
    | {
        taskId: string;
        type: 'scan' | 'upload' | 'metadata-refresh';
        status: 'running' | 'completed';
        total: number;
        processed: number;
        success: number;
        failed: number;
        skipped: number;
        createdAt: string;
        updatedAt: string;
      }
    | undefined;
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = request.method();
    const respond = (body: unknown, status = 200) => route.fulfill({ json: body, status });
    if (path === '/people/settings') {
      if (method === 'POST') {
        const body = request.postDataJSON();
        const enabled = body.action === 'enable';
        recognition = { ...recognition, enabled };
        if (enabled) {
          recognition.model = body.model;
          recognition.active = body.model;
          recognition.installed = [body.model];
        }
      }
      return respond(recognition);
    }
    if (path === '/people') {
      const id = url.searchParams.get('personId');
      const selected = people.filter(
        (person) =>
          (!id || id === person.personId) &&
          person.hidden === (url.searchParams.get('group') === 'hidden'),
      );
      return respond({ people: selected, skip: 0, take: 40, total: selected.length });
    }
    if (path === '/people/person01/faces') {
      const face = people[0].cover;
      const faces = [face, { ...face, faceId: 'face0003', photoId: 'p0000002' }];
      return respond({ faces, skip: 0, take: 40, total: faces.length });
    }
    if (path === '/people/person01' && method === 'POST') {
      const body = request.postDataJSON();
      if (body.action === 'rename') people[0].name = people[0].cover.name = body.name;
      if (body.action === 'hide') people[0].hidden = body.hidden;
      return respond({ personId: 'person01' });
    }
    if (path === '/photos/search-suggestions') {
      const term = url.searchParams.get('q')?.toLowerCase() ?? '';
      return respond({
        tags: tags.filter((tag) => tag.name.toLowerCase().includes(term)).slice(0, 3),
        people: recognition.enabled
          ? people.filter((person) => person.name.includes(term) && !person.hidden)
          : [],
        albums: albums
          .filter((album) => album.title.toLowerCase().includes(term))
          .slice(0, 3)
          .map(({ albumId, title }) => ({ albumId, title })),
      });
    }
    if (path === '/photos/attributes' || /^\/photos\/[^/]+\/attributes$/.test(path)) {
      const body = request.postDataJSON();
      const ids: string[] = path === '/photos/attributes' ? body.photoIds : [path.split('/')[2]];
      for (const id of ids) {
        const previous = getAttributes(id);
        attributes.set(id, {
          rating: 'rating' in body ? body.rating : previous.rating,
          tagIds: !body.tags
            ? previous.tagIds
            : body.tags.operation === 'clear'
              ? []
              : body.tags.operation === 'replace'
                ? [...body.tags.tagIds]
                : body.tags.operation === 'add'
                  ? [...new Set<string>([...previous.tagIds, ...body.tags.tagIds])]
                  : previous.tagIds.filter((tagId) => !body.tags.tagIds.includes(tagId)),
        });
      }
      return respond(
        path === '/photos/attributes'
          ? { count: ids.length }
          : { photoId: ids[0], ...detailAttributes(ids[0]) },
      );
    }
    if (path === '/tags' || path.startsWith('/tags/')) {
      if (method === 'POST' || method === 'PATCH') {
        const name = String(request.postDataJSON().name).trim();
        const id =
          method === 'PATCH'
            ? path.split('/')[2]
            : `tag${String(tags.length + 1).padStart(5, '0')}`;
        if (tags.some((tag) => tag.tagId !== id && tag.name.toLowerCase() === name.toLowerCase()))
          return respond(
            {
              error: {
                code: method === 'PATCH' ? 'TAG_NAME_CONFLICT' : 'CONFLICT',
                message: 'A tag with this name already exists',
              },
            },
            409,
          );
        const tag = { tagId: id, name };
        const index = tags.findIndex((item) => item.tagId === id);
        if (index >= 0) tags[index] = tag;
        else tags.push(tag);
        return respond(tag, method === 'POST' ? 201 : 200);
      }
      if (method === 'DELETE') {
        const id = path.split('/')[2];
        const index = tags.findIndex((tag) => tag.tagId === id);
        if (index >= 0) tags.splice(index, 1);
        for (const [photoId, value] of attributes)
          attributes.set(photoId, {
            ...value,
            tagIds: value.tagIds.filter((tagId) => tagId !== id),
          });
        return respond({ count: 1 });
      }
      const ids = url.searchParams.getAll('tagIds');
      const excludedIds = url.searchParams.getAll('excludeTagIds');
      const names = url.searchParams
        .getAll('tagNames')
        .map((name) => name.trim().normalize('NFC').toLowerCase());
      const search = url.searchParams.get('search') ?? '';
      const skip = Number(url.searchParams.get('skip') ?? 0);
      const take = Number(url.searchParams.get('take') ?? 50);
      const filtered = tags.filter(
        (tag) =>
          (!ids.length || ids.includes(tag.tagId)) &&
          !excludedIds.includes(tag.tagId) &&
          (!names.length || names.includes(tag.name.trim().normalize('NFC').toLowerCase())) &&
          tag.name.includes(search),
      );
      return respond({
        tags: filtered.slice(skip, skip + take).map((tag) => ({
          ...tag,
          photosCount: photos.filter((item) =>
            getAttributes(item.photoId).tagIds.includes(tag.tagId),
          ).length,
        })),
        total: filtered.length,
        skip,
        take,
      });
    }
    if (path.includes('/thumbnails')) {
      const item = photos.find((photo) => photo.photoId === path.split('/')[2]);
      const width = Math.round((item?.ratio ?? 1.5) * 240);
      const scale = url.searchParams.get('type') === 'lg' ? 4 : 1;
      const hue = (Number(path.split('/')[2]?.slice(1)) * 29 + 165) % 360;
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${240 * scale}" viewBox="0 0 ${width} 240"><rect width="100%" height="100%" fill="hsl(${hue} 25% 80%)"/><circle cx="${width * 0.7}" cy="60" r="20" fill="#fff9"/><path d="M0 180L${width * 0.3} 70L${width * 0.7} 190L${width} 110V240H0Z" fill="hsl(${hue} 20% 35%)"/><path d="M0 210L${width * 0.45} 145L${width} 210V240H0Z" fill="hsl(${hue} 15% 23%)"/></svg>`,
      });
    }
    if (
      path === '/photos/upload' ||
      path === '/photos/scan' ||
      path === '/photos/metadata-refresh'
    ) {
      polls = 0;
      task = {
        taskId: 'task0001',
        type: path.endsWith('/scan')
          ? 'scan'
          : path.endsWith('/metadata-refresh')
            ? 'metadata-refresh'
            : 'upload',
        status: 'running',
        total: 1,
        processed: 0,
        success: 0,
        failed: 0,
        skipped: 0,
        createdAt: date,
        updatedAt: date,
      };
      return respond({ taskId: 'task0001', jobId: 'job00001' }, 202);
    }
    if (/^(\/albums\/[^/]+)?\/photos\/timeline$/.test(path)) return respond([]);
    if (/^(\/albums\/[^/]+)?\/photos\/filter-options$/.test(path)) {
      return respond({
        iso: [100, 160, 800, 1600],
        exposureTime: [1 / 8000, 1 / 1000, 1 / 125, 1],
        fNumber: [1.78, 2.8, 8, 16],
        cameras: [
          { make: 'Canon', models: ['EOS'] },
          { make: 'Nikon', models: ['Z 6'] },
        ],
      });
    }
    if (path === '/photos/tasks/activity') {
      if (task?.status === 'running') {
        polls += 1;
        if (polls > 1) {
          task = { ...task, status: 'completed', processed: 1, success: 1 };
          if (!imported && task.type !== 'metadata-refresh') {
            photos.push(photo(photos.length + 1));
            imported = true;
          }
        }
      }
      return respond({
        tasks: task?.status === 'running' ? [task] : [],
        finished: task?.status === 'completed' ? [task] : [],
        completionCursor: date,
      });
    }
    if (path === '/photos/tasks/task0001' && task) return respond(task);
    if (path === '/photos/tasks') {
      const tasks =
        task && (!url.searchParams.get('type') || task.type === url.searchParams.get('type'))
          ? [task]
          : [];
      return respond({
        total: tasks.length,
        skip: Number(url.searchParams.get('skip') || 0),
        take: Number(url.searchParams.get('take') || 20),
        tasks,
      });
    }
    if (/^\/photos\/(scan|upload)\/task0001$/.test(path)) {
      polls += 1;
      if (polls > 1 && !imported) {
        photos.push(photo(photos.length + 1));
        imported = true;
      }
      return respond({
        taskId: 'task0001',
        type: path.includes('/scan/') ? 'scan' : 'upload',
        status: polls > 1 ? 'completed' : 'running',
        total: 1,
        processed: polls > 1 ? 1 : 0,
        success: polls > 1 ? 1 : 0,
        failed: 0,
        skipped: 0,
        createdAt: date,
        updatedAt: date,
      });
    }
    if (path === '/content-sources') {
      if (method === 'PUT') {
        contentSources = {
          sources: request
            .postDataJSON()
            .sources.map(
              (source: ReturnType<typeof newSource> & Partial<ReturnType<typeof version>>) => ({
                ...source,
                id: source.id ?? nextId++,
                revision: (source.revision ?? 0) + 1,
                lastScannedAt: null,
              }),
            ),
        };
        return respond({ ...contentSources, cleanupPending: 0 });
      }
      return respond(contentSources);
    }
    if (path === '/storage/roots') {
      return respond({ roots: [{ path: '/photos' }, { path: '/family & friends' }] });
    }
    if (path === '/storage/directories') {
      const directory = url.searchParams.get('path') ?? '';
      const tree: Record<string, string[]> = {
        '/photos': ['2025', 'school'],
        '/photos/2025': [],
        '/photos/school': ['trip'],
        '/photos/school/trip': [],
        '/family & friends': [],
      };
      const children = tree[directory];
      if (!children)
        return respond({ error: { code: 'NOT_FOUND', message: 'Directory not found' } }, 404);
      return respond({
        path: directory,
        parent: ['/photos', '/family & friends'].includes(directory)
          ? null
          : directory.slice(0, directory.lastIndexOf('/')),
        directories: children.map((name) => ({ name, path: `${directory}/${name}` })),
      });
    }
    if (path === '/albums') {
      if (method === 'POST') {
        const body = request.postDataJSON();
        if (albums.some((item) => item.title === body.title)) {
          return respond({ error: { code: 'CONFLICT', message: 'Duplicate album title' } }, 409);
        }
        const album = {
          albumId: 'album002',
          ...albumDefaults,
          ...body,
          coverId: null,
          pinned: false,
        };
        albums.push(album);
        return respond(album, 201);
      }
      if (method === 'DELETE') {
        const index = albums.findIndex((album) =>
          request.postDataJSON().albumIds.includes(album.albumId),
        );
        if (index >= 0) albums.splice(index, 1);
        return respond({ count: 1 });
      }
      const skip = Number(url.searchParams.get('skip') || 0);
      const take = Number(url.searchParams.get('take') || 50);
      const items = albums.slice(skip, skip + take);
      return respond({
        total: albums.length,
        skip,
        take,
        groups: items.length
          ? [
              {
                title: url.searchParams.get('groupBy') === 'year' ? '2026' : '',
                albums: items.map((album) => ({
                  ...album,
                  createdAt: date,
                  photosCount: membership.size,
                  cover: photos.find((photo) => photo.photoId === album.coverId) ?? null,
                })),
              },
            ]
          : [],
      });
    }
    if (path === '/albums/album001/capture-range') {
      return respond({ startDate: '2018-12-30', endDate: '2019-01-01' });
    }
    if (/^\/albums\/[^/]+(?:\/cover)?$/.test(path)) {
      const album = albums.find((item) => item.albumId === path.split('/')[2]);
      if (!album) return respond({ error: { code: 'NOT_FOUND', message: 'Album not found' } }, 404);
      if (method === 'PUT') {
        const body = request.postDataJSON();
        if (path.endsWith('/cover')) album.coverId = body.photoId;
        else Object.assign(album, body);
      }
      return respond(album);
    }
    if (path.endsWith('/photos') && path.startsWith('/albums/') && method !== 'GET') {
      if (method === 'PATCH') {
        const { addPhotoIds, removePhotoIds }: { addPhotoIds: string[]; removePhotoIds: string[] } =
          request.postDataJSON();
        const added = addPhotoIds.filter((id) => !membership.has(id)).length;
        const removed = removePhotoIds.filter((id) => membership.has(id)).length;
        addPhotoIds.forEach((id) => membership.add(id));
        removePhotoIds.forEach((id) => membership.delete(id));
        return respond({ added, removed });
      }
      const ids: string[] = request.postDataJSON().photoIds;
      ids.forEach((id) => (method === 'POST' ? membership.add(id) : membership.delete(id)));
      return respond({ count: ids.length });
    }
    if (path === '/photos' && method === 'DELETE') {
      const ids: string[] = request.postDataJSON().photoIds;
      photos = photos.filter((item) => !ids.includes(item.photoId));
      return respond({ count: ids.length });
    }
    if (path === '/photos' || path.endsWith('/photos') || path.endsWith('/photo-picker')) {
      const picker = path.endsWith('/photo-picker');
      const skip = Number(url.searchParams.get('skip') || 0);
      const take = Number(url.searchParams.get('take') || 60);
      if (!pagination.pageSize) pagination.pageSize = take;
      if (!generated && typeof count === 'function') {
        photos = createPhotos(count(take));
        for (const item of photos) membership.add(item.photoId);
        generated = true;
      }
      const filtered = (
        path.startsWith('/albums/') && !picker
          ? photos.filter((item) => membership.has(item.photoId))
          : photos
      ).filter((item) => {
        const orientations = url.searchParams.getAll('orientation');
        const makes = url.searchParams.getAll('cameraMake');
        const models = url.searchParams.getAll('cameraModel');
        const canon = Number(item.photoId.slice(1)) % 2 === 0;
        const rating = url.searchParams.getAll('rating');
        const tagIds = url.searchParams.getAll('tagIds');
        const scopeTagId = url.searchParams.get('scopeTagId');
        const scopePersonId = url.searchParams.get('scopePersonId');
        const attrs = getAttributes(item.photoId);
        const q = url.searchParams.get('q')?.toLowerCase();
        return (
          (!q ||
            `img_${Number(item.photoId.slice(1))}.jpg`.includes(q) ||
            tags.some(
              (tag) => attrs.tagIds.includes(tag.tagId) && tag.name.toLowerCase().includes(q),
            )) &&
          (!rating.length ||
            rating.includes(attrs.rating === null ? 'unrated' : String(attrs.rating))) &&
          (!scopeTagId || attrs.tagIds.includes(scopeTagId)) &&
          (!scopePersonId ||
            item.photoId === 'p0000001' ||
            item.photoId === (scopePersonId === 'person01' ? 'p0000002' : 'p0000003')) &&
          (!url.searchParams.has('untagged') || !attrs.tagIds.length) &&
          (!tagIds.length ||
            (url.searchParams.get('tagMatch') === 'all'
              ? tagIds.every((id) => attrs.tagIds.includes(id))
              : tagIds.some((id) => attrs.tagIds.includes(id)))) &&
          (!orientations.length ||
            orientations.some((orientation) =>
              orientation === 'portrait'
                ? item.ratio < 1
                : orientation === 'landscape'
                  ? item.ratio > 1
                  : item.ratio === 1,
            )) &&
          (!makes.length || makes.includes(canon ? 'Canon' : 'Nikon')) &&
          (!models.length || models.includes(canon ? 'EOS' : 'Z 6'))
        );
      });
      const items = filtered.slice(skip, skip + take);
      const timeline = url.searchParams.get('timeline');
      return respond({
        total: filtered.length,
        skip,
        take,
        ...(picker && {
          memberPhotoIds: items
            .filter((item) => membership.has(item.photoId))
            .map((item) => item.photoId),
        }),
        groups: items.length
          ? [
              {
                title:
                  timeline === 'none'
                    ? ''
                    : timeline === 'day'
                      ? '2026-01-02'
                      : timeline === 'year'
                        ? '2026'
                        : '2026-01',
                photos: items,
              },
            ]
          : [],
      });
    }
    if (path.startsWith('/photos/')) {
      const item = photos.find((item) => item.photoId === path.split('/')[2]);
      return item
        ? respond({
            ...item,
            ...detailAttributes(item.photoId),
            people: recognition.enabled ? people.map((person) => person.cover) : [],
            files: [
              {
                name: `IMG_${item.photoId}.jpg`,
                directory: '/旅行',
                sourceNumber: null,
                fullPath: `/photos/旅行/IMG_${item.photoId}.jpg`,
              },
            ],
            fileSize: null,
            width: null,
            height: null,
            modifiedTime: date,
            timelineLocal: '2026-01-02T12:04:05',
            exif: {
              shotTime: date,
              shotOffsetMinutes: 540,
              cameraMake: 'Test',
              cameraModel: 'Camera',
              iso: 100,
              exposureTime: 0.008,
              fNumber: 2.8,
              gpsLatitude: 0,
              gpsLongitude: 0,
            },
          })
        : respond({ error: { code: 'NOT_FOUND', message: 'Photo not found' } }, 404);
    }
    return respond(
      { error: { code: 'NOT_FOUND', message: `Unhandled mock: ${method} ${path}` } },
      404,
    );
  });
  return pagination;
}

test('refresh and shell navigation skip the startup label and keep thumbnails covered', async ({
  page,
}) => {
  const { membership } = await mockApi(page, 20);
  membership.clear();
  membership.add('p0000001');
  await page.goto('/photos');
  const response = await page.reload();
  expect(await response?.text()).not.toContain('DayR…');
  const tiles = page.locator('[data-photo-id]');
  await expect(tiles).toHaveCount(20);
  await expect(tiles.first().locator('img')).toHaveAttribute('loading', 'eager');
  const shell = await page.locator('[data-slot="shell-bar"]').elementHandle();
  for (const path of ['/settings', '/explore', '/photos', '/albums']) {
    await page.locator(`[data-slot="shell-bar"] a[href="${path}"]`).click();
    await expect(page).toHaveURL(path);
    expect(await shell.evaluate((element) => element.isConnected)).toBe(true);
  }

  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/albums/album001', async (route) => {
    await pending;
    await route.fallback();
  });
  await page.evaluate(() => {
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (![...record.removedNodes].some((node) => node instanceof HTMLCanvasElement)) continue;
        if (!(record.target instanceof Element) || !record.target.closest('[data-photo-id]'))
          continue;
        const image = record.target.querySelector('img');
        if (!image) continue;
        document.body.dataset.swapOpacity = getComputedStyle(image).opacity;
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  try {
    await page.locator('a[href="/albums/album001"]').first().click();
    await expect(tiles).toHaveCount(1);
    await expect(tiles.locator('img')).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute('data-swap-opacity', '1');
  } finally {
    release();
  }
});

test('people: offline activation, person details, suggestion links, viewer names and disable', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.goto('/settings/people');
  await page.getByRole('radio', { name: '轻量' }).click();
  const install = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/people/settings'),
  );
  await page.getByRole('button', { name: '校验离线文件并开启' }).click();
  expect((await install).postDataJSON()).toEqual({
    action: 'enable',
    model: 'light',
    download: false,
  });
  await expect(page.getByText(/当前模型：轻量/)).toBeVisible();
  await page.goto('/explore');
  await page.getByRole('link', { name: /林/ }).first().click();
  await expect(page).toHaveURL(/\/people\/person01$/);
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos).toHaveCount(2);
  await expect(page.getByRole('button', { name: '照片 p0000002' })).toBeVisible();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '合并人物' }).click();
  await expect(page.locator('[data-toolbar-panel]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '搜索照片', exact: true }).click();
  const search = page.getByRole('search', { name: '搜索照片' });
  await search.getByRole('textbox').fill('林');
  const suggestions = search.getByRole('button', { name: '林 人物' });
  await expect(suggestions).toHaveCount(2);
  await suggestions.last().click();
  await expect(page).toHaveURL(/\/people\/person02$/);
  await expect(photos).toHaveCount(2);
  await expect(page.getByRole('button', { name: '照片 p0000003' })).toBeVisible();
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/people\/person01$/);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect(page.getByRole('link', { name: '林', exact: true })).toHaveCount(2);
  await page.getByRole('link', { name: '林', exact: true }).last().click();
  await expect(page).toHaveURL(/\/people\/person02$/);
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/people\/person01\?photo=p0000001$/);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '关闭识别' }).click();
  await expect(page.getByRole('button', { name: '卸载模型' })).toBeVisible();
  const clearPeople = page.getByRole('button', { name: '清空人物数据' });
  await clearPeople.click();
  const confirmation = page.getByRole('dialog', { name: '清空人物数据' });
  await expect(confirmation.locator('[data-shell-panel]')).toBeVisible();
  await confirmation.getByRole('button', { name: '取消' }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(clearPeople).toBeFocused();
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: '探索' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '尚未开启人脸识别' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '人物' })).toHaveCount(0);
  await page.getByRole('link', { name: '前往设置' }).click();
  await expect(page).toHaveURL(/\/settings\/people$/);
});

test('people: preview selected faces before moving or merging', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并开启' }).click();
  await expect(page.getByRole('button', { name: '关闭识别' })).toBeVisible();
  await page.goto('/explore');
  const manage = page.getByRole('button', { name: '管理人物：林' }).first();
  const card = page.getByRole('link', { name: /林/ }).first();
  await expect(card.locator('img')).toHaveCount(1);
  await expect(card.locator('[aria-hidden="true"]').first()).toHaveCSS('width', '96px');
  await expect(manage.locator('..')).toHaveCSS('opacity', '0');
  await card.hover();
  await expect(manage.locator('..')).toHaveCSS('opacity', '1');
  await manage.click();
  await page.getByRole('menuitem', { name: /移动人脸/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-shell-panel]')).toBeVisible();
  await dialog.getByRole('button', { name: '人脸 1' }).click();
  await dialog.getByRole('button', { name: '人脸 2' }).click();
  await dialog.getByRole('button', { name: '选择人物' }).click();
  await expect(dialog.getByText('已选择 2 张人脸')).toBeVisible();
  await dialog.getByRole('button', { name: '新人物' }).click();
  const save = () =>
    page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/people/person01'),
    );
  const move = save();
  await dialog.getByRole('button', { name: /移动人脸/ }).click();
  expect((await move).postDataJSON()).toEqual({
    action: 'move',
    faceIds: ['face0001', 'face0003'],
  });
  await expect(manage).toBeFocused();
  await manage.click();
  await page.getByRole('menuitem', { name: '合并人物' }).click();
  await dialog.getByRole('button', { name: /林/ }).click();
  await expect(dialog.getByText('保留此头像和姓名：林')).toBeVisible();
  const merge = save();
  await dialog.getByRole('button', { name: '合并人物' }).click();
  expect((await merge).postDataJSON()).toEqual({ action: 'merge', targetId: 'person02' });
});

test('people: mobile rename, hide and restore with keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并开启' }).click();
  await expect(page.getByRole('button', { name: '关闭识别' })).toBeVisible();
  await page.goto('/explore');
  const manage = page.getByRole('button', { name: '管理人物：林' }).first();
  await expect(manage.locator('..')).toHaveCSS('opacity', '1');
  await manage.press('Enter');
  await page.getByRole('menuitem', { name: '设置姓名' }).press('Enter');
  await expect(page.locator('[data-shell-panel]')).toBeVisible();
  const input = page.getByRole('textbox', { name: '姓名' });
  await input.fill('阿林');
  await input.press('Enter');
  await page.getByRole('button', { name: '管理人物：阿林' }).click();
  await page.getByRole('menuitem', { name: '隐藏' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '隐藏' }).click();
  await page.getByRole('button', { name: '查看全部' }).click();
  await page.getByRole('radio', { name: '已隐藏' }).click();
  await page.getByRole('button', { name: '管理人物：阿林' }).click();
  await page.getByRole('menuitem', { name: '恢复显示' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '恢复显示' }).click();
  const cat = page.locator('[data-illustration="cat"]');
  await expect(cat).toBeVisible();
  await expectCenteredIllustration(page, page.getByRole('searchbox'));
  expect(await cat.evaluate((art) => art.getAnimations({ subtree: true }).length)).toBe(0);
  await page.getByRole('searchbox').fill('林');
  await expect(page.locator('[data-illustration="search"]')).toBeVisible();
  await page.getByRole('searchbox').clear();
  await expect(cat).toBeVisible();
  await page.getByRole('radio', { name: '人物' }).click();
  await expect(page.getByRole('link', { name: /阿林/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

async function loadAllPhotoPages(page: Page, count: number) {
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos.first()).toBeVisible();
  await expect
    .poll(async () => {
      const loaded = await photos.count();
      if (loaded < count) await photos.last().scrollIntoViewIfNeeded();
      return loaded;
    })
    .toBe(count);
}

async function dispatchFileDrag(
  page: Page,
  position: { x: number; y: number },
  type: 'dragenter' | 'dragover' | 'dragleave' | 'drop',
  file: { name: string; mimeType: string; base64: string },
) {
  return page.evaluate(
    (payload) => {
      const { x, y } = payload.position;
      const element = document.elementFromPoint(x, y);
      if (!element) throw new Error(`No drag target at ${x}, ${y}`);
      const binary = atob(payload.base64);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([bytes], payload.name, { type: payload.mimeType }));
      const event = new DragEvent(payload.type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        dataTransfer,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    },
    { ...file, position, type },
  );
}

test('photo search: submits from Shell, shares filters and restores results from the URL', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fixtures = await mockApi(page, 3);
  fixtures.setPhotoTags('p0000002', ['tag00001']);
  await page.goto('/photos');
  const open = page.getByRole('button', { name: '搜索照片', exact: true });
  const search = page.getByRole('search', { name: '搜索照片' });
  const input = search.getByRole('textbox');
  const bar = page.locator('[data-slot="shell-bar"]');
  const rest = (await bar.boundingBox())!;
  const button = (await open.boundingBox())!;
  expect(Math.abs(button.x + button.width / 2 - (rest.x + rest.width / 2))).toBeLessThan(2);
  await open.click();
  await expect(input).toBeFocused();
  await expect
    .poll(async () => {
      const bounds = (await bar.boundingBox())!;
      const leading = (await search.getByRole('button', { name: '提交照片搜索' }).boundingBox())!;
      return leading.x - bounds.x;
    })
    .toBeLessThan(12);
  await input.fill('img_1');
  await expect(page.getByRole('button', { name: '搜索「img_1」' })).toBeVisible();
  await expect(page).toHaveURL(/\/photos$/);
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/photos$/);
  await input.dispatchEvent('compositionend');
  await input.press('Enter');
  await expect(page.getByRole('heading', { name: '「img_1」的搜索结果' })).toBeVisible();
  const matchingPhoto = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await expect(matchingPhoto).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-slot="photo-search-suggestions"]')).toHaveCount(0);
  await search.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await filters.getByRole('radio', { name: '5 星', exact: true }).click();
  await expect(page).toHaveURL(/rating=5/);
  await expect(page.getByRole('heading', { name: '没有找到匹配的照片' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '没有找到匹配的照片' })).toBeVisible();
  await expect(page.getByRole('button', { name: '退出搜索', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: '清除筛选', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await matchingPhoto.click();
  await expect(page).toHaveURL(/q=img_1&photo=p0000001/);
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(matchingPhoto).toBeFocused();
  await expect(page).toHaveURL(/\/search\?q=img_1$/);

  await expect(input).toBeVisible();
  await input.fill('旅');
  await expect(page.getByRole('button', { name: '旅行 标签' })).toBeVisible();
  await input.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/tags/tag00001');
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toBeVisible();
  await expect(matchingPhoto).toHaveCount(0);
  await page.goBack();
  await expect(matchingPhoto).toBeVisible();
});

test('photo search: shares tag URL filters across suggestions, edits and reloads', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fixtures = await mockApi(page, 3);
  fixtures.setPhotoTags('p0000001', ['tag00001']);
  fixtures.setPhotoTags('p0000002', ['tag00002']);
  fixtures.setPhotoTags('p0000003', ['tag00001', 'tag00002']);
  await page.goto(`/search?${new URLSearchParams({ tags: '旅行' })}`);
  const first = page.getByRole('button', { name: '照片 p0000001', exact: true });
  const second = page.getByRole('button', { name: '照片 p0000002', exact: true });
  const third = page.getByRole('button', { name: '照片 p0000003', exact: true });
  await expect(first).toBeVisible();
  await expect(second).toHaveCount(0);
  await page.getByRole('button', { name: '筛选照片（1 组条件）', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await expect(filters.getByRole('button', { name: '旅行', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await filters.getByRole('button', { name: '风景', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('tags')).toBe('旅行,风景');
  await expect(second).toBeVisible();
  await filters.getByRole('radio', { name: '匹配全部', exact: true }).click();
  await expect(page).toHaveURL(/tagMatch=all/);
  await expect(first).toHaveCount(0);
  await expect(second).toHaveCount(0);
  await expect(third).toBeVisible();
  await page.reload();
  await expect(third).toBeVisible();
  await expect(first).toHaveCount(0);

  const search = page.getByRole('search');
  await expect(search).toBeVisible();
  await search.getByRole('textbox').fill('img_3');
  await search.getByRole('textbox').press('Enter');
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('img_3');
  expect(new URL(page.url()).searchParams.get('tags')).toBe('旅行,风景');
  await search.getByRole('button', { name: '筛选照片', exact: true }).click();
  await filters.getByRole('button', { name: '重置全部筛选', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=img_3$/);
  await expect(third).toBeVisible();
});

test('photo search: resolves escaped tag names and never broadens invalid tag links', async ({
  page,
}) => {
  const fixtures = await mockApi(page, 2);
  fixtures.addTag('tag00003', 'Travel, Places \\ 2026');
  fixtures.setPhotoTags('p0000001', ['tag00003']);
  await page.goto('/photos');
  await page.getByRole('button', { name: '搜索照片', exact: true }).click();
  await page.getByRole('search').getByRole('textbox').fill('Travel');
  await page.getByRole('button', { name: 'Travel, Places \\ 2026 标签', exact: true }).click();
  await expect(page).toHaveURL('/tags/tag00003');
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos).toHaveCount(1);
  await page.reload();
  await expect(photos).toHaveCount(1);
  await page.goto('/search?tags=Renamed');
  await expect(page.getByText('搜索使用的标签已不存在。')).toBeVisible();
  await expect(photos).toHaveCount(0);
  await page.goto(`/search?${new URLSearchParams({ tags: 'Travel\\invalid' })}`);
  await expect(page.getByText('此照片搜索链接无效。')).toBeVisible();
  await expect(page.locator('[data-illustration="broken-link"]')).toBeVisible();
  await expect(photos).toHaveCount(0);
});

test('photo search: slash opens or refocuses search without intercepting typing', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  const input = page.getByRole('search').getByRole('textbox');
  await expect(page.getByRole('button', { name: '搜索照片', exact: true })).toBeVisible();
  await page.keyboard.press('Control+/');
  await expect(input).toHaveCount(0);
  await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await input.press('/');
  await expect(input).toHaveValue('/');
  await input.fill('img_1');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await page.getByRole('heading', { name: '「img_1」的搜索结果' }).click();
  await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('img_1');
  await input.fill('draft');
  await page.getByRole('heading', { name: '「img_1」的搜索结果' }).click();
  await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('draft');
  await expect(page.locator('[data-slot="photo-search-suggestions"]')).toBeVisible();
});

test('photo search: cancels outside the Shell only away from search results', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  const open = page.getByRole('button', { name: '搜索照片', exact: true });
  const search = page.getByRole('search');
  const input = search.getByRole('textbox');
  const panel = page.locator('[data-slot="photo-search-suggestions"]');
  for (const draft of ['', 'not-submitted']) {
    await page.goto('/photos');
    await open.click();
    await input.fill(draft);
    await input.press('Tab');
    await expect(search).toBeVisible();
    await page.getByRole('heading', { name: '照片', exact: true }).click();
    await expect(search).toHaveCount(0);
    await expect(page).toHaveURL(/\/photos$/);
    await open.click();
    await expect(input).toHaveValue('');
    await expect(page.getByText('最近搜索', { exact: true })).toHaveCount(0);
    await input.press('Escape');
    await expect(panel).toHaveCount(0);
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
    await page.keyboard.press('/');
    await expect(search).toHaveCount(0);
  }
  await page.goto('/photos');
  await open.click();
  await input.fill('img_1');
  await input.press('Enter');
  const heading = page.getByRole('heading', { name: '「img_1」的搜索结果' });
  await expect(heading).toBeVisible();
  await input.fill('draft');
  await heading.click();
  await expect(panel).toHaveCount(0);
  await expect(input).toHaveValue('draft');
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await input.click();
  await expect(panel).toBeVisible();
  await search.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '筛选照片' })).toBeVisible();
  await expect(search).toBeVisible();
  await page.goto('/photos');
  await open.click();
  await search.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('complementary', { name: '筛选照片' })).toBeVisible();
  await expect(search).toBeVisible();
});

touchTest(
  'photo search: keeps a lightweight panel on phones and opens album suggestions',
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await mockApi(page);
    await page.goto('/photos');
    const open = page.getByRole('button', { name: '搜索照片', exact: true });
    const input = page.getByRole('search').getByRole('textbox');
    await open.tap();
    await input.fill('img_1');
    await input.press('Enter');
    await expect(page.getByRole('heading', { name: '「img_1」的搜索结果' })).toBeVisible();
    await page.getByRole('button', { name: '清空搜索词' }).tap();
    await expect(page.getByText('最近搜索')).toBeVisible();
    await page.getByRole('button', { name: '从历史中移除「img_1」' }).tap();
    await expect(page.getByText('最近搜索')).toHaveCount(0);
    await input.fill('Week');
    const album = page.getByRole('button', { name: 'Weekend 相册' });
    await expect(album).toBeVisible();
    const panel = page.locator('[data-slot="photo-search-suggestions"]');
    const bounds = await panel.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
    await input.press('Escape');
    await expect(panel).toHaveCount(0);
    await input.press('Escape');
    await expect(open).toBeFocused();
    await expect(page).toHaveURL(/\/search\?q=img_1$/);
    await open.tap();
    await input.fill('Week');
    await album.tap();
    await expect(page).toHaveURL(/\/albums\/album001$/);
    await expect(input).toHaveCount(0);
    await page.getByRole('link', { name: '返回', exact: true }).tap();
    await expect(page).toHaveURL(/\/search\?q=img_1$/);
    await expect(input).toHaveValue('img_1');
  },
);

test('photo search: album back skips viewer entries and preserves the search origin', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '搜索照片', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('img_1');
  await input.press('Enter');
  await expect(page.getByRole('heading', { name: '「img_1」的搜索结果' })).toBeVisible();
  await input.fill('Week');
  await page.getByRole('button', { name: 'Weekend 相册' }).click();
  await expect(page).toHaveURL(/\/albums\/album001$/);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/albums\/album001$/);
  await page.reload();
  const back = page.getByRole('link', { name: '返回', exact: true });
  await back.click();
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await expect(input).toHaveValue('img_1');
  await page.getByRole('button', { name: '退出搜索', exact: true }).click();
  await expect(page).toHaveURL(/\/photos$/);
  await page.goto('/albums/album001');
  await back.click();
  await expect(page).toHaveURL(/\/albums$/);
});

for (const path of ['/photos', '/albums/album001', '/search?q=img']) {
  test(`filter motion: dock follows both directions and reversals in ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await mockApi(page);
    await page.goto(path);
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
    const trigger = page.locator('[data-slot="action-toolbar"]').getByRole('button', {
      name: '筛选照片',
    });
    const sample = (reverse: boolean) =>
      trigger.evaluate(async (button, reverse) => {
        if (!(button instanceof HTMLButtonElement)) throw new Error('Expected filter button');
        const dock = document.querySelector('[data-slot="shell-dock"]')!;
        const center = () => {
          const rect = dock.getBoundingClientRect();
          return rect.left + rect.width / 2;
        };
        const positions = [center()];
        button.click();
        for (let i = 0; i < 45; i++) {
          await new Promise(requestAnimationFrame);
          positions.push(center());
          if (reverse && i === 6) button.click();
        }
        return positions;
      }, reverse);
    for (const [reverse, end] of [
      [false, 480],
      [false, 640],
      [true, 640],
    ] as const) {
      const positions = await sample(reverse);
      expect(positions.at(-1)).toBeCloseTo(end, 0);
      expect(positions.filter((x) => x > 482 && x < 638).length).toBeGreaterThan(3);
      const steps = positions.slice(1).map((x, i) => Math.abs(x - positions[i]));
      expect(Math.max(...steps)).toBeLessThan(80);
    }
  });
}

test('photo search: desktop filters sit above the dock without covering its controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await mockApi(page);
  await page.goto('/search?q=img');
  const trigger = page.getByRole('search').getByRole('button', { name: '筛选照片' });
  await trigger.click();
  const panel = page.getByRole('complementary', { name: '筛选照片' });
  await expect(panel).toBeVisible();
  await expect(panel.locator('..')).toHaveCSS('width', '320px');
  const dock = page.locator('[data-slot="shell-dock"]');
  await expect
    .poll(async () => {
      const bounds = (await dock.boundingBox())!;
      return bounds.x + bounds.width;
    })
    .toBeLessThanOrEqual((await panel.boundingBox())!.x);
  const shellLayer = await dock.evaluate((node) =>
    Number(getComputedStyle(node.parentElement!).zIndex),
  );
  const panelLayer = await panel.evaluate((node) =>
    Number(getComputedStyle(node.parentElement!).zIndex),
  );
  expect(panelLayer).toBeGreaterThan(shellLayer);
  await trigger.click();
  await expect(panel).toHaveCount(0);
});

test('photo search: exits the entire search session back to the original album', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 25);
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await filters.getByRole('button', { name: '旅行', exact: true }).click();
  await filters.getByRole('button', { name: '关闭', exact: true }).click();
  const origin = page.url();
  await page.getByRole('button', { name: '搜索照片', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('img_1');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(input).toBeVisible();
  await input.fill('does-not-exist');
  await input.press('Enter');
  await expect(page.getByRole('heading', { name: '没有找到匹配的照片' })).toBeVisible();
  await expect(page.getByText('试试其他关键词。')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '退出搜索', exact: true }).click();
  await expect(page).toHaveURL(origin);
  await expect(page.getByRole('heading', { name: 'Weekend' })).toBeVisible();
  await expect(page.getByRole('button', { name: '搜索照片', exact: true })).toBeVisible();
  await expect(page.getByRole('search')).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await page.getByRole('button', { name: '退出搜索', exact: true }).click();
  await expect(page).toHaveURL(origin);

  await page.goto('/search?q=does-not-exist');
  await page.getByRole('button', { name: '退出搜索', exact: true }).click();
  await expect(page).toHaveURL(/\/photos$/);
});

for (const width of [1280, 375]) {
  test(`photo search: activates input on direct entry, reload and Back at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockApi(page);
    await page.goto('/search?q=img_1');
    const search = page.getByRole('search');
    const input = search.getByRole('textbox');
    const panel = page.locator('[data-slot="photo-search-suggestions"]');
    await expect(input).toHaveValue('img_1');
    await expect(input).not.toBeFocused();
    await expect(panel).toHaveCount(0);
    await page.reload();
    await expect(input).toHaveValue('img_1');
    await expect(input).not.toBeFocused();
    await search.getByRole('button', { name: '收起搜索' }).click();
    const open = page.getByRole('button', { name: '搜索照片', exact: true });
    await expect(open).toBeFocused();
    await page.getByRole('link', { name: '照片', exact: true }).click();
    await expect(page).toHaveURL(/\/photos$/);
    await page.goBack();
    await expect(input).toHaveValue('img_1');
    await expect(input).not.toBeFocused();
    await expect(panel).toHaveCount(0);
    await input.click();
    await expect(panel).toBeVisible();
    await search.getByRole('button', { name: '收起搜索' }).click();
    await open.click();
    await expect(input).toBeFocused();
  });
}

async function expectCenteredIllustration(
  page: Page,
  topControl = page.locator('main header').first(),
) {
  const empty = page.locator('[data-slot="empty"]:has([data-illustration])');
  await expect(empty).toBeVisible();
  await expect
    .poll(async () => {
      const top = await topControl.boundingBox();
      const bar = await page.locator('[data-slot="shell-bar"]').boundingBox();
      const content = await empty.evaluate((element) => {
        const first = element.firstElementChild!.getBoundingClientRect();
        const last = element.lastElementChild!.getBoundingClientRect();
        return { top: first.top, bottom: last.bottom };
      });
      return Math.abs(content.top - (top!.y + top!.height) - (bar!.y - content.bottom));
    })
    .toBeLessThanOrEqual(12);
}

test('empty library keeps English actions visible and artwork static with reduced motion', async ({
  page,
}) => {
  await mockApi(page, 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en', material: 'solid' }, version: 0 }),
    );
  });
  await page.goto('/photos');
  const art = page.locator('[data-illustration="photos"]');
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute('aria-hidden', 'true');
  expect(await art.evaluate((svg) => svg.getAnimations({ subtree: true }).length)).toBe(0);
  const actions = page.locator('[data-slot="empty-content"]');
  await expect(actions.getByRole('button', { name: 'Upload photos' })).toBeInViewport({ ratio: 1 });
  await expect(actions.getByRole('link', { name: 'Settings' })).toBeInViewport({ ratio: 1 });
  await expectCenteredIllustration(page);
  await page.setViewportSize({ width: 568, height: 260 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const bar = await page.locator('[data-slot="shell-bar"]').boundingBox();
  const buttons = await actions.boundingBox();
  expect(buttons!.y + buttons!.height).toBeLessThan(bar!.y);
});

test('empty album list opens creation from the Shell and restores focus', async ({ page }) => {
  await mockApi(page, 0);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/albums?**', async (route) => {
    await pending;
    await route.fulfill({ json: { total: 0, skip: 0, take: 40, groups: [] } });
  });
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const create = toolbar.getByRole('button', { name: '新建相册' });
  const grouping = toolbar.getByRole('combobox', { name: '相册分组' });
  try {
    await page.goto('/albums');
    await expect(create).toBeDisabled();
    await expect(grouping).toBeDisabled();
  } finally {
    release();
  }
  const trigger = page.getByRole('button', { name: '新建相册', exact: true }).last();
  await expect(page.getByRole('heading', { name: '创建你的第一个相册' })).toBeVisible();
  await expect(create).toBeEnabled();
  await expect(grouping).toBeDisabled();
  await expect(page.locator('[data-illustration="albums"]')).toBeVisible();
  await expectCenteredIllustration(page);
  await expect(trigger).toHaveAttribute('data-variant', 'default');
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '新建相册' });
  await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
  await expect(dialog.getByRole('button', { name: '保存' })).toBeDisabled();
  const title = dialog.getByLabel('相册名称');
  await title.fill('   ');
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(title).toHaveAccessibleDescription('请输入 1–64 个字符的相册名称。');
  await title.fill('Travel');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(trigger).toBeFocused();
});

for (const path of ['/photos', '/albums/album001', '/search?q=img']) {
  test(`empty gallery disables presentation controls and re-enables them after reset in ${path}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page, 2);
    await page.goto(path);
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    const layout = toolbar.getByRole('button', { name: '照片布局', exact: true });
    const sort = toolbar.getByRole('button', { name: '排序和分组', exact: true });
    const grouping = page.getByRole('group', { name: '时间分组' });
    await expect(grouping).toBeVisible();
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
    await expect(layout).toBeEnabled();
    await expect(sort).toBeEnabled();
    await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
    const filters = page.getByRole('complementary', { name: '筛选照片' });
    await filters.getByRole('radio', { name: '5 星', exact: true }).click();
    await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(0);
    const gallery = page.locator('[data-slot="photo-gallery"]');
    const art = gallery.locator('[data-illustration="search"]');
    await expect(art).toBeVisible();
    await expect
      .poll(async () => {
        const area = await gallery.boundingBox();
        const image = await art.boundingBox();
        return Math.abs(area!.x + area!.width / 2 - image!.x - image!.width / 2);
      })
      .toBeLessThan(1);
    await expect(layout).toBeDisabled();
    await expect(sort).toBeDisabled();
    await expect(toolbar.getByRole('button', { name: /^筛选照片/ })).toBeEnabled();
    await filters.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(grouping).toHaveCount(0);
    await expect(page.locator('[data-illustration="search"]')).toBeVisible();
    await expectCenteredIllustration(page, page.locator('main output[aria-live="polite"]').first());
    const reset = page.getByRole('button', {
      name: path.startsWith('/search') ? '清除筛选' : '重置全部筛选',
      exact: true,
    });
    await reset.click();
    await expect(grouping).toBeVisible();
    await expect(page.locator('[data-illustration]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
    await expect(layout).toBeEnabled();
    await expect(sort).toBeEnabled();
    if (path.startsWith('/search')) await expect(page).toHaveURL(/\/search\?q=img$/);
  });
}

for (const appearance of [
  { width: 1280, theme: 'light', material: 'glass', reducedMotion: 'no-preference' },
  { width: 375, theme: 'dark', material: 'solid', reducedMotion: 'reduce' },
] as const) {
  test(`photo search: morphs one integrated surface at ${appearance.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: appearance.width, height: 800 });
    await page.emulateMedia({ reducedMotion: appearance.reducedMotion });
    await page.addInitScript(({ theme, material }) => {
      localStorage.setItem('theme', theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { material }, version: 0 }),
      );
    }, appearance);
    await mockApi(page);
    await page.goto('/photos');
    const bar = page.locator('[data-slot="shell-bar"]');
    const surface = bar.locator('[data-slot="shell-surface"]');
    const open = page.getByRole('button', { name: '搜索照片', exact: true });
    await expect(open).toBeVisible();
    const rest = (await bar.boundingBox())!;
    const restSurface = (await surface.boundingBox())!;
    expect(rest.height).toBe(46);
    await page.getByRole('link', { name: '探索', exact: true }).click();
    await expect(page).toHaveURL(/\/explore$/);
    await expect(page.getByRole('heading', { name: '探索', exact: true })).toBeVisible();
    await page.getByRole('link', { name: '照片', exact: true }).click();
    await expect(page.getByRole('heading', { name: '照片', exact: true })).toBeVisible();
    const frames = await page.evaluate(async () => {
      const bar = document.querySelector<HTMLElement>('[data-slot="shell-bar"]')!;
      bar.querySelector<HTMLButtonElement>('[aria-label="搜索照片"]')!.click();
      const frames: { height: number; bottom: number; inputHeight: number }[] = [];
      for (let index = 0; index < 35; index++) {
        await new Promise(requestAnimationFrame);
        const bounds = bar.getBoundingClientRect();
        const input = bar.querySelector('input');
        frames.push({
          height: bounds.height,
          bottom: bounds.bottom,
          inputHeight: input?.getBoundingClientRect().height ?? 0,
        });
      }
      return frames;
    });
    const input = page.getByRole('search').getByRole('textbox');
    await expect(input).toBeFocused();
    const panel = page.locator('[data-slot="photo-search-suggestions"]');
    await expect(panel).toBeVisible();
    await expect(surface).toHaveCSS('transform', 'none');
    const expanded = (await surface.boundingBox())!;
    const suggestions = (await panel.boundingBox())!;
    const field = (await input.boundingBox())!;
    expect(expanded.height).toBeGreaterThan(rest.height);
    expect(suggestions.y).toBeGreaterThanOrEqual(expanded.y);
    expect(suggestions.y + suggestions.height).toBeLessThanOrEqual(field.y + 2);
    expect(expanded.y + expanded.height).toBeCloseTo(restSurface.y + restSurface.height, 0);
    await expect(panel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(panel).toHaveCSS('box-shadow', 'none');
    expect(frames.every((frame) => Math.abs(frame.bottom - rest.y - rest.height) < 2)).toBe(true);
    const finalInputHeight = field.height;
    expect(
      frames
        .filter((frame) => frame.inputHeight > 0)
        .every((frame) => Math.abs(frame.inputHeight - finalInputHeight) < 2),
    ).toBe(true);
    if (appearance.reducedMotion === 'no-preference') {
      expect(
        frames.some(
          (frame) => frame.height > rest.height + 2 && frame.height < expanded.height - 2,
        ),
      ).toBe(true);
    }
    const blurFrames = await input.evaluate(async (element) => {
      const bar = element.closest('[data-slot="shell-bar"]')!;
      element.blur();
      const frames: { height: number; bottom: number; inputHeight: number }[] = [];
      for (let index = 0; index < 35; index++) {
        await new Promise(requestAnimationFrame);
        const bounds = bar.getBoundingClientRect();
        frames.push({
          height: bounds.height,
          bottom: bounds.bottom,
          inputHeight: element.getBoundingClientRect().height,
        });
      }
      return frames;
    });
    await expect(panel).toHaveCount(0);
    await expect(surface).toHaveCSS('transform', 'none');
    expect((await bar.boundingBox())!.height).toBe(rest.height);
    const refocusFrames = await input.evaluate(async (element) => {
      const bar = element.closest('[data-slot="shell-bar"]')!;
      element.focus({ preventScroll: true });
      const frames: { height: number; bottom: number; inputHeight: number }[] = [];
      for (let index = 0; index < 35; index++) {
        await new Promise(requestAnimationFrame);
        const bounds = bar.getBoundingClientRect();
        frames.push({
          height: bounds.height,
          bottom: bounds.bottom,
          inputHeight: element.getBoundingClientRect().height,
        });
      }
      return frames;
    });
    for (const [phase, frames] of [
      ['blur', blurFrames],
      ['refocus', refocusFrames],
    ] as const) {
      expect(
        Math.max(...frames.map((frame) => Math.abs(frame.bottom - rest.y - rest.height))),
        `${phase} bottom position`,
      ).toBeLessThan(2);
      expect(frames.every((frame) => Math.abs(frame.inputHeight - finalInputHeight) < 2)).toBe(
        true,
      );
      if (appearance.reducedMotion === 'no-preference') {
        expect(
          frames.filter(
            (frame) => frame.height > rest.height + 2 && frame.height < expanded.height - 2,
          ).length,
        ).toBeGreaterThan(2);
      }
    }
    await input.fill('旅');
    await expect(page.getByRole('button', { name: '旅行 标签' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('integrated-photo-search.png') });
    await page.getByRole('button', { name: '收起搜索' }).click();
    await expect(open).toBeFocused();
    await expect(surface).toHaveCSS('transform', 'none');
    expect((await bar.boundingBox())!.height).toBe(rest.height);
  });
}

test('photo search: keeps the dock anchored when submitting from a scrolled gallery', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, 100);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id="p0000011"]')).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page.getByRole('button', { name: '搜索照片', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('does-not-exist');
  const surface = page.locator('[data-slot="shell-surface"]');
  await expect(surface).toHaveCSS('transform', 'none');
  const frames = await input.evaluate(async (element) => {
    const bar = element.closest('[data-slot="shell-bar"]')!;
    const bottom = bar.getBoundingClientRect().bottom;
    element.closest('form')!.requestSubmit();
    const frames: { bottom: number; connected: boolean; inputHeight: number }[] = [];
    for (let index = 0; index < 90; index++) {
      await new Promise(requestAnimationFrame);
      frames.push({
        bottom: bar.getBoundingClientRect().bottom,
        connected: bar.isConnected,
        inputHeight: element.getBoundingClientRect().height,
      });
    }
    return { bottom, frames };
  });
  await expect(page.getByRole('heading', { name: '没有找到匹配的照片' })).toBeVisible();
  expect(frames.frames.every((frame) => frame.connected)).toBe(true);
  expect(
    Math.max(...frames.frames.map((frame) => Math.abs(frame.bottom - frames.bottom))),
  ).toBeLessThan(2);
  expect(frames.frames.every((frame) => Math.abs(frame.inputHeight - 36) < 2)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('photo attributes: edits details, preserves the viewer after filtering out, and isolates keyboard navigation', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.evaluate(async () => {
    await fetch('/api/v1/photos/attributes', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photoIds: ['p0000001', 'p0000002'], rating: 1 }),
    });
  });
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await filters.getByRole('button', { name: '星级大于等于（点击切换）', exact: true }).click();
  await filters.getByRole('radio', { name: '1 星', exact: true }).click();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
  const details = viewer.locator('[data-slot="photo-attributes"]');
  await details.locator('[aria-label="4 星"]').click();
  await expect(details.locator('[aria-label="4 星"]')).toHaveAttribute('aria-checked', 'true');
  await expect(viewer).toBeVisible();
  await expect(page).toHaveURL(/photo=p0000001/);
  await details.locator('[aria-label="4 星"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000001/);
  await expect(details.getByRole('button', { name: '应用', exact: true })).toHaveCount(0);
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toHaveCount(0);
  await expect(details.getByRole('button', { name: '旅行', exact: true })).toHaveCount(0);
  await expect(details.getByRole('button', { name: '风景', exact: true })).toHaveCount(0);
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  await expect(details.getByPlaceholder('搜索标签')).toBeFocused();
  await expect(details.getByText('搜索标签', { exact: true })).toHaveCount(0);
  await expect(available.getByRole('option', { name: '风景', exact: true })).toBeVisible();
  await details.getByPlaceholder('搜索标签').press('ArrowDown');
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toBeFocused();
  await expect(available.locator('[role="option"][data-highlighted]')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('tag-dropdown.png'), animations: 'disabled' });
  await available.getByRole('option', { name: '旅行', exact: true }).click();
  await page.mouse.move(0, 0);
  const selectedTravel = details.locator('[data-slot="badge"]').filter({ hasText: '旅行' });
  const removeTravel = details.getByRole('button', { name: '移除标签 旅行' });
  const travelActions = selectedTravel.locator('[data-tag-actions]');
  await expect(selectedTravel).toHaveAttribute('data-variant', 'secondary');
  await expect(selectedTravel.getByText('旅行', { exact: true })).toHaveCSS('font-size', '12px');
  await expect(removeTravel).toHaveCount(1);
  await expect(travelActions).toHaveCSS('opacity', '0');
  await selectedTravel.hover();
  await expect(removeTravel).toBeVisible();
  await expect(travelActions).toHaveCSS('opacity', '1');
  expect((await removeTravel.boundingBox())!.width).toBe(24);
  await details.getByRole('combobox', { name: '搜索标签' }).fill('纪念');
  await available.getByRole('option', { name: /创建并选择.*纪念/ }).click();
  await page.mouse.move(0, 0);
  await expect(details.getByRole('button', { name: '移除标签 纪念' })).toHaveCount(1);
  await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(1);
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toHaveValue('');
  await expect(details.getByRole('button', { name: '风景', exact: true })).toHaveCount(0);
  await expect(details.getByRole('button', { name: '移除标签 纪念' })).toHaveCount(1);
  const chip = await selectedTravel.boundingBox();
  const input = await details.getByRole('combobox', { name: '搜索标签' }).boundingBox();
  expect(chip!.y + chip!.height).toBeLessThanOrEqual(input!.y);
  await details.getByRole('combobox', { name: '搜索标签' }).fill('不存在');
  await expect(available.getByText('没有找到标签', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(available).toHaveCount(0);
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toBeFocused();
  await expect(viewer).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('photo-attributes-details.png'),
    animations: 'disabled',
  });
  await selectedTravel.hover();
  await removeTravel.click();
  await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(0);
  await expect(details.getByRole('button', { name: '移除标签 纪念' })).toHaveCount(1);
  await expect(page).toHaveURL(/photo=p0000001/);
  await page.keyboard.press('Escape');
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toBeVisible();
});

for (const path of ['/photos', '/albums/album001']) {
  for (const width of [390, 1280]) {
    test(`photo attributes: bulk editing through More in ${path} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({
        colorScheme: width === 390 ? 'dark' : 'light',
        reducedMotion: 'reduce',
      });
      await mockApi(page);
      await page.goto(path);
      const batchSaves: unknown[] = [];
      page.on('request', (request) => {
        if (request.method() === 'PATCH' && request.url().endsWith('/photos/attributes')) {
          batchSaves.push(request.postDataJSON());
        }
      });
      const select = async () => {
        for (const id of ['p0000001', 'p0000002']) {
          await page.getByRole('button', { name: `照片 ${id}`, exact: true }).focus();
          await page.keyboard.press('Space');
        }
        await page.getByRole('button', { name: '更多操作', exact: true }).click();
      };
      await select();
      await page.getByRole('menuitem', { name: '设置星级', exact: true }).click();
      const rating = page.getByRole('dialog', { name: '设置星级', exact: true });
      await expect(rating).toHaveAccessibleDescription(/所选 2 张照片.*星级.*应用.*生效/);
      await expect(rating.getByRole('button', { name: '应用' })).toBeDisabled();
      await expect(rating.getByRole('button', { name: /清除评分|未评分/ })).toHaveCount(0);
      await rating.getByRole('radio', { name: '3 星', exact: true }).click();
      await rating.getByRole('radio', { name: '2 星', exact: true }).click();
      await expect(rating.getByRole('radio', { name: '2 星', exact: true })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await rating.getByRole('radio', { name: '2 星', exact: true }).click();
      await expect(rating.locator('[aria-checked="true"]')).toHaveCount(0);
      await expect(rating.getByRole('button', { name: '应用' })).toBeEnabled();
      expect(batchSaves).toHaveLength(0);
      const clearRequest = page.waitForRequest(
        (request) => request.url().endsWith('/photos/attributes') && request.method() === 'PATCH',
      );
      await rating.getByRole('button', { name: '应用' }).click();
      expect((await clearRequest).postDataJSON()).toEqual({
        photoIds: ['p0000001', 'p0000002'],
        rating: null,
      });
      await expect(rating).toHaveCount(0);
      await select();
      await page.getByRole('menuitem', { name: '设置星级', exact: true }).click();
      await rating.locator('[aria-label="5 星"]').click();
      await rating.getByRole('button', { name: '应用' }).click();
      await expect(rating).toHaveCount(0);
      await expect(page.getByText('已选择：2', { exact: true })).toHaveCount(0);
      await select();
      await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
      const tags = page.getByRole('dialog', { name: '编辑标签', exact: true });
      await expect(tags).toHaveAccessibleDescription('编辑所选 2 张照片的标签。');
      const available = page.getByRole('listbox', { name: '可用标签', exact: true });
      const search = tags.getByPlaceholder('搜索标签');
      await expect(tags.getByRole('button', { name: '旅行', exact: true })).toHaveCount(0);
      await search.click();
      await expect(available.getByRole('option', { name: '风景', exact: true })).toBeVisible();
      await search.fill('旅');
      await available.getByRole('option', { name: '旅行', exact: true }).click();
      await page.mouse.move(0, 0);
      const selectedTravel = tags.locator('[data-slot="badge"]').filter({ hasText: '旅行' });
      await expect(selectedTravel).toHaveAttribute('data-variant', 'secondary');
      await expect(selectedTravel.getByRole('link')).toHaveCount(0);
      await expect(selectedTravel.getByText('旅行', { exact: true })).toHaveCSS(
        'font-size',
        '12px',
      );
      const removeTravel = tags.getByRole('button', { name: '移除标签 旅行' });
      const travelActions = selectedTravel.locator('[data-tag-actions]');
      await expect(removeTravel).toHaveCount(1);
      await expect(travelActions).toHaveCSS('opacity', width < 640 ? '1' : '0');
      if (width < 640) {
        expect((await removeTravel.boundingBox())!.width).toBe(36);
      } else {
        await expect(travelActions).toHaveCSS('width', '0px');
        await selectedTravel.hover();
        await expect(removeTravel).toBeVisible();
        await expect(travelActions).toHaveCSS('opacity', '1');
        expect((await removeTravel.boundingBox())!.width).toBe(24);
      }
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('风');
      await available.getByRole('option', { name: '风景', exact: true }).click();
      await tags.locator('[data-slot="badge"]').filter({ hasText: '风景' }).hover();
      await tags.getByRole('button', { name: '移除标签 风景' }).click();
      await expect(tags.getByRole('button', { name: '移除标签 风景' })).toHaveCount(0);
      await tags.getByPlaceholder('搜索标签').focus();
      await available.getByRole('option', { name: '风景', exact: true }).click();
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('');
      await expect(tags.getByRole('button', { name: '风景', exact: true })).toHaveCount(0);
      await expect(tags.getByRole('button', { name: '移除标签 风景' })).toHaveCount(1);
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('不存在');
      await expect(available.getByText('没有找到标签', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(available).toHaveCount(0);
      await expect(tags.getByRole('combobox', { name: '搜索标签' })).toBeFocused();
      expect(batchSaves).toHaveLength(2);
      await tags.getByRole('button', { name: '应用', exact: true }).click();
      await expect(tags).toHaveCount(0);
      await select();
      await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
      await tags.getByRole('radio', { name: '覆盖标签', exact: true }).click();
      await expect(tags.getByRole('alert')).toContainText('其他标签会被移除');
      await expect(tags.getByRole('button', { name: '确认覆盖标签' })).toBeDisabled();
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('风');
      await available.getByRole('option', { name: '风景', exact: true }).click();
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('不存在');
      await expect(available.getByText('没有找到标签', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(available).toHaveCount(0);
      await expect(tags).toBeVisible();
      await tags.getByRole('button', { name: '确认覆盖标签', exact: true }).click();
      await expect(tags).toHaveCount(0);
      await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
      const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
      await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
      const details = page.locator('[data-slot="photo-attributes"]');
      await expect(details.locator('[aria-label="5 星"]')).toHaveAttribute('aria-checked', 'true');
      await expect(details.getByRole('button', { name: '移除标签 风景' })).toHaveCount(1);
      await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(0);
      await expect(details.getByRole('button', { name: '旅行', exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(details).toHaveCount(0);
      await expect(viewer.getByRole('button', { name: '照片信息', exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(viewer).toHaveCount(0);
      await select();
      await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
      await tags.getByRole('radio', { name: '清空标签', exact: true }).click();
      await expect(tags.getByRole('alert')).toHaveText('清空所选照片的全部标签？');
      const rect = await tags.getByRole('button', { name: '确认清空标签' }).boundingBox();
      expect(rect!.x).toBeGreaterThanOrEqual(0);
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
      await tags.getByRole('button', { name: '确认清空标签' }).click();
      await expect(tags).toHaveCount(0);
    });
  }
}

test('photo attributes: combines rating and any/all tag filters and resets one group', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.evaluate(async () => {
    for (const [photoId, rating, tagIds] of [
      ['p0000001', 4, ['tag00001', 'tag00002']],
      ['p0000002', 5, ['tag00001']],
    ] as const) {
      await fetch(`/api/v1/photos/${photoId}/attributes`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, tags: { operation: 'add', tagIds } }),
      });
    }
  });
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await expect(filters.getByRole('combobox', { name: '搜索标签' })).toHaveCount(0);
  await expect(filters.getByRole('button', { name: '旅行', exact: true })).toHaveCSS(
    'font-size',
    '14px',
  );
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveCount(0);
  await filters.getByRole('button', { name: '旅行', exact: true }).click();
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveCount(0);
  await filters.getByRole('button', { name: '风景', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveCSS('font-size', '14px');
  await filters.getByRole('radio', { name: '匹配全部' }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await filters.getByRole('button', { name: '风景', exact: true }).click();
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await filters.getByRole('button', { name: '风景', exact: true }).click();
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await page.screenshot({
    path: testInfo.outputPath('photo-attributes-filters.png'),
    animations: 'disabled',
  });
  await filters.getByRole('radio', { name: '5 星', exact: true }).click();
  await expect(page.getByText('没有匹配的照片', { exact: true })).toBeVisible();
  await filters.getByRole('button', { name: '重置整理分组' }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await filters.getByRole('radio', { name: '无标签', exact: true }).click();
  await expect(page.getByText('没有匹配的照片', { exact: true })).toBeVisible();
  await filters.getByRole('button', { name: '旅行', exact: true }).click();
  await page.clock.setFixedTime(new Date(Date.now() + 31_000));
  await page.evaluate(async () => {
    await fetch('/api/v1/tags/tag00001', { method: 'DELETE' });
    window.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(filters.getByText('已从筛选条件中移除被删除的标签。')).toBeVisible();
  await expect(filters.getByRole('button', { name: '旅行', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
});

for (const path of ['/photos', '/albums/album001']) {
  for (const width of [390, 1280]) {
    test(`photo attributes: keeps filter tags visible and ordered after reverse selection in ${path} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await mockApi(page);
      const selectedTagLookups: string[][] = [];
      await page.route('**/api/v1/tags?*', async (route) => {
        const ids = new URL(route.request().url()).searchParams.getAll('tagIds');
        if (ids.length) selectedTagLookups.push(ids);
        return route.fallback();
      });
      await page.goto(path);
      await page.getByRole('button', { name: '筛选照片', exact: true }).click();
      const filters = page.getByRole(width < 1024 ? 'dialog' : 'complementary', {
        name: '筛选照片',
        exact: true,
      });
      const choices = filters.getByRole('toolbar', { name: '标签', exact: true });
      const expectChoices = async () => {
        await expect(filters.getByText('加载中…', { exact: true })).toHaveCount(0);
        await expect(choices.getByRole('button')).toHaveText(['旅行', '风景']);
        await expect(choices.getByRole('button', { name: '旅行', exact: true })).toBeVisible();
        await expect(choices.getByRole('button', { name: '风景', exact: true })).toBeVisible();
      };
      await expectChoices();
      await choices.getByRole('button', { name: '风景', exact: true }).click();
      await expectChoices();
      expect(selectedTagLookups).toEqual([]);
      await expect(choices.getByRole('button', { name: '风景', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await choices.getByRole('button', { name: '旅行', exact: true }).click();
      await expectChoices();
      await expect(choices.locator('[aria-pressed="true"]')).toHaveCount(2);
      await filters.getByRole('radio', { name: '匹配全部' }).click();
      await expectChoices();
      await choices.getByRole('button', { name: '风景', exact: true }).click();
      await expectChoices();
      await filters.getByRole('button', { name: '重置全部筛选' }).click();
      await expectChoices();
      await expect(choices.locator('[aria-pressed="true"]')).toHaveCount(0);
      expect(selectedTagLookups).toEqual([]);
      await choices.getByRole('button', { name: '风景', exact: true }).click();
      await filters.getByRole('button', { name: '重置整理分组' }).click();
      await expectChoices();
      await expect(choices.locator('[aria-pressed="true"]')).toHaveCount(0);
    });
  }
}

test('photo attributes: searches and creates tags in the settings dropdown, then manages their names', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mockApi(page);
  let createFailed = false;
  await page.route('**/api/v1/tags', (route) => {
    if (route.request().method() === 'POST' && !createFailed) {
      createFailed = true;
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Try creating again' } },
      });
    }
    return route.fallback();
  });
  await page.goto('/settings');
  await page.getByRole('link', { name: '标签管理', exact: true }).click();
  await expect(page.getByRole('button', { name: '新建标签', exact: true })).toHaveCount(0);
  const settings = page.getByRole('region', { name: '标签管理' });
  const search = settings.getByPlaceholder('搜索标签');
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  await expect(settings.getByText('搜索标签', { exact: true })).toHaveCount(0);
  await expect(search).toHaveAccessibleName('搜索标签');
  await expect(available).toHaveCount(0);
  await search.focus();
  await expect(search).toHaveValue('');
  await expect(available.getByRole('option', { name: '风景', exact: true })).toBeVisible();
  await search.press('ArrowDown');
  await expect(search).toBeFocused();
  await expect(available.getByRole('option', { name: '旅行', exact: true })).toHaveAttribute(
    'data-highlighted',
    '',
  );
  await page.keyboard.press('Escape');
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await search.fill('   ');
  await expect(available.getByRole('alert')).toHaveText('标签名称需为 1–64 个字符，不能只有空白。');
  await expect(search).toHaveAttribute('aria-invalid', 'true');
  await expect(available.getByRole('option', { name: /创建标签/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(available).toHaveCount(0);
  await expect(settings.getByRole('alert')).toHaveText('标签名称需为 1–64 个字符，不能只有空白。');
  await search.fill('旅');
  await expect(search).toHaveAttribute('aria-invalid', 'false');
  await expect(available.getByRole('option', { name: '风景', exact: true })).toHaveCount(0);
  await search.press('ArrowDown');
  await expect(search).toHaveAttribute(
    'aria-activedescendant',
    (await available.getByRole('option', { name: '旅行', exact: true }).getAttribute('id'))!,
  );
  await search.press('Enter');
  await expect(available).toHaveCount(0);
  await expect(search).toHaveValue('旅行');
  await settings.getByText('旅行', { exact: true }).hover();
  await expect(page.getByRole('button', { name: '重命名标签「旅行」' })).toBeVisible();
  await expect(page.getByRole('button', { name: '重命名标签「风景」' })).toHaveCount(0);
  await search.click();
  await expect(available.getByRole('option', { name: '旅行', exact: true })).toBeVisible();
  await expect(available.getByRole('option', { name: '创建标签「旅行」' })).toHaveCount(0);
  await search.fill('家庭');
  const create = available.getByRole('option', { name: '创建标签「家庭」' });
  const emptyMessage = available.getByText('没有找到标签', { exact: true });
  await expect(emptyMessage).toBeVisible();
  const emptyBounds = (await emptyMessage.boundingBox())!;
  const createBounds = (await create.boundingBox())!;
  expect(createBounds.y).toBeGreaterThanOrEqual(emptyBounds.y + emptyBounds.height);
  await create.click();
  await expect(available.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(search).toHaveValue('家庭');
  await settings.locator('#tags-title').click();
  await expect(available).toHaveCount(0);
  await expect(settings.getByRole('alert')).toContainText('服务暂时不可用');
  await search.click();
  await create.click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await settings.getByText('家庭', { exact: true }).hover();
  await page.getByRole('button', { name: '重命名标签「家庭」' }).click();
  const rename = page.getByRole('dialog', { name: '重命名标签', exact: true });
  await rename.getByRole('textbox').fill('   ');
  await expect(rename.getByRole('alert')).toHaveText('标签名称需为 1–64 个字符，不能只有空白。');
  await expect(rename.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
  await rename.getByRole('textbox').fill(' 风景 ');
  await rename.getByRole('button', { name: '保存', exact: true }).click();
  await expect(rename.getByRole('alert')).toHaveText('该标签名称已存在，请换一个名称。');
  await expect(rename.getByRole('textbox')).toHaveValue(' 风景 ');
  await expect(rename.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  await rename.getByRole('textbox').fill('家人');
  await expect(rename.getByRole('alert')).toHaveCount(0);
  await expect(rename.getByRole('textbox')).toHaveAttribute('aria-invalid', 'false');
  await rename.getByRole('button', { name: '保存', exact: true }).click();
  await expect(rename).toHaveCount(0);
  await settings.getByText('家人', { exact: true }).hover();
  await page.getByRole('button', { name: '删除标签「家人」' }).click();
  const deletion = page.getByRole('dialog', { name: '删除标签', exact: true });
  await expect(deletion).toContainText('删除标签「家人」，并从图库的 0 张照片中移除此标签？');
  await deletion.getByRole('button', { name: '删除标签', exact: true }).click();
  await expect(deletion).toHaveCount(0);
  await expect(page.getByRole('button', { name: '删除标签「家人」' })).toHaveCount(0);
});

for (const [path, width] of [
  ['/photos', 1280],
  ['/albums/album001', 390],
] as const) {
  test(`photo details tag links open tag details and Back restores the photo from ${path}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const fixture = await mockApi(page, 4);
    const tagName = 'Travel, Places \\ 2026';
    fixture.addTag('tag00003', tagName);
    fixture.setPhotoTags('p0000001', ['tag00002', 'tag00003']);
    fixture.setPhotoTags('p0000002', ['tag00002']);
    fixture.setPhotoTags('p0000003', ['tag00003']);
    fixture.membership.delete('p0000003');
    await page.goto(path);

    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page
      .locator('[role="dialog"]')
      .filter({ has: page.locator('[data-viewer-backdrop]') });
    await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
    const details = page.locator('[data-slot="photo-attributes"]');
    const link = details.getByRole('link', { name: tagName, exact: true });
    await link.click();

    await expect(page).toHaveURL('/tags/tag00003');
    await expect(viewer).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '照片 p0000003', exact: true })).toBeVisible();

    await page.getByRole('link', { name: '返回', exact: true }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname === path && url.searchParams.get('photo') === 'p0000001',
    );
    await expect(viewer).toBeVisible();
  });
}

test('managed tag links keep the detail scope through viewer navigation and filter reset', async ({
  page,
}) => {
  const fixture = await mockApi(page, 4);
  fixture.setPhotoTags('p0000001', ['tag00001']);
  fixture.setPhotoTags('p0000002', ['tag00002']);
  fixture.setPhotoTags('p0000003', ['tag00001']);
  await page.goto('/settings/tags');

  await page.getByRole('link', { name: /旅行/ }).click();
  await expect(page).toHaveURL('/tags/tag00001');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000003', exact: true })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/tags$/);
  await page.getByRole('link', { name: /旅行/ }).click();
  await expect(page).toHaveURL('/tags/tag00001');
  await page.reload();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page).toHaveURL('/tags/tag00001?photo=p0000001');
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/tags/tag00001');

  await page.getByRole('button', { name: /筛选照片/ }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片', exact: true });
  const tags = filters.getByRole('toolbar', { name: '标签', exact: true });
  await expect(tags.getByRole('button', { name: '旅行', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await tags.getByRole('button', { name: '风景', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(0);
  await filters.getByRole('button', { name: '重置全部筛选', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await expect(page).toHaveURL('/tags/tag00001');
});

test('tag details reuse toolbar rename and delete dialogs and return to the source', async ({
  page,
}) => {
  const fixture = await mockApi(page, 1);
  fixture.setPhotoTags('p0000001', ['tag00001']);
  await page.goto('/settings/tags');
  await page.getByRole('link', { name: /旅行/ }).click();
  const more = page.getByRole('button', { name: '更多操作', exact: true });
  await more.click();
  await page.getByRole('menuitem', { name: '重命名' }).click();
  const rename = page.getByRole('dialog', { name: '重命名标签' });
  await expect(rename.locator('[data-toolbar-panel]')).toBeVisible();
  await rename.getByRole('textbox').fill('新旅行');
  await rename.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('heading', { name: '新旅行' })).toBeVisible();
  await expect(page).toHaveURL('/tags/tag00001');
  await more.click();
  await page.getByRole('menuitem', { name: '删除' }).click();
  const deletion = page.getByRole('dialog', { name: '删除标签' });
  await expect(deletion.locator('[data-toolbar-panel]')).toBeVisible();
  await deletion.getByRole('button', { name: '删除标签' }).click();
  await expect(page).toHaveURL('/settings/tags');
  await expect(page.getByRole('link', { name: /新旅行/ })).toHaveCount(0);
});

test('gallery keeps tag filters local and ignores legacy tag links', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fixture = await mockApi(page, 3);
  fixture.setPhotoTags('p0000001', ['tag00001']);
  fixture.setPhotoTags('p0000002', ['tag00002']);
  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片', exact: true });
  await filters.getByRole('button', { name: '旅行', exact: true }).click();
  await filters.getByRole('button', { name: '风景', exact: true }).click();

  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos).toHaveCount(2);
  await expect(page).toHaveURL('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page).toHaveURL('/photos?photo=p0000001');
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/photos');
  await expect(photos).toHaveCount(2);
  await page.goto('/photos?tags=Renamed');
  await expect(photos).toHaveCount(3);
});

test('tag details use stable IDs and missing IDs never show the full gallery', async ({ page }) => {
  const fixture = await mockApi(page, 1);
  fixture.addTag('tag00003', 'Travel, Places \\ 2026');
  fixture.setPhotoTags('p0000001', ['tag00003']);
  await page.goto('/settings/tags');
  await page.getByRole('link', { name: /Travel, Places/ }).click();
  await expect(page).toHaveURL('/tags/tag00003');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);

  await page.goto('/tags/tag99999');
  await expect(page.getByText('此标签不存在。')).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(0);
});

for (const [width, theme, material] of [
  [1280, 'light', 'glass'],
  [320, 'dark', 'solid'],
] as const) {
  test(`photo attributes: compact managed tags keep long names and actions reachable at ${width}px`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
    await page.addInitScript(
      ({ theme, material }) => {
        localStorage.setItem('theme', theme);
        localStorage.setItem(
          'day-r-preferences',
          JSON.stringify({ state: { material }, version: 0 }),
        );
      },
      { theme, material },
    );
    await mockApi(page);
    const tags = [
      { tagId: 'tag00001', name: '旅行', photosCount: 12 },
      { tagId: 'tag00002', name: '风景', photosCount: 0 },
      { tagId: 'tag00003', name: 'W'.repeat(64), photosCount: 12345 },
    ];
    await page.route('**/api/v1/tags?**', (route) =>
      route.fulfill({ json: { tags, total: tags.length, take: 50, skip: 0 } }),
    );
    await page.goto('/settings/tags');
    const settings = page.getByRole('region', { name: '标签管理' });
    const chips = settings.locator('li');
    await expect(chips).toHaveCount(3);
    await expect(chips.first()).toContainText('12 张照片');
    const heading = settings.getByRole('heading', { name: '标签管理', exact: true });
    const listBounds = (await settings.getByRole('list').boundingBox())!;
    const chipPositions = () =>
      chips.evaluateAll((elements) =>
        elements.map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
    const restingPositions = await chipPositions();
    if (width === 1280) {
      expect(restingPositions[0].y).toBe(restingPositions[1].y);
      expect(restingPositions[0].width).toBeLessThan(140);
    }
    for (const tag of tags) {
      const chip = chips.filter({ has: page.getByText(tag.name, { exact: true }) });
      const link = chip.getByRole('link');
      const actions = chip.locator('[data-tag-actions]');
      const edit = chip.getByRole('button', { name: `重命名标签「${tag.name}」`, exact: true });
      const remove = chip.getByRole('button', { name: `删除标签「${tag.name}」`, exact: true });
      if (width === 1280) {
        await expect(actions).toHaveCSS('opacity', '0');
        await link.hover();
      }
      await expect(actions).toHaveCSS('opacity', '1');
      await expect(actions).toHaveCSS('width', width === 1280 ? '56px' : '80px');
      await expect(edit).toBeInViewport({ ratio: 1 });
      await expect(remove).toBeInViewport({ ratio: 1 });
      const linkBounds = (await link.boundingBox())!;
      const editBounds = (await edit.boundingBox())!;
      const removeBounds = (await remove.boundingBox())!;
      expect(editBounds.x).toBeGreaterThanOrEqual(linkBounds.x + linkBounds.width);
      expect(removeBounds.x).toBeGreaterThanOrEqual(editBounds.x + editBounds.width);
      expect(removeBounds.x + removeBounds.width).toBeLessThanOrEqual(
        listBounds.x + listBounds.width,
      );
      if (width === 1280) {
        await remove.hover();
        await expect(actions).toHaveCSS('opacity', '1');
        const positions = await chipPositions();
        for (let index = 0; index < positions.length; index++) {
          for (const other of positions.slice(index + 1)) {
            const current = positions[index];
            expect(
              current.x + current.width <= other.x ||
                other.x + other.width <= current.x ||
                current.y + current.height <= other.y ||
                other.y + other.height <= current.y,
            ).toBe(true);
          }
        }
        await heading.hover();
        await expect(actions).toHaveCSS('opacity', '0');
        await expect(actions).toHaveCSS('width', '0px');
      } else {
        for (const bounds of [editBounds, removeBounds]) {
          expect(bounds.width).toBeGreaterThanOrEqual(36);
          expect(bounds.height).toBeGreaterThanOrEqual(36);
        }
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );

    if (width === 320) return;
    const chip = chips.first();
    const actions = chip.locator('[data-tag-actions]');
    const edit = chip.getByRole('button', { name: '重命名标签「旅行」', exact: true });
    const remove = chip.getByRole('button', { name: '删除标签「旅行」', exact: true });
    const trigger = chip.getByRole('link');
    await trigger.hover();
    await expect(actions).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expect(actions).toHaveCSS('opacity', '0');
    await expect(actions).toHaveCSS('width', '0px');
    await heading.hover();
    await page.emulateMedia({ reducedMotion: 'reduce' });

    await page.keyboard.press('Tab');
    await trigger.focus();
    await expect(actions).toHaveCSS('opacity', '1');
    await expect(actions).toHaveCSS('transition-duration', '0s');
    const tab = browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    await page.keyboard.press(tab);
    await expect(edit).toBeFocused();
    await page.keyboard.press(tab);
    await expect(remove).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(actions).toHaveCSS('opacity', '0');
    await expect(actions).toHaveCSS('width', '0px');
    await expect(trigger).toBeFocused();
    await page.keyboard.press(tab);
    await expect(edit).toBeFocused();
    await page.keyboard.press('Enter');
    const rename = page.getByRole('dialog', { name: '重命名标签', exact: true });
    await rename.getByRole('button', { name: '取消', exact: true }).click();
    await expect(rename).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

test('tag actions stay open when expansion wraps a row-end tag', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/settings/tags');
  const list = page.getByRole('region', { name: '标签管理' }).getByRole('list');
  const chips = list.getByRole('listitem');
  await expect(chips).toHaveCount(2);
  await list.evaluate((element) => {
    const items = Array.from(element.children);
    element.style.width = `${items.reduce((sum, item) => sum + item.getBoundingClientRect().width, 0) + 16}px`;
  });
  const actions = chips.last().locator('[data-tag-actions]');
  await chips.last().getByRole('link').hover();
  await expect(actions).toHaveCSS('width', '56px');
  const top = (await chips.first().boundingBox())!;
  const wrapped = (await chips.last().boundingBox())!;
  expect(wrapped.y).toBeGreaterThanOrEqual(top.y + top.height);
  await chips.last().getByRole('button', { name: '重命名标签「风景」' }).hover();
  await expect(actions).toHaveCSS('opacity', '1');
});

test.describe('touch tag management', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 800 } });

  test('keeps both actions and the photo link directly tappable', async ({ page }) => {
    const fixture = await mockApi(page);
    fixture.setPhotoTags('p0000001', ['tag00001']);
    await page.goto('/settings/tags');
    const tag = page.getByRole('listitem').filter({ hasText: '旅行' });
    const edit = tag.getByRole('button', { name: '重命名标签「旅行」', exact: true });
    const remove = tag.getByRole('button', { name: '删除标签「旅行」', exact: true });
    await expect(edit).toBeVisible();
    await expect(remove).toBeVisible();
    await edit.tap();
    const rename = page.getByRole('dialog', { name: '重命名标签', exact: true });
    await rename.getByRole('button', { name: '取消', exact: true }).tap();
    await expect(rename).toHaveCount(0);
    await remove.tap();
    const deletion = page.getByRole('dialog', { name: '删除标签', exact: true });
    await deletion.getByRole('button', { name: '取消', exact: true }).tap();
    await expect(deletion).toHaveCount(0);
    await tag.getByRole('link').tap();
    await expect(page).toHaveURL('/tags/tag00001');
    await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  });
});

test('bulk tag chips preserve selection order independently of candidate and lookup order', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  for (const id of ['p0000001', 'p0000002']) {
    await page.getByRole('button', { name: `照片 ${id}`, exact: true }).focus();
    await page.keyboard.press('Space');
  }
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑标签', exact: true });
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  const search = dialog.getByPlaceholder('搜索标签');
  const chips = dialog.locator('[data-slot="badge"] > [data-tag-label]');
  await search.click();
  await search.fill('风');
  await available.getByRole('option', { name: '风景', exact: true }).click();
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await search.click();
  await available.getByRole('option', { name: '旅行', exact: true }).click();
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(chips).toHaveText(['风景', '旅行']);
  await dialog.locator('[data-slot="badge"]').filter({ hasText: '风景' }).hover();
  await dialog.getByRole('button', { name: '移除标签 风景', exact: true }).click();
  await expect(chips).toHaveText(['旅行']);
  await search.click();
  await available.getByRole('option', { name: '风景', exact: true }).click();
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(chips).toHaveText(['旅行', '风景']);
  await search.fill('新标签');
  await available.getByRole('option', { name: '创建并选择「新标签」', exact: true }).click();
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(chips).toHaveText(['旅行', '风景', '新标签']);
});

test('tag recommendations cap empty searches at five, replenish selections, and keep full search and filters', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  const tags = Array.from({ length: 58 }, (_, index) => ({
    tagId: `tag${String(index + 1).padStart(5, '0')}`,
    name: index === 0 ? '旅行' : index === 1 ? '风景' : `标签 ${index + 1}`,
    photosCount: 580 - index * 10,
  }));
  const requests: { take: number; skip: number; excluded: string[]; search: string }[] = [];
  await page.route('**/api/v1/tags?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const search = params.get('search') ?? '';
    const excluded = params.getAll('excludeTagIds');
    const ids = params.getAll('tagIds');
    const take = Number(params.get('take'));
    const skip = Number(params.get('skip'));
    requests.push({ take, skip, excluded, search });
    const matches = tags.filter(
      (tag) =>
        tag.name.includes(search) &&
        !excluded.includes(tag.tagId) &&
        (!ids.length || ids.includes(tag.tagId)),
    );
    return route.fulfill({
      json: { tags: matches.slice(skip, skip + take), total: matches.length, take, skip },
    });
  });

  await page.goto('/settings/tags');
  const settings = page.getByRole('region', { name: '标签管理' });
  await expect(settings.locator('li').first()).toBeVisible();
  await settings.locator('li').last().scrollIntoViewIfNeeded();
  await expect(settings.locator('li')).toHaveCount(58);
  const search = settings.getByPlaceholder('搜索标签');
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  const expectFullSearch = async () => {
    await expect(available.getByRole('option', { name: '标签 3', exact: true })).toBeVisible();
    const sentinel = available.locator('[data-slot="infinite-scroll"]');
    if (await sentinel.count()) await sentinel.scrollIntoViewIfNeeded();
    await expect(available.getByRole('option', { name: /^标签 / })).toHaveText(
      tags.slice(2).map((tag) => tag.name),
    );
  };
  await search.focus();
  await expect(available.getByRole('option')).toHaveText(tags.slice(0, 5).map((tag) => tag.name));
  await expect(available.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  await search.fill('标签');
  await expectFullSearch();

  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  const details = page.locator('[data-slot="photo-attributes"]');
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  await expect(available.getByRole('option')).toHaveText(tags.slice(0, 5).map((tag) => tag.name));
  await available.getByRole('option', { name: '旅行', exact: true }).click();
  await expect(details.getByRole('button', { name: '移除标签 旅行', exact: true })).toHaveCount(1);
  await expect(available).toHaveCount(0);
  await details.getByRole('combobox', { name: '搜索标签' }).click();
  await expect(available.getByRole('option')).toHaveText(tags.slice(1, 6).map((tag) => tag.name));
  await expect(available.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  expect(requests).toContainEqual({ take: 5, skip: 0, excluded: ['tag00001'], search: '' });
  expect(
    requests.filter((request) => request.take === 5).every((request) => request.skip === 0),
  ).toBe(true);
  await details.getByPlaceholder('搜索标签').fill('标签');
  await expectFullSearch();
  expect(requests).toContainEqual({ take: 50, skip: 50, excluded: [], search: '标签' });

  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片', exact: true });
  await expect(filters.getByRole('combobox', { name: '搜索标签' })).toHaveCount(0);
  await expect(
    filters.getByRole('toolbar', { name: '标签', exact: true }).getByRole('button').first(),
  ).toBeVisible();
  await filters
    .getByRole('toolbar', { name: '标签', exact: true })
    .getByRole('button')
    .last()
    .scrollIntoViewIfNeeded();
  await expect(
    filters.getByRole('toolbar', { name: '标签', exact: true }).getByRole('button'),
  ).toHaveText(tags.map((tag) => tag.name));
});

test('photo attributes: failed inline saves are retryable and phone tag input isolates keyboard navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await mockApi(page);
  let failed = false;
  let tagFailed = false;
  await page.route('**/api/v1/photos/p0000001/attributes', async (route) => {
    if (!failed) {
      failed = true;
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Try saving again' } },
      });
    }
    if (route.request().postDataJSON().tags && !tagFailed) {
      tagFailed = true;
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Try tagging again' } },
      });
    }
    return route.fallback();
  });
  await page.goto('/photos');
  const openPhoto = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await openPhoto.click();
  const viewer = page
    .locator('[role="dialog"]')
    .filter({ has: page.locator('[data-viewer-backdrop]') });
  await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
  const details = page.locator('[data-slot="photo-attributes"]');
  await details.locator('[aria-label="3 星"]').click();
  await expect(details.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(details.locator('[aria-label="3 星"]')).toHaveAttribute('aria-checked', 'false');
  await details.getByRole('button', { name: '重试', exact: true }).click();
  await expect(details.locator('[aria-label="3 星"]')).toHaveAttribute('aria-checked', 'true');
  await expect(details.getByRole('button', { name: /清除评分|未评分/ })).toHaveCount(0);
  await details.getByRole('radio', { name: '2 星', exact: true }).click();
  await expect(details.getByRole('radio', { name: '2 星', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await details.getByRole('radio', { name: '2 星', exact: true }).click();
  await expect(details.locator('[aria-checked="true"]')).toHaveCount(0);
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  await details.getByRole('combobox', { name: '搜索标签' }).fill('   ');
  await expect(available.getByRole('alert')).toHaveText('标签名称需为 1–64 个字符，不能只有空白。');
  await expect(available.getByRole('option', { name: /创建并选择/ })).toHaveCount(0);
  await details.getByRole('combobox', { name: '搜索标签' }).fill('旅');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000001/);
  await available.getByRole('option', { name: '旅行', exact: true }).click();
  await expect(details.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toHaveValue('');
  await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(0);
  await details.getByRole('button', { name: '重试', exact: true }).click();
  await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(1);
  await details.getByPlaceholder('搜索标签').click();
  await expect(available).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(available).toHaveCount(0);
  await expect(details).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(viewer).toBeVisible();
});

for (const width of [390, 1280]) {
  test(`photo attributes: single rating saves immediately with rollback and retry at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/photos');
    await page.evaluate(async () => {
      await fetch('/api/v1/photos/p0000001/attributes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating: 2,
          tags: { operation: 'add', tagIds: ['tag00001'] },
        }),
      });
    });
    const saves: unknown[] = [];
    let rejectNext = false;
    let releaseSave = () => {};
    const saveGate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    await page.route('**/api/v1/photos/p0000001/attributes', async (route) => {
      saves.push(route.request().postDataJSON());
      if (saves.length === 1) await saveGate;
      if (rejectNext) {
        rejectNext = false;
        return route.fulfill({
          status: 503,
          json: { error: { code: 'UNAVAILABLE', message: 'Try rating again' } },
        });
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).focus();
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: '更多操作', exact: true }).click();
    await page.getByRole('menuitem', { name: '设置星级', exact: true }).click();
    const editor = page.getByRole('dialog', { name: '设置星级', exact: true });
    const done = editor.getByRole('button', { name: '完成', exact: true });
    await expect(editor).toHaveAccessibleDescription('设置照片的星级。');
    await expect(editor.getByRole('radio', { name: '2 星', exact: true })).toBeChecked();
    await expect(editor.getByRole('button', { name: /应用|取消|添加标签/ })).toHaveCount(0);
    await editor.getByRole('radio', { name: '4 星', exact: true }).click();
    try {
      await expect(editor.getByRole('radio', { name: '4 星', exact: true })).toBeChecked();
      await expect(done).toBeDisabled();
      await expect(editor.getByRole('radio', { name: '5 星', exact: true })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(editor).toBeVisible();
    } finally {
      releaseSave();
    }
    await expect(done).toBeEnabled();
    rejectNext = true;
    await editor.getByRole('radio', { name: '5 星', exact: true }).click();
    await expect(editor.getByRole('alert')).toContainText('服务暂时不可用');
    await expect(editor.getByRole('radio', { name: '4 星', exact: true })).toBeChecked();
    await editor.getByRole('button', { name: '重试', exact: true }).click();
    await expect(editor.getByRole('radio', { name: '5 星', exact: true })).toBeChecked();
    await expect(done).toBeEnabled();
    await editor.getByRole('radio', { name: '5 星', exact: true }).click();
    await expect(editor.locator('[aria-checked="true"]')).toHaveCount(0);
    await expect(done).toBeEnabled();
    await done.click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByText('已选择：1', { exact: true })).toHaveCount(0);
    expect(saves).toEqual([{ rating: 4 }, { rating: 5 }, { rating: 5 }, { rating: null }]);
    const saved = await page.evaluate(async () => {
      const response = await fetch('/api/v1/photos/p0000001');
      return response.json();
    });
    expect(saved).toMatchObject({
      rating: null,
      tags: [{ tagId: 'tag00001', name: '旅行' }],
    });
  });

  test(`photo attributes: single selection edits existing tags immediately at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/photos');
    await page.evaluate(async () => {
      await fetch('/api/v1/photos/p0000001/attributes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: { operation: 'add', tagIds: ['tag00001'] } }),
      });
    });
    let failed = true;
    await page.route('**/api/v1/photos/p0000001', (route) => {
      if (failed) {
        return route.fulfill({
          status: 503,
          json: { error: { code: 'UNAVAILABLE', message: 'Try loading again' } },
        });
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).focus();
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: '更多操作', exact: true }).click();
    await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
    const editor = page.getByRole('dialog', { name: '编辑标签', exact: true });
    await expect(editor).toHaveAccessibleDescription('修改照片的标签。');
    await expect(editor.getByRole('alert')).toContainText('服务暂时不可用');
    failed = false;
    await editor.getByRole('button', { name: '重试' }).click();
    await expect(editor.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(1);
    await expect(editor.getByRole('radio')).toHaveCount(0);
    await expect(editor.getByRole('button', { name: '应用' })).toHaveCount(0);
    await expect(editor.getByPlaceholder('搜索标签')).toHaveCount(0);
    await editor.getByRole('button', { name: '添加标签', exact: true }).click();
    const available = page.getByRole('listbox', { name: '可用标签' });
    await expect(available).toBeVisible();
    const bounds = await available.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: testInfo.outputPath('single-photo-tags.png'),
      animations: 'disabled',
    });
    await available.getByRole('option', { name: '风景', exact: true }).click();
    await expect(editor.getByRole('button', { name: '移除标签 风景' })).toHaveCount(1);
    let releaseCreation = () => {};
    const creationGate = new Promise<void>((resolve) => {
      releaseCreation = resolve;
    });
    await page.route('**/api/v1/tags', async (route) => {
      if (route.request().method() === 'POST') await creationGate;
      return route.fallback();
    });
    await editor.getByPlaceholder('搜索标签').fill('家庭');
    await available.getByRole('option', { name: '创建并选择「家庭」' }).click();
    try {
      await expect(
        editor.getByRole('button', { name: '完成', exact: true, includeHidden: true }),
      ).toBeDisabled();
    } finally {
      releaseCreation();
    }
    await expect(editor.getByRole('button', { name: '移除标签 家庭' })).toHaveCount(1);
    await editor.locator('[data-slot="badge"]').filter({ hasText: '家庭' }).hover();
    await editor.getByRole('button', { name: '移除标签 家庭' }).click();
    await expect(editor.getByRole('button', { name: '移除标签 家庭' })).toHaveCount(0);
    await editor.locator('[data-slot="badge"]').filter({ hasText: '旅行' }).hover();
    await editor.getByRole('button', { name: '移除标签 旅行' }).click();
    await expect(editor.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(0);
    await editor.getByRole('button', { name: '完成', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByText('已选择：1', { exact: true })).toHaveCount(0);
    const tags = await page.evaluate(async () =>
      Promise.all(
        ['p0000001', 'p0000002'].map(
          async (id) => (await (await fetch(`/api/v1/photos/${id}`)).json()).tags,
        ),
      ),
    );
    expect(tags).toEqual([[{ tagId: 'tag00002', name: '风景' }], []]);
  });
}

for (const path of ['/photos', '/albums/album001']) {
  for (const width of [390, 1280]) {
    test(`photo attributes: star comparisons in ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({
        colorScheme: width === 390 ? 'dark' : 'light',
        reducedMotion: 'reduce',
      });
      await mockApi(page, 6);
      await page.goto(path);
      await page.evaluate(async () => {
        for (let rating = 1; rating <= 5; rating++) {
          await fetch(`/api/v1/photos/p000000${rating + 1}/attributes`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rating }),
          });
        }
      });
      await page.getByRole('button', { name: '筛选照片', exact: true }).click();
      const filters = page.getByRole(width < 1024 ? 'dialog' : 'complementary', {
        name: '筛选照片',
        exact: true,
      });
      const photos = page.getByRole('button', { name: /^照片 p/, includeHidden: true });
      await expect(filters.getByRole('button', { name: '未评分', exact: true })).toHaveCount(0);
      await filters.getByRole('radio', { name: '3 星', exact: true }).click();
      await expect(photos).toHaveCount(3);
      await expect(
        page.getByRole('button', { name: '照片 p0000001', exact: true, includeHidden: true }),
      ).toHaveCount(0);
      await filters.getByRole('button', { name: '星级大于等于（点击切换）', exact: true }).click();
      await expect(photos).toHaveCount(1);
      await expect(
        page.getByRole('button', { name: '照片 p0000004', exact: true, includeHidden: true }),
      ).toHaveCount(1);
      await filters.getByRole('button', { name: '星级等于（点击切换）', exact: true }).click();
      await expect(photos).toHaveCount(3);
      await expect(
        page.getByRole('button', { name: '照片 p0000002', exact: true, includeHidden: true }),
      ).toHaveCount(1);
      await expect(
        page.getByRole('button', { name: '照片 p0000006', exact: true, includeHidden: true }),
      ).toHaveCount(0);
      await filters.getByRole('button', { name: '星级小于等于（点击切换）', exact: true }).click();
      await expect(photos).toHaveCount(3);
      await expect(
        page.getByRole('button', { name: '照片 p0000006', exact: true, includeHidden: true }),
      ).toHaveCount(1);
      await filters.getByRole('radio', { name: '3 星', exact: true }).click();
      await expect(photos).toHaveCount(6);
      await filters.getByRole('radio', { name: '5 星', exact: true }).click();
      const lastStar = await filters
        .getByRole('radio', { name: '5 星', exact: true })
        .boundingBox();
      expect(lastStar!.x + lastStar!.width).toBeLessThanOrEqual(width);
      await expect(photos).toHaveCount(1);
      await filters.getByRole('button', { name: '重置整理分组' }).click();
      await expect(photos).toHaveCount(6);
      await expect(filters.locator('[aria-checked="true"]')).toHaveCount(0);
      await expect(
        filters.getByRole('button', { name: '星级大于等于（点击切换）', exact: true }),
      ).toBeVisible();
    });
  }
}

test('stops automatic pagination when the total exactly fills the first page', async ({ page }) => {
  const pagination = await mockApi(page, (take) => take);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(pagination.pageSize);
  await expect(page.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  await expect(page.getByRole('slider', { name: /照片时间轴/ })).toHaveCount(0);
});

async function mockTimeline(page: Page) {
  await mockApi(page);
  const months = [
    { month: '2026-01', offset: 0 },
    { month: '2024-06', offset: 20 },
    { month: '2021-08', offset: 50 },
  ];
  const descendingOffsets = [...months].reverse();
  await page.route('**/api/v1/photos/timeline?**', (route) => route.fulfill({ json: months }));
  const offsets: number[] = [];
  await page.route('**/api/v1/photos?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const skip = Number(params.get('skip'));
    const take = Number(params.get('take'));
    offsets.push(skip);
    const photos = Array.from({ length: Math.min(take, 60 - skip) }, (_, index) => {
      const position = skip + index;
      const period = descendingOffsets.find((month) => month.offset <= position)!;
      return { ...photo(position + 1), timelineAt: `${period.month}-15T00:00:00Z` };
    });
    return route.fulfill({ json: { skip, take, total: 60, groups: [{ title: '', photos }] } });
  });
  return offsets;
}

touchTest(
  'photo timeline previews a drag and jumps directly to an unloaded month',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    const offsets = await mockTimeline(page);
    await page.goto('/photos');
    const slider = page.getByRole('slider', { name: /照片时间轴/ });
    await expect(slider).toHaveAttribute('aria-valuetext', '2026年1月');
    const rail = slider.locator('xpath=ancestor::aside');
    await expect(rail).toHaveCSS('opacity', '0');
    const gallery = page.locator('[data-slot="photo-gallery"]');
    const galleryWidth = (await gallery.boundingBox())!.width;
    expect(await gallery.evaluate((element) => getComputedStyle(element).paddingRight)).toBe('4px');
    const bounds = (await rail.boundingBox())!;
    expect(bounds.width).toBe(64);
    expect(bounds.x + bounds.width).toBe(
      await page.evaluate(() => document.documentElement.clientWidth),
    );
    const x = bounds.x + 4;
    const dateLabel = rail.locator('[data-slot="photo-timeline-label"]');
    const labelRight = () => dateLabel.evaluate((element) => element.getBoundingClientRect().right);
    const restingLabelRight = await labelRight();
    await page.mouse.move(x, bounds.y + bounds.height * 0.4);
    await expect(rail).toHaveCSS('opacity', '1');
    expect((await rail.boundingBox())!.width).toBe(bounds.width);
    expect(Math.abs((await labelRight()) - restingLabelRight)).toBeLessThan(1);
    const track = (await rail.locator('[data-slot="photo-timeline-track"]').boundingBox())!;
    expect(track.x - (await labelRight())).toBeGreaterThan(6);
    expect(track.x - (await labelRight())).toBeLessThan(20);
    expect((await gallery.boundingBox())!.width).toBe(galleryWidth);
    await expect(rail.getByText('2024', { exact: true })).toBeVisible();
    await expect(rail.getByText('2024年6月')).toBeVisible();
    await page.mouse.down();
    await page.mouse.move(x, bounds.y + bounds.height * 0.45);
    const firstPosition = Number(await slider.getAttribute('aria-valuenow'));
    await page.mouse.move(x, bounds.y + bounds.height * 0.6);
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeGreaterThan(firstPosition + 5);
    await expect(slider).toHaveAttribute('aria-valuetext', '2024年6月');
    await page.mouse.move(x, bounds.y + bounds.height * 0.9);
    await expect(rail.getByText('2021年8月')).toBeVisible();
    expect(offsets).not.toContain(40);
    await page.mouse.up();

    await expect(page.getByRole('button', { name: '照片 p0000054' })).toBeInViewport();
    await expect(page.getByRole('button', { name: '照片 p0000001' })).toHaveCount(0);
    await expect(slider).toHaveAttribute('aria-valuetext', '2021年8月');
    expect(offsets).toContain(40);
    expect(offsets).not.toContain(30);
    await expect(page.getByText(/从 .* 开始浏览|返回列表开头/)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.mouse.move(150, 100);
    await expect(rail).toHaveCSS('opacity', '0');
    await page.evaluate(async () => {
      const scrolled = new Promise<void>((resolve) => {
        window.addEventListener('scroll', () => resolve(), { once: true });
      });
      window.scrollBy({ top: -72, behavior: 'instant' });
      await scrolled;
    });
    await expect(rail).toHaveAttribute('data-visible', 'false');
    await page.mouse.wheel(0, -900);
    await expect(rail).toHaveAttribute('data-visible', 'true');
    expect(Math.abs((await labelRight()) - restingLabelRight)).toBeLessThan(1);
    await expect(rail).toHaveCSS('opacity', '0');
    expect((await rail.boundingBox())!.width).toBe(bounds.width);
    expect(Math.abs((await labelRight()) - restingLabelRight)).toBeLessThan(1);

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(page.locator('[data-photo-id="p0000031"]')).toBeAttached();
    await page.locator('[data-photo-id="p0000041"]').scrollIntoViewIfNeeded();
    await expect(slider).toHaveAttribute('aria-valuetext', '2024年6月');
    await page.locator('[data-photo-id="p0000060"]').scrollIntoViewIfNeeded();
    await expect(slider).toHaveAttribute('aria-valuetext', '2021年8月');

    await slider.press('Home');
    await expect(page.getByRole('button', { name: '照片 p0000001' })).toBeVisible();
    await expect(slider).toHaveAttribute('aria-valuetext', '2026年1月');

    await page.locator('[data-photo-id="p0000010"]').scrollIntoViewIfNeeded();
    await page.locator('[data-photo-id="p0000020"]').scrollIntoViewIfNeeded();
    await page
      .locator('[data-photo-id="p0000021"]')
      .evaluate((tile) => tile.scrollIntoView({ block: 'start' }));
    await expect(slider).toHaveAttribute('aria-valuetext', '2024年6月');

    await page.touchscreen.tap(x, bounds.y);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(slider).toHaveAttribute('aria-valuetext', '2026年1月');
    await expect(page.getByRole('button', { name: '照片 p0000001' })).toBeInViewport();
  },
);

test('photo timeline keeps the visible photo anchored when loading earlier pages', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.emulateMedia({ colorScheme: 'light' });
  await mockTimeline(page);
  let releasePrevious: (() => void) | undefined;
  const previousResponse = new Promise<void>((resolve) => {
    releasePrevious = resolve;
  });
  let holdPrevious = false;
  let attempts = 0;
  let failPrevious = false;
  await page.route('**/api/v1/photos?**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (holdPrevious && params.get('take') === '10' && params.get('skip') === '30') {
      attempts++;
      if (failPrevious) {
        return route.fulfill({
          status: 400,
          json: { error: { code: 'BAD_REQUEST', message: 'Previous page unavailable' } },
        });
      }
      await previousResponse;
    }
    return route.fallback();
  });
  await page.goto('/photos');
  const rail = page.locator('[data-slot="photo-timeline"]');
  const slider = rail.getByRole('slider');
  await expect(rail).toHaveCSS('opacity', '0');
  expect(
    await page
      .locator('[data-slot="photo-gallery"]')
      .evaluate((element) => getComputedStyle(element).paddingRight),
  ).toBe('0px');
  const bounds = (await rail.boundingBox())!;
  expect(bounds.width).toBe(64);
  expect(bounds.x + bounds.width).toBe(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
  const dateLabel = rail.locator('[data-slot="photo-timeline-label"]');
  const labelRight = await dateLabel.evaluate((element) => element.getBoundingClientRect().right);
  await page.mouse.move(bounds.x + 4, bounds.y + bounds.height * 0.9);
  await expect(rail).toHaveCSS('opacity', '1');
  expect((await rail.boundingBox())!.width).toBe(bounds.width);
  expect(
    Math.abs(
      (await dateLabel.evaluate((element) => element.getBoundingClientRect().right)) - labelRight,
    ),
  ).toBeLessThan(1);
  await page.mouse.click(bounds.x + 4, bounds.y + bounds.height * 0.9);
  await expect(page.locator('[data-photo-id="p0000054"]')).toBeInViewport();
  await expect(slider).toHaveAttribute('aria-valuetext', '2021年8月');
  holdPrevious = true;
  failPrevious = true;
  await page.mouse.move(600, 300);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const error = page.locator('[data-slot="previous-photos"]').getByRole('alert');
  await expect(error).toContainText('请求无效');
  expect(attempts).toBe(1);
  await expect(page.locator('[data-photo-id="p0000054"]')).toBeAttached();
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  expect(attempts).toBe(1);

  failPrevious = false;
  await error.getByRole('button', { name: '重试', exact: true }).click({ trial: true });
  const anchor = page.locator('[data-photo-id="p0000041"]');
  const before = (await anchor.boundingBox())!.y;
  await error.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.locator('[data-slot="previous-photos"]').getByRole('status')).toBeVisible();
  releasePrevious?.();
  await expect(page.locator('[data-photo-id="p0000031"]')).toBeAttached();
  await expect
    .poll(() =>
      page.evaluate(async (before) => {
        let largestShift = 0;
        for (let frame = 0; frame < 5; frame++) {
          await new Promise(requestAnimationFrame);
          const tile = document.querySelector('[data-photo-id="p0000041"]');
          largestShift = Math.max(
            largestShift,
            tile ? Math.abs(tile.getBoundingClientRect().top - before) : Infinity,
          );
        }
        return largestShift;
      }, before),
    )
    .toBeLessThan(2);
  await page.mouse.wheel(0, 3000);
  await expect(page.locator('[data-photo-id="p0000060"]')).toBeInViewport();
  await expect(slider).toHaveAttribute('aria-valuetext', '2021年8月');
  await expect(rail).toHaveCSS('opacity', '0');
  expect(
    Math.abs(
      (await dateLabel.evaluate((element) => element.getBoundingClientRect().right)) - labelRight,
    ),
  ).toBeLessThan(1);
});

test('pinned album shortcuts remain visible when individual album years collapse', async ({
  page,
}) => {
  await mockApi(page);
  const albums = ['Weekend', '旅行', 'Family'].map((title, index) => ({
    albumId: `album00${index + 1}`,
    ...albumDefaults,
    title,
    coverId: index === 0 ? photo(1).photoId : null,
    cover: index === 0 ? photo(1) : null,
    pinned: index < 2,
    createdAt: index === 2 ? '2025-05-01T00:00:00.000Z' : date,
    photosCount: index === 0 ? 12 : 0,
  }));
  await page.route('**/api/v1/albums?**', (route) =>
    route.fulfill({
      json: {
        total: 3,
        skip: 0,
        take: 10,
        groups: [
          { title: '2026', albums: albums.slice(0, 2) },
          { title: '2025', albums: albums.slice(2) },
        ],
      },
    }),
  );
  await page.goto('/albums');
  const pinned = page.getByRole('region', { name: '已置顶' });
  await expect(pinned.getByRole('heading')).toHaveCount(0);
  await expect(pinned.getByText('Weekend')).toBeVisible();
  await expect(pinned.getByText('12 张照片')).toBeVisible();
  await expect(pinned.getByText('旅行')).toBeVisible();
  await expect(pinned.getByText('0 张照片')).toBeVisible();
  const year = page.getByRole('button', { name: '2026 2 个相册' });
  const content = page.locator('[data-slot="collapsible-content"]').first();
  await expect(content).toHaveCSS('animation-name', 'none');
  const arrow = year.locator('svg');
  await expect(arrow).toBeVisible();
  await expect(arrow).toHaveCSS('rotate', '90deg');
  const heading = page.getByRole('heading', { name: '2026', exact: true });
  const width = (await heading.boundingBox())!.width;
  await heading.click({ position: { x: width - 8, y: 20 } });
  await expect(year).toHaveAttribute('aria-expanded', 'true');
  await year.click();
  await expect(year).toHaveAttribute('aria-expanded', 'false');
  await expect(content).toBeHidden();
  await expect(arrow).toHaveCSS('rotate', 'none');
  await page.reload();
  await expect(year).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('link', { name: /Weekend/ })).toHaveCount(1);
  await expect(pinned.getByText('Weekend')).toBeVisible();
  await expect(page.getByRole('link', { name: /Family/ })).toBeVisible();
  await year.press('Space');
  await expect(content).toHaveCSS('animation-duration', '0.2s');
  await page.reload();
  await expect(year).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: /Weekend/ })).toHaveCount(2);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(arrow).toHaveCSS('transition-property', 'none');
  await year.click();
  await expect(content).toBeHidden();
  await expect(content).toHaveCSS('animation-name', 'none');
  await pinned.getByRole('link').last().scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('album lead covers alternate across full years without shifting on collapse', async ({
  page,
}) => {
  await mockApi(page);
  const groups = [3, 1, 3, 3].map((count, index) => ({
    title: String(2026 - index),
    albums: Array.from({ length: count }, (_, item) => ({
      albumId: `album0${index}${item}`,
      ...albumDefaults,
      title: `Year ${2026 - index} album ${item}`,
      createdAt: `${2026 - index}-01-02T00:00:00.000Z`,
      photosCount: 0,
      pinned: false,
      coverId: null,
      cover: null,
    })),
  }));
  await page.route('**/api/v1/albums?**', (route) =>
    route.fulfill({
      json: { groups, total: 10, skip: 0, take: 10 },
    }),
  );
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/albums');
  const lead = (year: number) =>
    page.getByRole('region', { name: '相册大封面' }).filter({ hasText: `Year ${year} album 0` });
  const left = (await lead(2026).boundingBox())!;
  const right = (await lead(2024).boundingBox())!;
  expect(right.x + right.width).toBeCloseTo(375 - left.x, 0);
  expect(right.x).toBeGreaterThan(left.x);
  expect((await lead(2023).boundingBox())!.x).toBeCloseTo(left.x, 0);
  await page.getByRole('button', { name: /^2026 / }).click();
  await expect(lead(2026)).toBeHidden();
  expect((await lead(2024).boundingBox())!.x).toBeCloseTo(right.x, 0);
  await page.setViewportSize({ width: 1280, height: 800 });
  const lastSmall = page.getByRole('link', { name: /^Year 2024 album 2/ });
  await expect
    .poll(async () => {
      const small = (await lastSmall.boundingBox())!;
      return (await lead(2024).boundingBox())!.x - small.x - small.width;
    })
    .toBeCloseTo(12, 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect
    .poll(async () => (await lead(2024).boundingBox())!.width)
    .toBeCloseTo(320 - 2 * left.x, 0);
});

test('one manual showcase switches albums without moving any normal cards', async ({ page }) => {
  await mockApi(page);
  const albums = [0, 3, 2, 1, 4, 5].map((id, i) => ({
    albumId: `album00${id}`,
    title: `Travel ${i}`,
    coverId: null,
    cover: null,
    pinned: false,
    featured: i >= 1 && i <= 3,
    createdAt: date,
    photosCount: 0,
    startDate: '2020-02-01',
    endDate: '2020-02-09',
  }));
  await page.route('**/api/v1/albums?**', (route) =>
    route.fulfill({
      json: {
        total: 6,
        skip: 0,
        take: 10,
        groups: [{ title: '2020', albums }],
      },
    }),
  );
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/albums');
  const link = (i: number) => page.getByRole('link', { name: new RegExp(`^Travel ${i} `) });
  await expect(page.getByRole('link', { name: /精选相册/ })).toHaveCount(3);
  const showcase = page.getByRole('region', { name: '相册大封面' });
  const current = showcase.getByRole('link');
  await expect(current).toHaveAttribute('href', '/albums/album003');
  await expect(page.getByRole('link', { name: /^Travel / })).toHaveCount(6);
  const initial = await link(1).boundingBox();
  const next = showcase.getByRole('button', { name: '下一个相册' });
  await expect(next).toHaveCSS('opacity', '0');
  await showcase.hover();
  await expect(next).toHaveCSS('opacity', '1');
  const motion = await next.evaluate(async (button) => {
    const frame = button.closest('[data-slot="album-showcase"]')!;
    const bounds = frame.getBoundingClientRect();
    const offsets: number[] = [];
    for (let turn = 0; turn < 3; turn++) {
      (button as HTMLButtonElement).click();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const active = frame.querySelector('[data-slot="album-slide"]:not([inert])')!;
      offsets.push((active.getBoundingClientRect().left - bounds.left) / bounds.width);
    }
    return offsets;
  });
  expect(motion.every((offset) => offset > 0)).toBe(true);
  await expect(showcase.locator('[data-slot="album-slide"]')).toHaveCount(1);
  await expect(current).toHaveAttribute('href', '/albums/album003');
  await next.click();
  await expect(current).toHaveAttribute('href', '/albums/album002');
  await current.press('ArrowLeft');
  await expect(current).toHaveAttribute('href', '/albums/album003');
  await showcase.getByRole('button', { name: '展示「Travel 3」' }).click();
  await expect(current).toHaveAttribute('href', '/albums/album001');
  expect(await link(1).boundingBox()).toEqual(initial);
  await current.press('ArrowRight');
  await expect(current).toHaveAttribute('href', '/albums/album003');
  await current.press('ArrowLeft');
  await expect(current).toHaveAttribute('href', '/albums/album001');
  await current.click();
  await expect(page).toHaveURL(/\/albums\/album001$/);
  await page.goBack();
  await expect(current).toHaveAttribute('href', '/albums/album001');
});

touchTest(
  'ungrouped showcase swipes through featured albums beyond the loaded page',
  async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 375, height: 620 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() =>
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { albumGroupBy: 'none' }, version: 0 }),
      ),
    );
    const albums = Array.from({ length: 16 }, (_, index) => ({
      ...albumDefaults,
      albumId: `album${String(index).padStart(3, '0')}`,
      title: `Test ${index}`,
      featured: index >= 10,
      coverId: null,
      cover: null,
      pinned: false,
      createdAt: date,
      photosCount: 0,
    }));
    await page.route('**/api/v1/albums?**', (route) => {
      const params = new URL(route.request().url()).searchParams;
      const items =
        params.get('scope') === 'featured' ? albums.filter((item) => item.featured) : albums;
      const skip = Number(params.get('skip'));
      const take = Number(params.get('take'));
      return route.fulfill({
        json: {
          skip,
          take,
          total: items.length,
          groups: [{ title: '', albums: items.slice(skip, skip + take) }],
        },
      });
    });
    await page.goto('/albums');
    const showcase = page.getByRole('region', { name: '相册大封面' });
    await expect(showcase.getByText('1 / 6', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Test / })).toHaveCount(10);
    const current = showcase.getByRole('link');
    await expect(current).toHaveAttribute('href', '/albums/album010');
    await current.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 165,
      clientY: 100,
    });
    await current.dispatchEvent('pointerup', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 40,
      clientY: 104,
    });
    await current.dispatchEvent('click', { detail: 1, cancelable: true });
    await expect(current).toHaveAttribute('href', '/albums/album011');
    await expect(showcase.getByText('2 / 6', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/albums$/);
  },
);

test('album editor preserves duplicate drafts, validates ranges and fills capture dates on request', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto('/albums');
  await page.getByRole('button', { name: '新建相册' }).click();
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: '保存', exact: true });
  const start = dialog.getByLabel('开始日期', { exact: true });
  const end = dialog.getByLabel('结束日期', { exact: true });
  const dates = dialog.getByRole('button', { name: /^相册日期/ });
  const checkDates = async () => {
    await expect(dialog).toHaveAccessibleDescription('请输入 1–64 个字符的相册名称。');
    await dates.click();
    await expect(start).toBeVisible();
    await expect(dialog.locator('[data-slot="collapsible-content"]')).toHaveCSS(
      'animation-duration',
      '0.2s',
    );
    await expect
      .poll(() =>
        dates.evaluate((trigger) => {
          const content = document.getElementById(trigger.getAttribute('aria-controls')!)!;
          const header = trigger.getBoundingClientRect();
          const title = trigger.querySelector('span')!.getBoundingClientRect();
          const hint = content.querySelector('p')!.getBoundingClientRect();
          return (
            Math.abs(hint.left - title.left) < 1 &&
            Math.abs(hint.top - header.bottom - 12) < 1 &&
            Array.from(content.querySelectorAll('p, input, button, fieldset')).every((item) => {
              const bounds = item.getBoundingClientRect();
              return bounds.left >= title.left - 1 && bounds.right <= header.right - 11;
            })
          );
        }),
      )
      .toBe(true);
  };
  await expect(dates).toHaveAttribute('aria-expanded', 'false');
  await expect(start).toBeHidden();
  await expect(end).toBeHidden();
  await dialog.getByLabel('相册名称').fill(' Weekend ');
  await checkDates();
  await start.fill('2020-05-04');
  await end.fill('2020-05-01');
  await expect(save).toBeDisabled();
  await dates.click();
  await expect(dialog.getByRole('alert')).toContainText('结束日期不能早于开始日期');
  await dates.press('Enter');
  await end.fill('2020-05-06');
  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('已存在');
  await expect(start).toHaveValue('2020-05-04');
  await dialog.getByRole('button', { name: '取消' }).click();
  const more = page.getByRole('button', { name: '更多操作' });
  await more.click();
  await page.getByRole('menuitem', { name: '设为精选' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Weekend.*精选相册/ })).toBeVisible();
  await more.click();
  await page.getByRole('menuitem', { name: '编辑相册' }).click();
  const fill = dialog.getByRole('button', { name: '按照片拍摄日期填写' });
  await expect(fill).toBeHidden();
  await checkDates();
  await expect(fill).toHaveAttribute('data-variant', 'ghost');
  await fill.click();
  await expect(start).toHaveValue('2018-12-30');
  await expect(end).toHaveValue('2019-01-01');
  await dates.click();
  await expect(dates).toContainText(/2018.*2019/);
  await expect(start).toBeHidden();
  const update = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/albums/album001'),
  );
  await save.click();
  expect((await update).postDataJSON()).toEqual({
    title: 'Weekend',
    startDate: '2018-12-30',
    endDate: '2019-01-01',
  });
  await expect(dialog).toHaveCount(0);
  await page.getByRole('link', { name: /Weekend/ }).click();
  await expect(page.locator('h1 + p')).toContainText('2018');
  await expect(page.locator('h1 + p')).toContainText('2019');
  await more.click();
  await page.getByRole('menuitem', { name: '编辑相册' }).click();
  await expect(dates).toHaveAttribute('aria-expanded', 'false');
  await expect(dates).toContainText(/2018.*2019/);
  await dates.click();
  await expect(start).toHaveValue('2018-12-30');
  await expect(end).toHaveValue('2019-01-01');
});

test('remembers album grouping across reloads in both directions', async ({ page }) => {
  await mockApi(page);
  await page.goto('/albums');
  const grouping = page.getByRole('combobox', { name: '相册分组' });
  const year = page.getByRole('heading', { name: '2026', exact: true });
  await expect(year).toBeVisible();
  await grouping.click();
  await page.getByRole('option', { name: '不分组' }).click();
  await expect(year).toHaveCount(0);
  await page.reload();
  await expect(grouping).toHaveText('不分组');
  await expect(page.getByRole('link', { name: /Weekend/ })).toBeVisible();
  await expect(year).toHaveCount(0);
  await grouping.click();
  await page.getByRole('option', { name: '年', exact: true }).click();
  await expect(year).toBeVisible();
  await page.reload();
  await expect(year).toBeVisible();
});

test('paginates albums using the response total and merges boundary groups', async ({ page }) => {
  await mockApi(page);
  const createAlbums = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      albumId: `a${String(index + 1).padStart(7, '0')}`,
      ...albumDefaults,
      title: `Album ${String(index + 1).padStart(3, '0')}`,
      coverId: null,
      pinned: false,
      createdAt: date,
      photosCount: 0,
      cover: null,
    }));
  let albums = createAlbums(0);
  await page.route('**/api/v1/albums?**', (route) => {
    const url = new URL(route.request().url());
    const skip = Number(url.searchParams.get('skip'));
    const take = Number(url.searchParams.get('take'));
    if (url.searchParams.get('scope') === 'featured')
      return route.fulfill({ json: { total: 0, skip, take, groups: [] } });
    if (!albums.length) albums = createAlbums(take + 1);
    return route.fulfill({
      json: {
        total: albums.length,
        skip,
        take,
        groups: [{ title: '2026', albums: albums.slice(skip, skip + take) }],
      },
    });
  });
  await page.goto('/albums');
  const links = page.getByRole('link', { name: /^Album \d{3} 0 张照片$/ });
  await expect(links.first()).toBeVisible();
  await expect(page.getByRole('combobox', { name: '相册分组' })).toBeEnabled();
  for (const [width, columns] of [
    [320, 2],
    [375, 3],
    [1280, 7],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    const cards = await links.evaluateAll((items) =>
      items.map((item) => {
        const { top, bottom, left, right, width, height } = item.getBoundingClientRect();
        const cover = item.firstElementChild!.getBoundingClientRect();
        return {
          top,
          bottom,
          left,
          right,
          width,
          height,
          coverWidth: cover.width,
          coverHeight: cover.height,
        };
      }),
    );
    const lead = await page.locator('[data-slot="album-showcase"]').evaluate((element) => {
      const { top, bottom, right, width, height } = element.getBoundingClientRect();
      return { top, bottom, right, width, height };
    });
    const [small] = cards;
    expect(cards.filter((card) => card.top === lead.top)).toHaveLength(columns - 2);
    expect(lead.width).toBeCloseTo(2 * small.width + 12, 0);
    expect(small.coverHeight).toBeCloseTo(small.coverWidth, 0);
    if (columns === 2) {
      expect(small.top - lead.bottom).toBeCloseTo(12, 0);
      expect(lead.height).toBeLessThan(lead.width);
    } else {
      expect(small.left - lead.right).toBeCloseTo(12, 0);
      expect(lead.height).toBeCloseTo(2 * small.height + 12, 0);
      expect(cards[columns - 2].bottom).toBeCloseTo(lead.bottom, 0);
      expect(cards[columns - 2].top - small.bottom).toBeCloseTo(12, 0);
    }
  }
  await links.last().scrollIntoViewIfNeeded();
  await expect(links).toHaveCount(albums.length);
  await expect(page.getByRole('heading', { name: '2026', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: `2026 ${albums.length} 个相册` })).toBeVisible();
  await expect(page.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);

  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  const choices = picker.getByRole('button', { name: /^Album \d{3}/ });
  await expect(choices.first()).toBeVisible();
  const create = picker.getByRole('button', { name: '新建相册', exact: true });
  for (const [width, height, columns] of [
    [1280, 800, 3],
    [375, 720, 3],
    [320, 400, 2],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(picker).toHaveCSS('width', `${Math.min(width - 24, 480)}px`);
    await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
    await expect
      .poll(() =>
        choices.evaluateAll(
          (items) =>
            items.filter(
              (item) => item.getBoundingClientRect().top === items[0].getBoundingClientRect().top,
            ).length,
        ),
      )
      .toBe(columns);
    await expect(create).toBeInViewport();
    await expect(choices.first()).toBeInViewport();
    const first = (await choices.first().boundingBox())!;
    const second = (await choices.nth(1).boundingBox())!;
    expect(second.x - first.x - first.width).toBeCloseTo(12, 0);
  }
  const createTop = (await create.boundingBox())!.y;
  await choices.last().scrollIntoViewIfNeeded();
  await expect(choices).toHaveCount(albums.length);
  await expect(picker.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  await expect(create).toBeInViewport();
  expect((await create.boundingBox())!.y).toBeCloseTo(createTop, 0);
});

test('paginates without duplicating timeline groups and changes grouping', async ({ page }) => {
  const pagination = await mockApi(page, (take) => take + 1);
  let releaseNextPage: (() => void) | undefined;
  const nextPage = new Promise<void>((resolve) => {
    releaseNextPage = resolve;
  });
  let requests = 0;
  await page.route('**/api/v1/photos?**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (Number(params.get('skip')) > 0 && params.get('timeline') === 'month') {
      requests += 1;
      await nextPage;
    }
    await route.fallback();
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '月', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(pagination.pageSize);
  try {
    await page
      .getByRole('button', { name: `照片 ${photo(pagination.pageSize).photoId}`, exact: true })
      .scrollIntoViewIfNeeded();
    const loading = page.locator('[data-slot="infinite-scroll"]').getByRole('status');
    await expect(loading).toContainText('加载中');
    await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeEnabled();
    await page.mouse.wheel(0, 200);
    await expect(loading).toBeVisible();
    expect(requests).toBe(1);
  } finally {
    releaseNextPage?.();
  }
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(pagination.pageSize + 1);
  await expect(page.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '2026年1月', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: '日', exact: true }).click();
  await expect(page.getByRole('heading', { name: '2026年1月2日', exact: true })).toBeVisible();
});

test('automatically fills a tall viewport until all photo pages are loaded', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 6000 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { arrangement: 'grid', photoSize: 100 },
        version: 0,
      }),
    );
  });
  const pagination = await mockApi(page, (take) => take * 2 + 1);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(
    pagination.pageSize * 2 + 1,
  );
  await expect(page.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('keeps loaded photos after a next-page error and waits for an explicit retry', async ({
  page,
}) => {
  const fixture = await mockApi(page, (take) => take + 1);
  let attempts = 0;
  await page.route('**/api/v1/photos?**', async (route) => {
    if (Number(new URL(route.request().url()).searchParams.get('skip')) > 0) {
      attempts += 1;
      if (attempts === 1) {
        return route.fulfill({
          status: 400,
          json: { error: { code: 'UNAVAILABLE', message: 'Next page unavailable' } },
        });
      }
    }
    return route.fallback();
  });
  await page.goto('/photos');
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos.first()).toBeVisible();
  await expect(photos).toHaveCount(fixture.pageSize);
  await photos.last().scrollIntoViewIfNeeded();
  const pagination = page.locator('[data-slot="infinite-scroll"]');
  await expect(pagination.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(photos).toHaveCount(fixture.pageSize);
  await photos.first().scrollIntoViewIfNeeded();
  await photos.last().scrollIntoViewIfNeeded();
  await expect(pagination.getByRole('alert')).toBeVisible();
  expect(attempts).toBe(1);
  await pagination.getByRole('button', { name: '重试', exact: true }).click();
  await expect(photos).toHaveCount(fixture.pageSize + 1);
  await expect(pagination).toHaveCount(0);
  expect(attempts).toBe(2);
});

test('clears photo selection when leaving the gallery and navigating back', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await expect(page.getByText('已选择：1', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '相册', exact: true }).click();
  await expect(page.getByRole('heading', { name: '相册', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
  await expect(page.getByText(/^已选择/)).toHaveCount(0);
});

test('keeps loaded-photo selection in the toolbar and adapts upload to viewport width', async ({
  page,
}) => {
  const pagination = await mockApi(page, (take) => take);
  await page.goto('/photos');
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const uploadLabel = toolbar
    .getByRole('button', { name: '上传照片', exact: true })
    .locator('span');
  await expect(uploadLabel).toBeVisible();
  await expect(uploadLabel).toHaveText('上传');
  await expect(toolbar.getByRole('button', { name: '上传照片', exact: true })).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  await toolbar.getByRole('button', { name: '上传照片', exact: true }).hover();
  await expect(page.getByRole('tooltip', { name: '上传照片', exact: true })).toBeVisible();
  await expect(toolbar.getByRole('button')).toHaveCount(4);
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(pagination.pageSize);
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: /^筛选照片/, includeHidden: true })).toHaveCount(
    0,
  );
  await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: '筛选照片', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(uploadLabel).toBeHidden();
  await expect(toolbar.getByRole('button', { name: '上传照片', exact: true })).toBeVisible();
  const tile = page.locator('[data-photo-id="p0000001"]');
  const selectPhoto = tile.getByRole('button', { name: '选择 p0000001', exact: true });
  await expect(selectPhoto).toBeVisible();
  const tileBounds = (await tile.boundingBox())!;
  const buttonBounds = (await selectPhoto.boundingBox())!;
  expect(buttonBounds.x - tileBounds.x).toBeCloseTo(8, 0);
  expect(buttonBounds.y - tileBounds.y).toBeCloseTo(8, 0);
  await selectPhoto.click();
  await expect(toolbar.getByText('已选择：1', { exact: true })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: /^筛选照片/, includeHidden: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: '设为封面', exact: true })).toHaveCount(0);
  await toolbar.getByRole('button', { name: '选择已加载照片', exact: true }).click();
  await expect(toolbar.getByText(`已选择：${pagination.pageSize}`, { exact: true })).toBeVisible();
  await expect(toolbar.locator('hr')).toBeVisible();
  expect(
    await page.getByText(`已选择：${pagination.pageSize}`, { exact: true }).evaluate((element) => {
      const toolbar = element.closest('[data-slot="action-toolbar"]')!;
      return getComputedStyle(element).color !== getComputedStyle(toolbar).color;
    }),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
  await expect(toolbar.getByText(/^已选择/)).toHaveCount(0);
});

for (const material of ['glass', 'solid']) {
  test(`keeps the ${material} toolbar surface attached when timeline loading collapses a scrolled page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((material) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { material },
          version: 0,
        }),
      );
    }, material);
    await mockApi(page, 60);
    let pending: { timeline: string; response: Promise<void> } | undefined;
    await page.route('**/api/v1/photos?**', async (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get('timeline') === pending?.timeline && Number(params.get('skip')) === 0) {
        await pending?.response;
      }
      await route.fallback();
    });
    await page.goto('/photos');
    const photos = page.getByRole('button', { name: /^照片 p/ });
    const surface = page.locator('[data-slot="toolbar-surface"]');
    for (const [timeline, label] of [
      ['day', '日'],
      ['month', '月'],
      ['year', '年'],
      ['none', '全部'],
    ]) {
      await expect(photos.first()).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight))
        .toBeGreaterThan(250);
      await page.evaluate(() => window.scrollTo(0, 200));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(200);
      await expect(surface).toHaveCSS('transform', 'none');
      let release = () => {};
      if (timeline !== 'none') {
        pending = {
          timeline,
          response: new Promise<void>((resolve) => {
            release = resolve;
          }),
        };
      }
      const samples = page.evaluate(async () => {
        const frames: { x: number; y: number; width: number; height: number }[] = [];
        const start = performance.now();
        while (performance.now() - start < 800) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const toolbar = document
            .querySelector('[data-slot="action-toolbar"]')!
            .getBoundingClientRect();
          const surface = document
            .querySelector('[data-slot="toolbar-surface"]')!
            .getBoundingClientRect();
          frames.push({
            x: surface.x - toolbar.x,
            y: surface.y - toolbar.y,
            width: surface.width - toolbar.width,
            height: surface.height - toolbar.height,
          });
        }
        return frames;
      });
      try {
        await page.getByRole('button', { name: label, exact: true }).click();
        if (timeline !== 'none') {
          await expect(photos).toHaveCount(0);
          const placeholders = page.locator(
            '[data-slot="photo-gallery"] [data-slot="loading-skeleton"]',
          );
          await expect(placeholders).toBeVisible();
          const toolbar = page.locator('[data-slot="action-toolbar"]');
          await expect(toolbar.getByRole('button', { name: '上传照片' })).toBeDisabled();
          await expect(toolbar.getByRole('button', { name: '筛选照片' })).toBeDisabled();
          await expect(placeholders).toHaveCSS('animation-iteration-count', 'infinite');
          expect(
            await placeholders.evaluate(
              (element) => element.getAnimations({ subtree: true }).length,
            ),
          ).toBe(1);
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
        }
      } finally {
        release();
        pending = undefined;
      }
      const frames = await samples;
      await expect(page.getByRole('button', { name: '上传照片', exact: true })).toBeEnabled();
      expect(frames.length).toBeGreaterThan(5);
      expect(
        frames.filter(
          (frame) =>
            Math.abs(frame.x - 1) > 1 ||
            Math.abs(frame.y - 1) > 1 ||
            Math.abs(frame.width + 2) > 1 ||
            Math.abs(frame.height + 2) > 1,
        ),
      ).toEqual([]);
    }
  });
}

test('keeps photo layout dialog content still when switching layouts clamps page scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 450 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { arrangement: 'rows', photoSize: 250 },
        version: 0,
      }),
    );
  });
  await mockApi(page, 10);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id]')).toHaveCount(10);
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '照片布局' });
  const panel = dialog.locator('[data-toolbar-panel]');
  const body = dialog.locator('[data-slot="toolbar-panel-body"]');
  await expect(panel).toHaveCSS('transform', 'none');
  await expect(body).toHaveCSS('opacity', '1');
  await expect(body).toHaveCSS('transform', 'none');

  const columns = dialog.getByRole('button', { name: '分栏', exact: true });
  const { scrollDelta, maxShift } = await columns.evaluate(async (button) => {
    const body = button.closest('[data-slot="toolbar-panel-body"]')!;
    const top = body.getBoundingClientRect().top;
    const scrollY = window.scrollY;
    let maxShift = 0;
    (button as HTMLButtonElement).click();
    for (let frame = 0; frame < 12; frame += 1) {
      await new Promise(requestAnimationFrame);
      maxShift = Math.max(maxShift, Math.abs(body.getBoundingClientRect().top - top));
    }
    return { scrollDelta: scrollY - window.scrollY, maxShift };
  });
  await expect(columns).toHaveAttribute('aria-pressed', 'true');
  expect(scrollDelta).toBeGreaterThan(100);
  expect(maxShift).toBeLessThanOrEqual(1);
});

test('keeps album selection actions in the toolbar without shifting its background when scrolled', async ({
  page,
}) => {
  await mockApi(page, 60);
  await page.goto('/albums/album001');
  await loadAllPhotoPages(page, 60);
  await page.evaluate(() => window.scrollTo(0, 600));
  const visibleIds = await page.locator('[data-photo-id]').evaluateAll((tiles) =>
    tiles
      .filter((tile) => {
        const box = tile.getBoundingClientRect();
        return box.top > 80 && box.bottom < window.innerHeight;
      })
      .map((tile) => tile.getAttribute('data-photo-id')!),
  );
  expect(visibleIds.length).toBeGreaterThanOrEqual(2);
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const cover = toolbar.getByRole('button', { name: '设为封面', exact: true });
  const initialScroll = await page.evaluate(() => window.scrollY);
  for (const selecting of [true, false]) {
    const samples = page.evaluate(async () => {
      const frames: { offsetY: number; scrollY: number }[] = [];
      const start = performance.now();
      while (performance.now() - start < 800) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const toolbar = document.querySelector('[data-slot="action-toolbar"]')!;
        const surface = toolbar.querySelector('[data-slot="toolbar-surface"]')!;
        frames.push({
          offsetY: surface.getBoundingClientRect().y - toolbar.getBoundingClientRect().y,
          scrollY: window.scrollY,
        });
      }
      return frames;
    });
    if (selecting) {
      await page.getByRole('button', { name: `选择 ${visibleIds[0]}`, exact: true }).click();
    } else {
      await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
    }
    const frames = await samples;
    expect(frames.length).toBeGreaterThan(5);
    expect(frames.filter((frame) => Math.abs(frame.offsetY - 1) > 1)).toEqual([]);
    expect(frames.filter((frame) => Math.abs(frame.scrollY - initialScroll) > 1)).toEqual([]);
    if (selecting) {
      await expect(cover).toBeVisible();
      await expect(page.getByRole('button', { name: '设为封面', exact: true })).toHaveCount(1);
      await cover.hover();
      await expect(page.getByRole('tooltip', { name: '设为封面', exact: true })).toBeVisible();
      await page.getByRole('button', { name: `选择 ${visibleIds[1]}`, exact: true }).click();
      await expect(cover).toHaveCount(0);
      await page.getByRole('button', { name: `选择 ${visibleIds[1]}`, exact: true }).click();
      await expect(cover).toBeVisible();
    }
  }
});

test('keeps album selection actions reachable at 320px and disables cover while saving', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockApi(page);
  let releaseCover: (() => void) | undefined;
  const coverResponse = new Promise<void>((resolve) => {
    releaseCover = resolve;
  });
  await page.route('**/albums/album001/cover', async (route) => {
    await coverResponse;
    await route.fallback();
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const more = toolbar.getByRole('button', { name: '更多操作', exact: true });
  const bounds = (await toolbar.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(
    (await page.getByRole('link', { name: '返回', exact: true }).boundingBox())!.x,
  ).toBeGreaterThanOrEqual(0);
  for (const label of ['移出相册', '删除']) {
    await more.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: label, exact: true });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(more).toBeFocused();
  }
  await more.click();
  await page.getByRole('menuitem', { name: '选择已加载照片', exact: true }).click();
  await expect(toolbar.getByText('已选择：2', { exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCount(0);
  await more.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: '设为封面', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  try {
    await more.click();
    const saving = page.waitForRequest(
      (request) => request.method() === 'PUT' && request.url().endsWith('/albums/album001/cover'),
    );
    await page.getByRole('menuitem', { name: '设为封面', exact: true }).click();
    expect((await saving).postDataJSON()).toEqual({ photoId: 'p0000001' });
    await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCount(0);
    await more.click();
    await expect(page.getByRole('menuitem', { name: '设为封面', exact: true })).toBeDisabled();
  } finally {
    releaseCover?.();
  }
  await expect(toolbar.getByText(/^已选择/)).toHaveCount(0);
  await expect(toolbar.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await more.click();
  await page.getByRole('menuitem', { name: '移出相册', exact: true }).click();
  const removed = page.waitForRequest(
    (request) => request.method() === 'DELETE' && request.url().endsWith('/albums/album001/photos'),
  );
  const confirmation = page.getByRole('dialog', { name: '移出相册', exact: true });
  await confirmation.getByRole('button', { name: '移出相册', exact: true }).click();
  expect((await removed).postDataJSON()).toEqual({ photoIds: ['p0000001'] });
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await expect(toolbar.getByText(/^已选择/)).toHaveCount(0);
});

test.describe('localized timeline calendar dates', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('preserves group dates and precision when switching languages', async ({ page }) => {
    await mockApi(page);
    await page.goto('/photos');
    for (const [label, title] of [
      ['年', '2026年'],
      ['月', '2026年1月'],
      ['日', '2026年1月2日'],
    ]) {
      await page.getByRole('button', { name: label, exact: true }).click();
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    }
    await page.getByRole('link', { name: '设置', exact: true }).click();
    await page.getByRole('combobox', { name: '语言', exact: true }).click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
    await page.getByRole('link', { name: 'Photos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Jan 2, 2026', exact: true })).toBeVisible();
  });
});

test('opens a linkable viewer, navigates with arrows and closes with Escape', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page).toHaveURL(/photo=p0000001/);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCSS('width', `${page.viewportSize()?.width}px`);
  await dialog.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect(dialog.getByText('Test Camera', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000002/);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await dialog.getByRole('button', { name: '加入相册', exact: true }).click();
  const albumPicker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(albumPicker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000001/);
  await page.keyboard.press('Escape');
  await expect(albumPicker).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '加入相册', exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: '照片信息', exact: true }).focus();
  await expect(page.getByRole('tooltip', { name: '照片信息', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

for (const [theme, material] of [
  ['light', 'glass'],
  ['dark', 'solid'],
] as const) {
  test(`viewer controls reveal at edges and idle after three seconds (${theme}, ${material})`, async ({
    page,
  }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(
      ({ theme, material }) => {
        localStorage.setItem('theme', theme);
        localStorage.setItem(
          'day-r-preferences',
          JSON.stringify({ state: { material }, version: 0 }),
        );
      },
      { theme, material },
    );
    await mockApi(page, 3);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    const header = page.locator('[data-slot="viewer-header"]');
    const counter = viewer.locator('[data-slot="viewer-counter"]');
    await expect(counter).toHaveText('1 / 3');
    const counterBounds = await counter.boundingBox();
    expect(counterBounds!.x + counterBounds!.width / 2).toBeCloseTo(640, 0);
    expect(counterBounds!.y).toBeGreaterThan(730);
    await expect(header.getByText('1 / 3', { exact: true })).toHaveCount(0);
    const previous = viewer.getByRole('button', { name: '上一张', exact: true });
    const next = viewer.getByRole('button', { name: '下一张', exact: true });
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.mouse.move(640, 400);
    await expect(previous).toHaveCount(0);
    await expect(next).toHaveCSS('opacity', '0');
    await page.mouse.move(1151, 400);
    await expect(next).toHaveCSS('opacity', '0');
    await page.mouse.move(1153, 400);
    await expect(next).toHaveCSS('opacity', '1');
    await next.click();
    await expect(page).toHaveURL(/photo=p0000002/);
    await page.mouse.move(640, 400);
    await expect(next).toHaveCSS('opacity', '0');
    await expect(previous).toHaveCSS('opacity', '0');
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(/photo=p0000001/);
    await expect(next).toHaveCSS('opacity', '0');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000002/);
    await expect(next).toHaveCSS('opacity', '0');
    await expect(previous).toHaveCSS('opacity', '0');
    await page.mouse.move(127, 400);
    await expect(previous).toHaveCSS('opacity', '1');
    await expect(next).toHaveCSS('opacity', '0');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000003/);
    await expect(next).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000003/);
    await expect(viewer.locator('[data-viewer-image="p0000003"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await expect(viewer.locator('[data-viewer-image]')).toHaveCount(1);

    await viewer.focus();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.mouse.move(640, 400);
    await page.clock.runFor(1500);
    await page.keyboard.press('a');
    await page.clock.runFor(1499);
    await expect(header).toHaveAttribute('data-idle', 'false');
    await page.clock.runFor(1);
    await expect(header).toHaveAttribute('data-idle', 'true');
    await expect(header).toHaveCSS('transition-duration', '0.35s');
    await expect(header).toHaveCSS('opacity', '0');
    await expect(counter).toHaveText('3 / 3');
    await expect(counter).toHaveCSS('opacity', '0');
    await expect(header).toHaveCSS('pointer-events', 'none');
    for (const [key, photoId] of [
      ['ArrowLeft', 'p0000002'],
      ['a', 'p0000002'],
      ['ArrowRight', 'p0000003'],
    ]) {
      await page.keyboard.press(key);
      await expect(page).toHaveURL(new RegExp(`photo=${photoId}`));
      await expect(header).toHaveAttribute('data-idle', 'true');
      await expect(header).toHaveCSS('opacity', '0');
    }
    await page.mouse.move(641, 400);
    await expect(header).toHaveCSS('transition-duration', '0.12s');
    await expect(header).toHaveCSS('opacity', '1');
    await expect(counter).toHaveCSS('opacity', '1');
    await page.mouse.move(640, 30);
    await page.clock.runFor(3000);
    await expect(header).toHaveCSS('opacity', '1');
    await expect(counter).toHaveCSS('opacity', '1');
    await page.mouse.move(640, 400);
    await page.clock.runFor(3000);
    await expect(header).toHaveCSS('opacity', '0');
    await previous.focus();
    await expect(header).toHaveCSS('opacity', '0');
    const info = viewer.getByRole('button', { name: '照片信息', exact: true });
    await expect
      .poll(async () => {
        await page.clock.runFor(16);
        return info.isEnabled();
      })
      .toBe(true);
    await info.focus();
    await page.keyboard.press('Tab');
    await expect(viewer.getByRole('button', { name: '返回', exact: true })).toBeFocused();
    await page.clock.runFor(3000);
    await expect(header).toHaveCSS('opacity', '1');
    await previous.focus();
    await page.clock.runFor(3000);
    await expect(previous).toHaveCSS('opacity', '0');
    await page.mouse.move(127, 400);
    await expect(previous).toHaveCSS('opacity', '1');
    await page.mouse.move(640, 400);
    await expect(previous).toHaveCSS('opacity', '0');
  });
}

test('viewer backdrop covers every frame during rapid viewport resizing', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-viewer-backdrop]')).toHaveCSS('opacity', '1');
  const samples = viewer.locator('[data-viewer-backdrop]').evaluate(async (backdrop) => {
    const frames: { width: number; gap: number; opacity: string }[] = [];
    const start = performance.now();
    while (performance.now() - start < 1200) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const rect = backdrop.getBoundingClientRect();
      frames.push({
        width: window.innerWidth,
        gap: Math.max(
          rect.left,
          rect.top,
          window.innerWidth - rect.right,
          window.innerHeight - rect.bottom,
        ),
        opacity: getComputedStyle(backdrop).opacity,
      });
    }
    return frames;
  });
  for (const [width, height] of [
    [1280, 800],
    [900, 620],
    [1440, 920],
    [720, 520],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
  }
  const frames = await samples;
  expect(new Set(frames.map((frame) => frame.width)).size).toBeGreaterThan(2);
  expect(frames.filter((frame) => frame.gap > 0.5 || frame.opacity !== '1')).toEqual([]);
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeFocused();
});

test('viewer ratings support all five keys, toggling off and details synchronization', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  await viewer.focus();
  await page.keyboard.press('i');
  const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  const feedback = viewer.locator('[data-slot="viewer-rating"]');
  await expect(details).toBeVisible();
  await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS('width', '960px');
  await viewer.focus();
  for (const value of [1, 2, 3, 4, 5]) {
    await page.keyboard.press(String(value));
    await expect(feedback).toHaveAttribute('data-rating', String(value));
    await expect(feedback).toHaveAttribute('aria-busy', 'false');
    await expect(feedback.locator('svg')).toHaveCount(5);
    const feedbackBounds = await feedback.boundingBox();
    expect(feedbackBounds!.x + feedbackBounds!.width / 2).toBeCloseTo(480, 0);
    await expect(details.getByRole('radio', { name: `${value} 星`, exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.keyboard.press(String(value));
    await expect(feedback).toHaveAttribute('data-rating', '0');
    await expect(feedback).toHaveAttribute('aria-busy', 'false');
    await expect(feedback).toContainText('未评分');
    await expect(details.locator('[aria-checked="true"]')).toHaveCount(0);
  }
  await expect(feedback).toHaveCount(0);
  await details.getByRole('radio', { name: '3 星', exact: true }).click();
  await expect(details.getByRole('radio', { name: '3 星', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(feedback).toHaveCount(0);
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  await details.getByPlaceholder('搜索标签').pressSequentially('12345');
  await expect(feedback).toHaveCount(0);
  await expect(details.getByPlaceholder('搜索标签')).toHaveValue('12345');
  await details.getByPlaceholder('搜索标签').press('Escape');
  await expect(details.getByRole('radio', { name: '3 星', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('viewer ratings expire after 1.5 seconds without motion or waking the header', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = viewer.locator('header');
  const counter = viewer.locator('[data-slot="viewer-counter"]');
  const feedback = viewer.locator('[data-slot="viewer-rating"]');
  const settleRating = async () => {
    let elapsed = 0;
    await expect
      .poll(async () => {
        await page.clock.runFor(1);
        elapsed++;
        return feedback.getAttribute('aria-busy');
      })
      .toBe('false');
    return elapsed;
  };
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  await viewer.focus();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.mouse.move(600, 400);
  await page.clock.runFor(3000);
  await expect(header).toHaveCSS('opacity', '0');
  await expect(counter).toHaveCSS('opacity', '0');
  for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'isComposing', 'repeat']) {
    await viewer.dispatchEvent('keydown', { key: '3', [modifier]: true });
    await expect(feedback).toHaveCount(0);
  }
  await page.keyboard.press('3');
  await expect(feedback).toHaveAttribute('data-rating', '3');
  const firstElapsed = await settleRating();
  await expect(header).toHaveAttribute('data-idle', 'true');
  await expect(header).toHaveCSS('opacity', '0');
  await expect(counter).toHaveCount(0);
  await page.clock.runFor(1000 - firstElapsed);
  await page.mouse.move(601, 400);
  await expect(header).toHaveCSS('opacity', '1');
  await expect(counter).toHaveCount(0);
  await page.clock.runFor(499);
  await expect(feedback).toHaveCount(1);
  await page.clock.runFor(1);
  await expect(feedback).toHaveCount(0);
  await expect(counter).toHaveCSS('opacity', '1');
  await page.clock.runFor(3000);
  await expect(counter).toHaveCSS('opacity', '0');
  await page.keyboard.press('5');
  const secondElapsed = await settleRating();
  await page.clock.runFor(1000 - secondElapsed);
  await page.keyboard.press('4');
  await expect(feedback).toHaveAttribute('data-rating', '4');
  const thirdElapsed = await settleRating();
  await page.clock.runFor(1499 - thirdElapsed);
  await expect(feedback).toHaveCount(1);
  await page.clock.runFor(1);
  await expect(feedback).toHaveCount(0);
  await expect(counter).toHaveCSS('opacity', '0');
  await page.keyboard.press('2');
  await expect(feedback).toHaveAttribute('data-rating', '2');
  await page.keyboard.press('ArrowRight');
  await expect(feedback).toHaveCount(0);
  await expect(page).toHaveURL(/photo=p0000002/);
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/photo=p0000001/);
  await expect(feedback).toHaveCount(0);
});

test('viewer ratings fade quickly in and slowly out before restoring the counter', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  await viewer.focus();
  const samples = viewer.evaluate(
    (element) =>
      new Promise<{ elapsed: number; opacity: number; visible: boolean; counter: boolean }[]>(
        (resolve) => {
          element.addEventListener(
            'keydown',
            () => {
              const start = performance.now();
              const frames: {
                elapsed: number;
                opacity: number;
                visible: boolean;
                counter: boolean;
              }[] = [];
              const sample = () => {
                const feedback = element.querySelector('[data-slot="viewer-rating"]');
                const elapsed = performance.now() - start;
                frames.push({
                  elapsed,
                  opacity: feedback ? Number(getComputedStyle(feedback).opacity) : 0,
                  visible: feedback?.getAttribute('data-visible') === 'true',
                  counter: !!element.querySelector('[data-slot="viewer-counter"]'),
                });
                if (elapsed > 2200) resolve(frames);
                else requestAnimationFrame(sample);
              };
              requestAnimationFrame(sample);
            },
            { once: true },
          );
          element.setAttribute('data-rating-sampling', 'ready');
        },
      ),
  );
  await expect(viewer).toHaveAttribute('data-rating-sampling', 'ready');
  await page.keyboard.press('3');
  const frames = await samples;
  expect(frames.some((frame) => frame.visible && frame.opacity > 0 && frame.opacity < 1)).toBe(
    true,
  );
  expect(frames.find((frame) => frame.opacity === 1)!.elapsed).toBeLessThan(200);
  const fading = frames.filter((frame) => !frame.visible && !frame.counter);
  expect(fading[0].elapsed).toBeGreaterThanOrEqual(1500);
  expect(fading[0].elapsed).toBeLessThan(1600);
  expect(fading.some((frame) => frame.opacity > 0 && frame.opacity < 1)).toBe(true);
  const restored = frames.find((frame) => frame.counter && frame.elapsed > 1500)!;
  expect(restored.elapsed - fading[0].elapsed).toBeGreaterThanOrEqual(300);
  expect(restored.elapsed - fading[0].elapsed).toBeLessThan(450);
  await expect(viewer.locator('[data-slot="viewer-counter"]')).toHaveCSS('opacity', '1');
});

for (const initialRating of [null, 4]) {
  test(`viewer ratings update optimistically and roll back from ${initialRating} without spinners`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const mock = await mockApi(page);
    mock.setPhotoTags('p0000001', ['tag00001']);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = true;
    await page.route('**/api/v1/photos/p0000001/attributes', async (route) => {
      if (fail) {
        await gate;
        await route.fulfill({
          status: 500,
          json: { error: { code: 'FAILED', message: 'Rating unavailable' } },
        });
      } else await route.fallback();
    });
    try {
      await page.goto('/photos');
      await page.evaluate(async (rating) => {
        await fetch('/api/v1/photos/attributes', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ photoIds: ['p0000001'], rating }),
        });
      }, initialRating);
      await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
      const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
      await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
        'data-resolution',
        'lg',
      );
      await viewer.focus();
      await page.keyboard.press('i');
      const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
      await expect(details).toBeVisible();
      await viewer.focus();
      await page.keyboard.press('4');
      const feedback = viewer.locator('[data-slot="viewer-rating"]');
      const rating = details.getByRole('radio', { name: '4 星', exact: true });
      await expect(feedback).toHaveAttribute('aria-busy', 'true');
      await expect(feedback.locator('svg')).toHaveCount(5);
      await expect(feedback).toContainText(initialRating === null ? '4 星' : '未评分');
      await expect(rating).toHaveAttribute('aria-checked', String(initialRating === null));
      await expect(rating).toBeDisabled();
      await expect(feedback).toHaveCount(0);
      await expect(viewer.locator('svg.animate-spin')).toHaveCount(0);
      release();
      const error = viewer.getByRole('alert');
      await expect(error).toContainText('无法保存照片');
      await expect(rating).toHaveAttribute('aria-checked', String(initialRating === 4));
      await expect(details).toContainText('旅行');
      fail = false;
      await error.getByRole('button', { name: '重试', exact: true }).click();
      await expect(error).toHaveCount(0);
      await expect(rating).toHaveAttribute('aria-checked', String(initialRating === null));
      await expect(rating).toBeEnabled();
      await expect(feedback).toHaveCount(0);
      await page.reload();
      await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
        'data-resolution',
        'lg',
      );
      await viewer.focus();
      await page.keyboard.press('i');
      await expect(rating).toHaveAttribute('aria-checked', String(initialRating === null));
    } finally {
      release();
    }
  });
}

test('viewer ratings keep delayed failures and retries bound to the original photo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = true;
  let attempts = 0;
  await page.route('**/api/v1/photos/p0000001/attributes', async (route) => {
    attempts++;
    if (fail) {
      await gate;
      await route.fulfill({
        status: 500,
        json: { error: { code: 'FAILED', message: 'Rating unavailable' } },
      });
    } else await route.fallback();
  });
  try {
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    const feedback = viewer.locator('[data-slot="viewer-rating"]');
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.keyboard.press('4');
    await expect(feedback).toHaveAttribute('aria-busy', 'true');
    await expect.poll(() => attempts).toBe(1);
    await page.keyboard.press('4');
    expect(attempts).toBe(1);
    await page.keyboard.press('ArrowRight');
    await expect(feedback).toHaveCount(0);
    await expect(viewer.locator('[data-viewer-image="p0000002"]')).toBeVisible();
    release();
    const error = viewer.getByRole('alert');
    await expect(error).toContainText('p0000001');
    await expect(error).toContainText('无法保存照片');
    fail = false;
    await error.getByRole('button', { name: '重试', exact: true }).click();
    await expect(error).toHaveCount(0);
    await expect(feedback).toHaveCount(0);
    await viewer.focus();
    await page.keyboard.press('i');
    const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
    await expect(details).toBeVisible();
    await expect(details.locator('[aria-checked="true"]')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(details.getByRole('radio', { name: '4 星', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(feedback).toHaveCount(0);
    expect(attempts).toBe(2);
  } finally {
    release();
  }
});

test('viewer action shortcuts reveal the header, toggle details and require delete confirmation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  const deletions: unknown[] = [];
  page.on('request', (request) => {
    if (request.method() === 'DELETE' && request.url().endsWith('/photos'))
      deletions.push(request.postDataJSON());
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = page.locator('[data-slot="viewer-header"]');
  const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  await page.mouse.move(640, 400);
  await expect(header).toHaveCSS('opacity', '0');
  await page.keyboard.down('i');
  await expect(details).toBeVisible();
  await expect(header).toHaveCSS('opacity', '1');
  await page.keyboard.down('i');
  await expect(details).toBeVisible();
  await page.keyboard.up('i');
  await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS('width', '960px');
  const next = viewer.getByRole('button', { name: '下一张', exact: true });
  await page.mouse.move(831, 400);
  await expect(next).toHaveCSS('opacity', '0');
  await page.mouse.move(833, 400);
  await expect(next).toHaveCSS('opacity', '1');
  await page.keyboard.press('i');
  await expect(details).toHaveCount(0);
  await page.mouse.move(640, 400);
  await expect(header).toHaveCSS('opacity', '0');
  await page.keyboard.press('d');
  const confirmation = page.getByRole('dialog', { name: '删除', exact: true });
  await expect(confirmation).toBeVisible();
  await expect(header).toHaveCSS('opacity', '1');
  expect(deletions).toEqual([]);
  await page.keyboard.press('i');
  await page.keyboard.press('d');
  await expect(page.getByRole('dialog', { name: '删除', exact: true })).toHaveCount(1);
  expect(deletions).toEqual([]);
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: '删除', exact: true })).toBeFocused();
  await page.keyboard.press('d');
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: '删除', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  expect(deletions).toEqual([{ photoIds: ['p0000001'] }]);
});

test('viewer action shortcuts ignore modified keys, composition and text editing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = viewer.locator('header');
  await page.mouse.move(640, 400);
  await expect(header).toHaveCSS('opacity', '0');
  for (const key of ['i', 'd']) {
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'isComposing', 'repeat']) {
      await viewer.dispatchEvent('keydown', { key, [modifier]: true });
      await expect(header).toHaveAttribute('data-idle', 'true');
    }
  }
  await expect(viewer.getByRole('complementary')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '删除', exact: true })).toHaveCount(0);
  await page.keyboard.press('i');
  const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  const input = details.getByPlaceholder('搜索标签');
  await input.pressSequentially('id');
  await expect(input).toHaveValue('id');
  await expect(details).toBeVisible();
  await expect(page.getByRole('dialog', { name: '删除', exact: true })).toHaveCount(0);
});

test('viewer controls stay visible for toolbar dialogs and return to the photo', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000003', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = page.locator('[data-slot="viewer-header"]');
  await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(picker).toBeVisible();
  await page.mouse.move(640, 400);
  await expect(header).toHaveAttribute('data-idle', 'true');
  await expect(header).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await viewer.getByRole('button', { name: '返回', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  await expect(page).not.toHaveURL(/photo=/);
  await expect(page.getByRole('button', { name: '照片 p0000003', exact: true })).toBeFocused();
});

touchTest('viewer controls remain visible on touch with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).tap();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = viewer.locator('header');
  await expect(header).toHaveAttribute('data-idle', 'true');
  await expect(header).toHaveCSS('opacity', '1');
  await expect(header).toHaveCSS('transition-property', 'none');
  const counter = viewer.locator('[data-slot="viewer-counter"]');
  await expect(counter).toHaveCSS('opacity', '1');
  await expect(counter).toHaveCSS('transition-property', 'none');
  const counterBounds = await counter.boundingBox();
  expect(counterBounds!.x + counterBounds!.width / 2).toBeCloseTo(195, 0);
  expect(counterBounds!.y).toBeGreaterThan(780);
  const next = viewer.getByRole('button', { name: '下一张', exact: true });
  await expect(next).toHaveCSS('opacity', '1');
  await next.tap();
  await expect(page).toHaveURL(/photo=p0000002/);
  await expect(next).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: '上一张', exact: true })).toHaveCSS(
    'opacity',
    '1',
  );
  await viewer.getByRole('button', { name: '返回', exact: true }).tap();
  await expect(viewer).toHaveCount(0);
});

test('viewer omits both navigation controls for a single photo', async ({ page }) => {
  await mockApi(page, 1);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-slot="viewer-navigation"]')).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000001/);
});

for (const running of [false, true]) {
  test(`viewer distinguishes a pending high-resolution preview from a small original (running: ${running})`, async ({
    page,
  }) => {
    await mockApi(page);
    if (running)
      await page.route('**/api/v1/photos/tasks/activity*', (route) =>
        route.fulfill({
          json: {
            tasks: [
              {
                taskId: 'task0001',
                type: 'preview',
                status: 'running',
                total: 5,
                processed: 0,
                success: 0,
                failed: 0,
                skipped: 0,
                createdAt: date,
                updatedAt: date,
              },
            ],
            finished: [],
            completionCursor: date,
          },
        }),
      );
    const items = [1, 2].map((index) => ({
      ...photo(index),
      thumbnails: [{ ...photo(index).thumbnails[0], type: 'sm', width: 320, height: 213 }],
    }));
    await page.route('**/api/v1/photos?**', (route) =>
      route.fulfill({
        json: {
          groups: [{ title: '', photos: items }],
          total: 2,
          skip: 0,
          take: 10,
        },
      }),
    );
    for (const [index, item] of items.entries()) {
      await page.route(`**/api/v1/photos/${item.photoId}`, (route) =>
        route.fulfill({
          json: {
            ...item,
            files: [],
            fileSize: null,
            width: index ? 320 : 3000,
            height: index ? 213 : 2000,
            rating: null,
            tags: [],
            modifiedTime: date,
            timelineLocal: '2026-01-02T12:04:05',
            exif: null,
          },
        }),
      );
    }
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const hint = page.getByText(running ? '正在生成高清预览' : '高清预览待生成');
    await expect(hint).toBeVisible();
    await expect(hint.locator('[data-slot="spinner"]')).toHaveCount(running ? 1 : 0);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-viewer-image="p0000002"]')).toBeVisible();
    await expect(hint).toHaveCount(0);
  });
}

for (const focus of ['viewer', 'info-button', 'details'] as const) {
  test(`viewer Escape dismisses details before the preview with focus on ${focus}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await viewer.focus();
    await page.keyboard.press('i');
    const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
    await expect(details).toBeVisible();
    if (focus === 'viewer') await viewer.focus();
    if (focus === 'info-button') await viewer.locator('button[aria-controls]').focus();
    if (focus === 'details') await details.focus();
    await page.keyboard.down('Escape');
    await expect(details).toHaveCount(0);
    await expect(viewer).toBeVisible();
    await expect(page).toHaveURL(/photo=p0000001/);
    await page.keyboard.down('Escape');
    await expect(viewer).toBeVisible();
    await expect(page).toHaveURL(/photo=p0000001/);
    await expect(viewer.getByRole('button', { name: '下一张', exact: true })).toBeEnabled();
    await page.keyboard.up('Escape');
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
  });
}

test('keeps the photo fitted to the preview throughout the details sidebar transition', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 2, [2]);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const stage = viewer.locator('[data-slot="viewer-stage"]');
  const image = viewer.locator('[data-viewer-image="p0000001"]');
  await expect(image).toHaveAttribute('data-resolution', 'lg');
  await expect.poll(async () => (await image.boundingBox())?.width).toBe(1280);
  for (const [from, to] of [
    [1280, 960],
    [960, 1280],
  ]) {
    const samples = stage.evaluate(
      (element, from) =>
        new Promise<number[]>((resolve) => {
          const start = performance.now();
          const errors: number[] = [];
          const sample = () => {
            const bounds = element.getBoundingClientRect();
            const photo = element.querySelector('[data-viewer-image]')!.getBoundingClientRect();
            if (Math.abs(bounds.width - from) > 1) {
              errors.push(
                Math.max(Math.abs(photo.left - bounds.left), Math.abs(photo.right - bounds.right)),
              );
            }
            if (performance.now() - start > 1000) resolve(errors);
            else requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
          element.setAttribute('data-sampling', String(from));
        }),
      from,
    );
    await expect(stage).toHaveAttribute('data-sampling', String(from));
    await viewer.focus();
    await page.keyboard.press('i');
    await expect(stage).toHaveCSS('width', `${to}px`);
    const errors = await samples;
    expect(errors.length).toBeGreaterThan(5);
    expect(Math.max(...errors)).toBeLessThan(1);
  }
});

test('viewer sidebar motion leaves no thumbnail bleed or photo trails in the gutters', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 1, [0.74]);
  await page.route('**/thumbnails?*', (route) => {
    const large = new URL(route.request().url()).searchParams.get('type') === 'lg';
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${large ? 712 : 178}" height="${large ? 960 : 240}"><rect width="100%" height="100%" fill="${large ? '#00ff00' : '#ff0000'}"/></svg>`,
    });
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const image = viewer.locator('[data-viewer-image]');
  await expect(image).toHaveAttribute('data-fitted', 'true');
  await expect(image.locator('img[src*="type=lg"]').locator('..')).toHaveCSS('opacity', '1');
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));

  for (const width of [960, 1280]) {
    await viewer.focus();
    await page.keyboard.press('i');
    for (const elapsed of [64, 128, 800]) {
      await page.clock.runFor(elapsed);
      const screenshot = await page.screenshot();
      const artifacts = await image.evaluate(async (element, png) => {
        const screenshot = new Image();
        screenshot.src = `data:image/png;base64,${png}`;
        await screenshot.decode();
        const canvas = document.createElement('canvas');
        canvas.width = screenshot.width;
        canvas.height = screenshot.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(screenshot, 0, 0);
        const scale = screenshot.width / window.innerWidth;
        const stage = element.closest('[data-slot="viewer-stage"]')!;
        const bounds = stage.getBoundingClientRect();
        const photo = element.getBoundingClientRect();
        const row = context.getImageData(
          0,
          Math.floor((bounds.height / 2) * scale),
          Math.floor(bounds.width * scale),
          1,
        ).data;
        let redPixels = 0;
        let trailingPixels = 0;
        for (let offset = 0; offset < row.length; offset += 4) {
          if (row[offset] > 20) redPixels++;
          const x = (offset / 4 + 0.5) / scale;
          if ((x < photo.left - 1 || x > photo.right + 1) && row[offset + 1] > 20) {
            trailingPixels++;
          }
        }
        return { redPixels, trailingPixels };
      }, screenshot.toString('base64'));
      expect(artifacts).toEqual({ redPixels: 0, trailingPixels: 0 });
    }
    await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS('width', `${width}px`);
  }
  await expect(image.locator('img')).toHaveCount(1);
  await expect(image.getByRole('img', { name: '照片 p0000001', exact: true })).toBeVisible();
});

test('resizes the viewer with its details sidebar and dismisses only the active layer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '筛选照片', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const stage = viewer.locator('[data-slot="viewer-stage"]');
  const toolbar = viewer.locator('[data-slot="action-toolbar"]');
  const trigger = viewer.locator('button[aria-pressed][aria-expanded]');
  const originalRight = await toolbar.evaluate((element) => element.getBoundingClientRect().right);
  const samples = stage.evaluate(async (element) => {
    const widths: number[] = [];
    for (let frame = 0; frame < 60; frame++) {
      await new Promise(requestAnimationFrame);
      widths.push(element.getBoundingClientRect().width);
    }
    return widths;
  });
  await trigger.click();
  const panel = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  await expect(panel).toHaveCSS('width', '320px');
  await expect(stage).toHaveCSS('width', '960px');
  expect((await samples).some((width) => width > 961 && width < 1279)).toBe(true);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toHaveAttribute('aria-pressed', 'true');
  expect(await toolbar.evaluate((element) => element.getBoundingClientRect().right)).toBeCloseTo(
    originalRight - 320,
    0,
  );
  await expect
    .poll(() =>
      viewer.locator('header').evaluate((element) => element.getBoundingClientRect().right),
    )
    .toBeCloseTo(960, 0);
  const image = viewer.locator('[data-viewer-image="p0000001"]');
  await expect
    .poll(() =>
      image.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return Math.abs(bounds.x + bounds.width / 2 - 480);
      }),
    )
    .toBeLessThan(1);
  const imageBounds = await image.boundingBox();
  const ratio = await image
    .locator('img')
    .first()
    .evaluate((element: HTMLImageElement) => element.naturalWidth / element.naturalHeight);
  expect(imageBounds!.width / imageBounds!.height).toBeCloseTo(ratio, 2);
  expect(imageBounds!.width).toBeLessThanOrEqual(961);
  expect(imageBounds!.height).toBeLessThanOrEqual(801);
  await trigger.click();
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: '关闭', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000002/);
  await expect(viewer.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  await expect(panel.getByText('Test Camera', { exact: true })).toBeVisible();
  await expect(panel.getByText('存储位置', { exact: true })).toBeVisible();
  await expect(panel.getByText('IMG_p0000002.jpg', { exact: true })).toBeVisible();
  await expect(panel.getByText('IMG_p0000001.jpg', { exact: true })).toHaveCount(0);
  await expect(panel.getByText('/旅行', { exact: true })).toBeVisible();
  await expect(panel.getByText('1/125 s', { exact: true })).toBeAttached();
  await expect(panel.getByText(/^2026-01-02 12:04:05/)).toBeAttached();
  await expect(panel.getByText('f/2.8', { exact: true })).toBeAttached();
  await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  await expect
    .poll(() => picker.evaluate((element) => element.contains(document.activeElement)))
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(stage).toHaveCSS('width', '1280px');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: '筛选照片', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toBeFocused();
});

test('keeps viewer details fullscreen on phones, in a tablet drawer, and locally dark', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 360 });
  await mockApi(page);
  await page.route('**/api/v1/photos/p0000001', (route) =>
    route.fulfill({
      json: {
        ...photo(1),
        rating: null,
        tags: [],
        files: [
          {
            name: 'IMG_1001.jpg',
            directory: '/旅行/东京',
            sourceNumber: 1,
            fullPath: '/photos/旅行/东京/IMG_1001.jpg',
          },
          {
            name: 'IMG_1001.jpg',
            directory: '/备份',
            sourceNumber: 2,
            fullPath: '/archive/备份/IMG_1001.jpg',
          },
          {
            name: 'Vacation.jpg',
            directory: '/精选',
            sourceNumber: 1,
            fullPath: '/photos/精选/Vacation.jpg',
          },
          { name: 'Copy.jpg', directory: '/', sourceNumber: 2, fullPath: '/archive/Copy.jpg' },
        ],
        fileSize: 4250000,
        width: 6000,
        height: 4000,
        modifiedTime: date,
        timelineLocal: date.slice(0, 19),
        exif: {
          shotTime: null,
          shotOffsetMinutes: null,
          cameraMake: 'Test',
          cameraModel: 'Camera',
          fNumber: 1.7799999713880652,
          exposureTime: 1 / 50,
          iso: 160,
          gpsLatitude: 0,
          gpsLongitude: 0,
        },
      },
    }),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page
    .locator('[role="dialog"]')
    .filter({ has: page.locator('[data-viewer-backdrop]') });
  const trigger = viewer.locator('button[aria-pressed][aria-expanded]');
  const material = await viewer.locator('[data-slot="toolbar-surface"]').evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, backdrop: style.backdropFilter };
  });
  await trigger.click();
  const sheet = page.locator('[data-slot="sheet-content"]');
  for (const width of [320, 390, 800, 1280, 390]) {
    await page.setViewportSize({ width, height: 360 });
    const panel = width >= 1024 ? page.locator('[data-slot="photo-details-panel"]') : sheet;
    const expectedWidth = width >= 1024 ? 320 : width >= 640 ? 384 : width;
    await expect(panel).toHaveCSS('width', `${expectedWidth}px`);
    await expect(panel).toHaveCSS('height', '360px');
    await expect(panel).toHaveCSS('background-color', material.background);
    await expect(panel).toHaveCSS('backdrop-filter', material.backdrop);
    await expect
      .poll(() => panel.evaluate((element) => element.getBoundingClientRect().x))
      .toBeCloseTo(width - expectedWidth, 0);
    await expect(panel.getByRole('heading', { name: '照片信息', exact: true })).toBeVisible();
    await expect(panel.getByText('Test Camera', { exact: true })).toBeVisible();
    await expect(panel.getByText('未知，时间轴使用文件修改时间', { exact: true })).toBeVisible();
    for (const value of ['文件 (4)', 'Vacation.jpg', '4.25 MB', '6000 × 4000']) {
      await expect(panel.getByText(value, { exact: true })).toBeVisible();
    }
    const copies = panel.getByRole('listitem').filter({ hasText: 'IMG_1001.jpg' });
    await expect(copies).toHaveCount(2);
    await expect(copies.first()).toContainText('内容源 1 · /旅行/东京');
    await expect(copies.last()).toContainText('内容源 2 · /备份');
    if (width === 1280) {
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async (text: string) => sessionStorage.setItem('copied', text) },
        });
      });
      const row = copies.last();
      await page.mouse.move(0, 0);
      await row
        .getByText('内容源 2 · /备份', { exact: true })
        .locator('..')
        .hover({ timeout: 4000 });
      await expect(row.getByText('/archive/备份', { exact: true })).toBeVisible();
      const copy = row.getByRole('button', { name: '复制文件路径', exact: true });
      await expect(copy).toHaveCSS('opacity', '1');
      await copy.click({ timeout: 4000 });
      await expect(row.getByRole('button', { name: '已复制文件路径' })).toBeVisible();
      expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe(
        '/archive/备份/IMG_1001.jpg',
      );
      await page.mouse.move(0, 0);
      await expect(row.getByText('内容源 2 · /备份', { exact: true })).toBeVisible();
    }
    await expect(panel.getByText('Copy.jpg')).toHaveCount(0);
    await panel.getByRole('button', { name: '显示全部', exact: true }).click();
    await expect(panel.getByText('Copy.jpg')).toBeVisible();
    await panel.getByRole('button', { name: '收起', exact: true }).click();
    await expect(panel.getByText('Copy.jpg')).toHaveCount(0);
    const exposure = panel.locator('[data-slot="photo-exposure"]');
    await expect(exposure.locator('dt')).toHaveText(['光圈', '快门', 'ISO']);
    await expect(exposure.locator('dd')).toHaveText(['f/1.78', '1/50 s', '160']);
    await expect(exposure.locator('svg.lucide-sun')).toHaveCount(1);
    await expect(exposure.locator('svg[aria-hidden="true"]')).toHaveCount(3);
    await expect(exposure.locator('[data-orientation="vertical"]')).toHaveCount(2);
    const metrics = await exposure.evaluate((row) => ({
      width: row.clientWidth,
      contentWidth: row.scrollWidth,
      available: row.parentElement!.clientWidth,
      valueHeights: Array.from(row.querySelectorAll('dl dd')).map((value) => ({
        height: value.getBoundingClientRect().height,
        lineHeight: Number.parseFloat(getComputedStyle(value).lineHeight),
      })),
      values: Array.from(row.querySelectorAll('dl')).map((item) => {
        const rect = item.getBoundingClientRect();
        return { x: rect.x, y: rect.y };
      }),
    }));
    expect(metrics.contentWidth).toBeLessThanOrEqual(metrics.width);
    expect(metrics.width).toBeLessThan(metrics.available - 16);
    for (const value of metrics.valueHeights) expect(value.height).toBeCloseTo(value.lineHeight, 0);
    expect(
      Math.max(...metrics.values.map(({ y }) => y)) - Math.min(...metrics.values.map(({ y }) => y)),
    ).toBeLessThan(1);
    expect(metrics.values[0].x).toBeLessThan(metrics.values[1].x);
    expect(metrics.values[1].x).toBeLessThan(metrics.values[2].x);
    if (width === 320 || width === 1280) {
      await exposure.scrollIntoViewIfNeeded();
      await panel.screenshot({ path: testInfo.outputPath(`exposure-row-${width}.png`) });
    }
    expect(await panel.evaluate((element) => !!element.closest('.dark'))).toBe(true);
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    const close = panel.getByRole('button', { name: '关闭', exact: true });
    const before = await close.boundingBox();
    await panel.locator('.overflow-y-auto').evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    expect(
      await panel.locator('.overflow-y-auto').evaluate((element) => element.scrollTop),
    ).toBeGreaterThan(0);
    await expect(close).toBeInViewport();
    expect((await close.boundingBox())!.y).toBeCloseTo(before!.y, 0);
  }
  await sheet.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(viewer).toBeVisible();
  await trigger.click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
});

test('batch deletion sends selected IDs and refreshes the library', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '删除', exact: true }).click();
  const deleted = page.waitForRequest(
    (request) => request.method() === 'DELETE' && request.url().endsWith('/photos'),
  );
  await page.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click();
  expect((await deleted).postDataJSON()).toEqual({ photoIds: ['p0000001'] });
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
});

test('creates an album and manages membership and covers', async ({ page }) => {
  await mockApi(page);
  await page.goto('/albums');
  await page.getByRole('button', { name: '新建相册', exact: true }).click();
  await page.getByLabel('相册名称', { exact: true }).fill('Trip');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Trip', exact: true })).toBeVisible();
  await page.getByRole('link', { name: /Weekend/ }).click();
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '设为封面', exact: true }).click();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '清除封面', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '移出相册', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '移出相册', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Weekend/ })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/albums/album002');
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '编辑相册', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveAttribute('data-morph-origin', 'toolbar');
  await page.getByLabel('相册名称', { exact: true }).fill('Journey');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Journey', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '取消置顶', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: '删除', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click();
  await expect(page).toHaveURL(/\/albums$/);
  await expect(page.getByRole('heading', { name: 'Journey', exact: true })).toHaveCount(0);
});

test('creates an album in the same picker and returns to the refreshed list', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  const pickerId = await picker.evaluate((element) => element.id);
  const trigger = picker.getByRole('button', { name: '新建相册', exact: true });
  await trigger.click();
  const create = page.getByRole('dialog', { name: '新建相册', exact: true });
  await expect(create).toHaveId(pickerId);
  await create.getByLabel('相册名称').fill('Holidays');
  await create.getByRole('button', { name: '保存', exact: true }).click();
  await expect(picker.getByRole('button', { name: /Holidays/ })).toBeVisible();
  await expect(trigger).toBeFocused();
});

test('album photo picker keeps monthly cross-page edits separate from gallery preferences', async ({
  page,
}) => {
  const { membership } = await mockApi(page, 35);
  membership.delete(photo(1).photoId);
  membership.delete(photo(31).photoId);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { timeline: 'day', order: 'asc', arrangement: 'grid', photoSize: 220 },
        version: 0,
      }),
    );
  });
  let payload: unknown;
  await page.route('**/api/v1/albums/album001/photos', async (route) => {
    if (route.request().method() === 'PATCH') payload = route.request().postDataJSON();
    await route.fallback();
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '添加照片', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
  await expect(picker).toHaveAttribute('data-morph-origin', 'toolbar');
  const select = (index: number) =>
    picker.getByRole('button', { name: `选择 ${photo(index).photoId}`, exact: true });
  await expect(select(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(select(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByRole('heading', { name: /2026.*1月/ })).toHaveCount(1);
  await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeDisabled();
  await select(2).click();
  await select(2).click();
  await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeDisabled();
  await select(1).click();
  await expect
    .poll(async () => {
      const loaded = await picker.getByRole('button', { name: /^照片 p/ }).count();
      if (loaded < 35) {
        await picker.locator('[data-slot="photo-picker-scroll"]').evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
      }
      return loaded;
    })
    .toBe(35);
  await select(31).click();
  await expect(select(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByRole('status')).toHaveText('将添加 2 张 · 移除 0 张');
  await picker.getByRole('button', { name: '保存更改', exact: true }).click();
  await expect(picker).toHaveCount(0);
  expect(payload).toEqual({
    addPhotoIds: [photo(1).photoId, photo(31).photoId],
    removePhotoIds: [],
  });
  expect(membership.size).toBe(35);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('day-r-preferences')!).state),
  ).toMatchObject({ timeline: 'day', order: 'asc', arrangement: 'grid', photoSize: 220 });
});

test('album photo picker toggles loaded groups and confirms bulk removal without editing unseen photos', async ({
  page,
}) => {
  const { membership } = await mockApi(page, 15);
  membership.delete(photo(1).photoId);
  membership.delete(photo(2).photoId);
  await page.setViewportSize({ width: 640, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { arrangement: 'grid', photoSize: 220 },
        version: 0,
      }),
    );
  });
  let payload: unknown;
  await page.route('**/api/v1/albums/album001/photos', async (route) => {
    if (route.request().method() === 'PATCH') payload = route.request().postDataJSON();
    return route.fallback();
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '添加照片', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
  const group = picker.getByRole('checkbox', { name: '选择分组 2026年1月', exact: true });
  await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(10);
  await expect(group).toHaveCSS('opacity', '1');
  await expect(group).not.toBeChecked();
  await group.check();
  await expect(picker.getByRole('status')).toHaveText('将添加 2 张 · 移除 0 张');
  await group.uncheck();
  await expect(picker.getByRole('status')).toHaveText('将添加 0 张 · 移除 8 张');
  await picker.locator('[data-slot="photo-picker-scroll"]').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(15);
  await expect(picker.getByRole('button', { name: '选择 p0000015', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(picker.getByRole('status')).toHaveText('将添加 0 张 · 移除 8 张');
  const scroll = picker.locator('[data-slot="photo-picker-scroll"]');
  const position = await scroll.evaluate((element) => element.scrollTop);
  expect(position).toBeGreaterThan(0);
  await picker.getByRole('button', { name: '保存更改', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: '确认从相册移除照片？', exact: true });
  await expect(confirmation).toContainText('已有的 8 张照片');
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect(scroll).toHaveJSProperty('scrollTop', position);
  await picker.getByRole('button', { name: '保存更改', exact: true }).click();
  expect(payload).toBeUndefined();
  await confirmation.getByRole('button', { name: '确认并保存', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  expect(payload).toEqual({
    addPhotoIds: [],
    removePhotoIds: Array.from({ length: 8 }, (_, index) => photo(index + 3).photoId),
  });
  expect([...membership]).toEqual(
    Array.from({ length: 5 }, (_, index) => photo(index + 11).photoId),
  );
});

test('album photo picker retries initial and next-page failures without losing membership edits', async ({
  page,
}) => {
  await mockApi(page, 15);
  let firstPageFails = true;
  let nextPageFails = true;
  await page.route('**/api/v1/albums/album001/photo-picker?**', async (route) => {
    const skip = Number(new URL(route.request().url()).searchParams.get('skip'));
    if (skip === 0 ? firstPageFails : nextPageFails) {
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: 'UNAVAILABLE',
            message: skip === 0 ? 'Picker first page failed' : 'Picker next page failed',
          },
        },
      });
    }
    return route.fallback();
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '添加照片', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
  await expect(picker.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(picker.getByText('还没有照片', { exact: true })).toHaveCount(0);
  firstPageFails = false;
  await picker.getByRole('button', { name: '重试', exact: true }).click();
  const first = picker.getByRole('button', { name: '选择 p0000001', exact: true });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await first.click();
  await picker.locator('[data-slot="photo-picker-scroll"]').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(picker.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(10);
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  nextPageFails = false;
  await picker.getByRole('button', { name: '重试', exact: true }).click();
  await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(15);
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(picker.getByRole('button', { name: '选择 p0000015', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await picker.getByRole('button', { name: '取消', exact: true }).click();
  await page
    .getByRole('dialog', { name: '放弃更改', exact: true })
    .getByRole('button', { name: '放弃更改', exact: true })
    .click();
  await expect(picker).toHaveCount(0);
});

test('album photo picker confirms removals only on save and retains edits after failure', async ({
  page,
}) => {
  const { membership } = await mockApi(page, 3);
  membership.delete(photo(3).photoId);
  let saves = 0;
  let payload: unknown;
  await page.route('**/api/v1/albums/album001/photos', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    saves += 1;
    payload = route.request().postDataJSON();
    if (saves === 1)
      return route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL_SERVER_ERROR', message: 'Save failed; retry' } },
      });
    return route.fallback();
  });
  await page.goto('/albums/album001');
  const trigger = page.getByRole('button', { name: '添加照片', exact: true });
  await trigger.click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
  await picker.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await picker.getByRole('button', { name: '照片 p0000003', exact: true }).click();
  expect(saves).toBe(0);
  const save = picker.getByRole('button', { name: '保存更改', exact: true });
  await save.click();
  const confirmation = page.getByRole('dialog', { name: '确认从相册移除照片？', exact: true });
  await expect(confirmation).toContainText('已有的 1 张照片');
  await expect(confirmation).toContainText('不会删除原始文件');
  await expect(confirmation).toHaveAttribute('data-morph-origin', 'toolbar');
  await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(1);
  await expect(confirmation.getByRole('heading')).toBeFocused();
  expect(saves).toBe(0);
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(save).toBeFocused();
  await save.click();
  await confirmation.getByRole('button', { name: '确认并保存', exact: true }).click();
  await expect(confirmation).toContainText('服务暂时不可用');
  await page.keyboard.press('Escape');
  await expect(save).toBeFocused();
  await expect(picker.getByRole('button', { name: '选择 p0000001', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(picker.getByRole('button', { name: '选择 p0000003', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(membership.has(photo(1).photoId)).toBe(true);
  await save.click();
  await confirmation.getByRole('button', { name: '确认并保存', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(payload).toEqual({ addPhotoIds: [photo(3).photoId], removePhotoIds: [photo(1).photoId] });
  expect([...membership].sort()).toEqual([photo(2).photoId, photo(3).photoId]);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toHaveCount(0);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(3);
});

for (const [width, theme, material, reducedMotion] of [
  [1280, 'light', 'glass', 'no-preference'],
  [320, 'dark', 'solid', 'reduce'],
] as const) {
  test(`album photo picker supports empty albums and discard at ${width}px ${theme} ${material}`, async ({
    page,
  }, testInfo) => {
    const { membership } = await mockApi(page, 3);
    membership.clear();
    await page.setViewportSize({ width, height: 812 });
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(
      ({ theme, material }) => {
        localStorage.setItem('theme', theme);
        localStorage.setItem(
          'day-r-preferences',
          JSON.stringify({ state: { material }, version: 0 }),
        );
      },
      { theme, material },
    );
    await page.goto('/albums/album001');
    await expect(page.getByText('从图库中添加照片或从本地上传照片。')).toBeVisible();
    await expect(page.locator('a[href="/settings/sources"]')).toBeVisible();
    const trigger = page.getByRole('button', { name: '添加照片', exact: true }).last();
    const shell = page.locator('[data-slot="shell-bar"]');
    const shellContent = page.locator('[data-slot="shell-content"]');
    const shellBox = (await shell.boundingBox())!;
    const opening = await sampleSurfaceMorph(page, () => trigger.click(), {
      surfaceSelector: '[data-slot="shell-surface"]',
      panelSelector: '[data-shell-panel]',
      contentSelector: '[data-slot="shell-content"]',
    });
    const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
    await expect(picker).toHaveAttribute('data-morph-origin', 'shell');
    await expect(shell).toHaveAttribute('data-expanded', 'true');
    await expect(shellContent).toHaveJSProperty('inert', true);
    const panelBox = (await picker.locator('[data-shell-panel]').boundingBox())!;
    expect(Math.abs(panelBox.x + panelBox.width / 2 - width / 2)).toBeLessThanOrEqual(2);
    expect(
      Math.abs(panelBox.y + panelBox.height - shellBox.y - shellBox.height),
    ).toBeLessThanOrEqual(2);
    expect(
      opening.filter(
        (frame) =>
          Math.abs(frame.panelCenterX - width / 2) > 2 ||
          Math.abs(frame.textScale - 1) > 0.05 ||
          frame.closeOutside ||
          Math.abs(frame.closeScale - 1) > 0.05,
      ),
    ).toEqual([]);
    await picker.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const box = await picker.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: testInfo.outputPath('album-photo-picker.png'),
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    const discard = page.getByRole('dialog', { name: '放弃更改', exact: true });
    await expect(discard).toHaveAttribute('data-morph-origin', 'shell');
    await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(1);
    await expect(discard.getByRole('heading')).toBeFocused();
    await expect(shell).toHaveAttribute('data-expanded', 'true');
    await discard.getByRole('button', { name: '取消', exact: true }).click();
    await expect(
      picker.getByRole('button', { name: '选择 p0000001', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    const reset = picker.getByRole('button', { name: '重置更改', exact: true });
    await expect(reset).toHaveAttribute('data-variant', 'ghost');
    await expect(reset.locator('svg.lucide-rotate-ccw')).toBeVisible();
    await reset.click();
    await expect(reset).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeDisabled();
    await picker.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    await picker.getByRole('button', { name: '取消', exact: true }).click();
    await discard.getByRole('button', { name: '放弃更改', exact: true }).click();
    await expect(discard).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(shell).toHaveAttribute('data-expanded', 'false');
    await expect(shellContent).toHaveJSProperty('inert', false);
    await expect(shellContent).toHaveCSS('opacity', '1');
    expect(membership.size).toBe(0);
    await trigger.click();
    await expect(
      picker.getByRole('button', { name: '选择 p0000001', exact: true }),
    ).toHaveAttribute('aria-pressed', 'false');
    await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeDisabled();
    await picker.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    await picker.getByRole('button', { name: '保存更改', exact: true }).click();
    await expect(picker).toHaveCount(0);
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  });
}

for (const origin of ['toolbar', 'shell'] as const) {
  for (const arrangement of ['rows', 'masonry', 'grid', 'square'] as const) {
    test(`resizes an open album picker in both directions: ${origin} ${arrangement}`, async ({
      page,
    }) => {
      const { membership } = await mockApi(page, 12, [2, 0.6, 1.5]);
      if (origin === 'shell') membership.clear();
      else membership.delete(photo(2).photoId);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.addInitScript((arrangement) => {
        localStorage.setItem(
          'day-r-preferences',
          JSON.stringify({
            state: { arrangement, photoSize: 160 },
            version: 0,
          }),
        );
      }, arrangement);
      await page.goto('/albums/album001');
      await page.getByRole('button', { name: '添加照片', exact: true }).last().click();
      const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
      await expect(picker).toHaveAttribute('data-morph-origin', origin);
      await picker.getByRole('button', { name: '照片 p0000002', exact: true }).click();
      for (const viewport of [
        { width: 1280, height: 900 },
        { width: 320, height: 640 },
        { width: 1024, height: 812 },
        { width: 375, height: 667 },
      ]) {
        await page.setViewportSize(viewport);
        await expect
          .poll(() =>
            picker.evaluate((element) => {
              const panel = element.querySelector('[data-shell-panel], [data-toolbar-panel]')!;
              const body = element.querySelector('[data-slot="toolbar-panel-body"]')!;
              const scroll = element.querySelector('[data-slot="photo-picker-scroll"]')!;
              const bounds = panel.getBoundingClientRect();
              return Math.max(
                0,
                -bounds.left,
                bounds.right - window.innerWidth,
                body.scrollWidth - body.clientWidth,
                scroll.scrollWidth - scroll.clientWidth,
              );
            }),
          )
          .toBeLessThanOrEqual(1);
        await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeInViewport({
          ratio: 1,
        });
        await expect(picker.getByRole('button', { name: '上传照片', exact: true })).toBeInViewport({
          ratio: 1,
        });
        await expect(
          picker.getByRole('button', { name: '选择 p0000002', exact: true }),
        ).toHaveAttribute('aria-pressed', 'true');
      }
    });
  }
}

for (const appearance of [
  { width: 1280, theme: 'light', material: 'glass', empty: false, origin: 'toolbar' },
  { width: 320, theme: 'dark', material: 'solid', empty: true, origin: 'shell' },
] as const) {
  test(`album add photos contains local upload without losing selection: ${appearance.width}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: appearance.width, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, material }) => {
      localStorage.setItem('theme', theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { material, arrangement: 'grid', photoSize: 160 },
          version: 0,
        }),
      );
    }, appearance);
    const { membership } = await mockApi(page, 3);
    if (appearance.empty) membership.clear();
    else membership.delete(photo(2).photoId);
    let uploads = 0;
    await page.route('**/api/v1/photos/upload', async (route) => {
      uploads += 1;
      if (uploads === 1)
        return route.fulfill({
          status: 400,
          json: { error: { code: 'BAD_REQUEST', message: 'Destination is not writable' } },
        });
      return route.fallback();
    });
    await page.goto('/albums/album001');
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    const add = toolbar.getByRole('button', { name: '添加照片', exact: true });
    await expect(add.locator('svg')).toBeVisible();
    await expect(add.locator('span')).toHaveText('添加');
    await expect.poll(() => add.locator('span').isVisible()).toBe(appearance.width >= 640);
    await expect(page.getByRole('button', { name: '上传照片', exact: true })).toHaveCount(0);
    const trigger = page.getByRole('button', { name: '添加照片', exact: true }).last();
    await trigger.click();
    const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
    await expect(picker).toHaveAttribute('data-morph-origin', appearance.origin);
    await expect(picker.getByRole('button', { name: '重置更改', exact: true })).toHaveCount(0);
    await picker.getByRole('button', { name: '照片 p0000002', exact: true }).click();
    await expect(picker.getByRole('status')).toHaveText('将添加 1 张 · 移除 0 张');
    await expect(picker.getByRole('button', { name: '重置更改', exact: true })).toBeVisible();
    const uploadButton = picker.getByRole('button', { name: '上传照片', exact: true });
    const cancelledChooser = page.waitForEvent('filechooser');
    await uploadButton.click();
    await expect(picker).toHaveCount(0);
    await (await cancelledChooser).setFiles([]);
    await expect(picker).toBeVisible();
    await expect(
      picker.getByRole('button', { name: '选择 p0000002', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    const file = { name: 'test.avif', mimeType: 'image/avif', buffer: smallAvif };
    const chooser = page.waitForEvent('filechooser');
    await uploadButton.click();
    await expect(picker).toHaveCount(0);
    await (await chooser).setFiles(file);
    const upload = page.getByRole('dialog', { name: '上传照片', exact: true });
    await expect(upload).toHaveAttribute('data-morph-origin', 'shell');
    await expect(page.locator('[data-slot="shell-bar"]')).toHaveAttribute('data-expanded', 'true');
    await upload.getByRole('button', { name: '取消', exact: true }).click();
    await expect(upload).toHaveCount(0);
    await expect(picker).toBeVisible();
    await expect(picker.locator(':focus')).toBeVisible();
    await expect(
      picker.getByRole('button', { name: '选择 p0000002', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    const retryChooser = page.waitForEvent('filechooser');
    await uploadButton.click();
    await (await retryChooser).setFiles(file);
    await expect(upload.getByRole('combobox', { name: '上传目标目录' })).toHaveText('/photos');
    const moreChooser = page.waitForEvent('filechooser');
    await upload.getByRole('button', { name: '更改照片', exact: true }).click();
    await (await moreChooser).setFiles(file);
    await expect(upload).toBeVisible();
    await upload.getByRole('button', { name: '上传 1 张照片', exact: true }).click();
    await expect(upload.getByRole('alert')).toContainText('请求无效');
    await expect(upload.getByRole('combobox', { name: '上传目标目录' })).toHaveText('/photos');
    const submitted = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/photos/upload'),
    );
    await upload.getByRole('button', { name: '上传 1 张照片', exact: true }).click();
    const request = await submitted;
    const payload = request.postDataBuffer();
    if (!payload) throw new Error('Missing multipart upload body');
    const fields = await new Response(new Uint8Array(payload), {
      headers: { 'content-type': request.headers()['content-type'] },
    }).formData();
    expect(fields.get('albumIds')).toBe('["album001"]');
    expect(fields.get('targetDir')).toBe('/photos');
    expect(fields.getAll('files')).toHaveLength(1);
    await expect(upload).toHaveCount(0);
    await expect(picker).toBeVisible();
    await expect(picker.locator(':focus')).toBeVisible();
    await expect(
      picker.getByRole('button', { name: '选择 p0000002', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      appearance.width,
    );
    await page.screenshot({
      path: testInfo.outputPath('album-add-with-upload.png'),
      animations: 'disabled',
    });
    await picker.getByRole('button', { name: '取消', exact: true }).click();
    await page
      .getByRole('dialog', { name: '放弃更改', exact: true })
      .getByRole('button', { name: '放弃更改', exact: true })
      .click();
    await expect(picker).toHaveCount(0);
    expect(uploads).toBe(2);
    expect(membership.has(photo(2).photoId)).toBe(false);
  });
}

test('morphs album-list rename and delete dialogs from the shell', async ({ page }) => {
  await mockApi(page);
  await page.goto('/albums');
  const shell = page.locator('[data-slot="shell-bar"]');
  const content = page.locator('[data-slot="shell-content"]');
  const trigger = page.getByRole('button', { name: '更多操作', exact: true });

  await trigger.click();
  await page.getByRole('menuitem', { name: '编辑相册', exact: true }).click();
  const renameDialog = page.getByRole('dialog', { name: '编辑相册', exact: true });
  await expect(renameDialog).toHaveAttribute('data-morph-origin', 'shell');
  await expect(shell).toHaveAttribute('data-expanded', 'true');
  await expect(content).toHaveJSProperty('inert', true);
  await renameDialog.getByLabel('相册名称', { exact: true }).fill('Trip');
  await renameDialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(renameDialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  const source = page.locator('[data-slot="shell-surface"]');
  await expect(source).toHaveCSS('transform', 'none');
  const sourceHeight = (await source.boundingBox())!.height;
  await trigger.click();
  await page.getByRole('menuitem', { name: '删除', exact: true }).click();
  const deleteDialog = page.getByRole('dialog', { name: '删除', exact: true });
  await expect(deleteDialog).toHaveAttribute('data-morph-origin', 'shell');
  const panel = deleteDialog.locator('[data-shell-panel]');
  await expect(panel).toHaveCSS('transform', 'none');
  const panelHeight = (await panel.boundingBox())!.height;
  const closing = await sampleSurfaceMorph(
    page,
    () => deleteDialog.getByRole('button', { name: '删除', exact: true }).click(),
    {
      surfaceSelector: '[data-slot="shell-surface"]',
      panelSelector: '[data-shell-panel]',
      contentSelector: '[data-slot="shell-content"]',
    },
  );
  expect(
    closing.some(
      (frame) => frame.panelHeight > sourceHeight + 5 && frame.panelHeight < panelHeight - 5,
    ),
  ).toBe(true);
  await expect(page.getByRole('link', { name: /Weekend/ })).toHaveCount(0);
  await expect(shell).toHaveAttribute('data-expanded', 'false');
  await expect(content).toHaveJSProperty('inert', false);
});

async function sampleViewer(page: Page, action: () => Promise<unknown>) {
  const samples = page.evaluate(async () => {
    const frames: {
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
      clip: string;
      layers: number;
    }[] = [];
    const start = performance.now();
    while (performance.now() - start < 750) {
      const layers = document.querySelectorAll('[data-viewer-image]');
      const layer = layers.item(layers.length - 1);
      const image = layer?.querySelector('img');
      if (image) {
        const bounds = image.getBoundingClientRect();
        frames.push({
          id: layer.getAttribute('data-viewer-image') ?? '',
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
          clip: getComputedStyle(layer).clipPath,
          layers: layers.length,
        });
      }
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    return frames;
  });
  await action();
  return samples;
}

singleDensityTest(
  'morphs from a decoded thumbnail, upgrades resolution and closes to the current photo',
  async ({ page }, testInfo) => {
    await mockApi(page, 12, [2, 0.6, 1.5]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/thumbnails?type=lg*', async (route) => {
      await gate;
      await route.fallback();
    });

    try {
      await page.goto('/photos');
      const source = page.locator('[data-photo-id="p0000001"]');
      await expect
        .poll(() =>
          source
            .locator('img')
            .evaluate(
              (image: HTMLImageElement) =>
                image.complete && image.naturalWidth > 0 && getComputedStyle(image).opacity === '1',
            ),
        )
        .toBe(true);
      const thumbnailWidth = await source
        .locator('img')
        .evaluate((image: HTMLImageElement) => image.naturalWidth);
      const sourceBounds = await source.boundingBox();
      const opening = await sampleViewer(page, () =>
        source.getByRole('button', { name: /^照片 p/ }).click(),
      );
      const dialog = page.getByRole('dialog');
      const frame = dialog.locator('[data-viewer-image="p0000001"]');
      await expect(frame).toHaveAttribute('data-resolution', 'md');
      const full = await frame.locator('img').first().boundingBox();
      expect(sourceBounds).not.toBeNull();
      expect(full).not.toBeNull();
      expect(
        opening.some(({ width }) => width > sourceBounds!.width + 5 && width < full!.width - 5),
      ).toBe(true);
      expect(opening.every(({ width, height }) => Math.abs(width / height - 2) < 0.01)).toBe(true);
      expect(opening[0].width).toBeLessThan(full!.width * 0.7);

      release();
      await expect(frame).toHaveAttribute('data-resolution', 'lg');
      const large = frame.locator('img[src*="type=lg"]');
      await expect
        .poll(() => large.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBe(thumbnailWidth * 4);
      const upgraded = await large.boundingBox();
      expect(upgraded!.width).toBeCloseTo(full!.width, 0);
      expect(upgraded!.height).toBeCloseTo(full!.height, 0);
      await page.screenshot({ path: testInfo.outputPath('viewer-large.png') });

      await page.keyboard.press('ArrowRight');
      const current = dialog.locator('[data-viewer-image="p0000002"]');
      await expect(current).toHaveAttribute('data-resolution', 'lg');
      await expect(dialog.locator('[data-viewer-image]')).toHaveCount(1);
      await page.screenshot({ path: testInfo.outputPath('viewer-portrait.png') });
      const destination = page.locator('[data-photo-id="p0000002"]');
      const destinationBounds = await destination.boundingBox();
      const closing = await sampleViewer(page, () =>
        dialog.getByRole('button', { name: '返回', exact: true }).click(),
      );
      await expect(dialog).toHaveCount(0);
      expect(
        closing.some(({ height }) => height > destinationBounds!.height + 5 && height < 650),
      ).toBe(true);
      const last = closing.at(-1)!;
      expect(Math.abs(last.x - destinationBounds!.x)).toBeLessThan(3);
      expect(Math.abs(last.y - destinationBounds!.y)).toBeLessThan(3);
      expect(Math.abs(last.height - destinationBounds!.height)).toBeLessThan(3);
      await expect(destination.getByRole('button', { name: /^照片 p/ })).toBeFocused();
      await expect(destination).not.toHaveClass(/opacity-0/);
    } finally {
      release();
    }
  },
);

test('retains the current image on slow or failed navigation and ignores stale decodes', async ({
  page,
}) => {
  await mockApi(page, 6);
  let releaseNext!: () => void;
  let releaseStale!: () => void;
  const nextGate = new Promise<void>((resolve) => {
    releaseNext = resolve;
  });
  const staleGate = new Promise<void>((resolve) => {
    releaseStale = resolve;
  });
  let fail = true;
  await page.route('**/photos/p0000002/thumbnails?type=lg*', async (route) => {
    await nextGate;
    if (fail) {
      await route.fulfill({ status: 503, body: 'temporarily unavailable' });
    } else {
      await route.fallback();
    }
  });
  await page.route('**/photos/p0000003/thumbnails?type=lg*', async (route) => {
    await staleGate;
    await route.fallback();
  });

  try {
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000002/);
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute(
      'data-viewer-image',
      'p0000001',
    );
    await expect(dialog.getByText('加载中…')).toBeVisible();
    await expect(dialog.getByRole('button', { name: '删除', exact: true })).toBeDisabled();
    releaseNext();
    const error = dialog.getByRole('alert').filter({ hasText: '图片加载失败' });
    await expect(error).toBeVisible();
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute(
      'data-viewer-image',
      'p0000001',
    );
    fail = false;
    await error.getByRole('button', { name: '重试' }).click();
    await expect(dialog.locator('[data-viewer-image="p0000002"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    const samples = await sampleViewer(page, async () => {
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
    });
    await expect(page).toHaveURL(/photo=p0000004/);
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute(
      'data-viewer-image',
      'p0000004',
    );
    expect(Math.max(...samples.map(({ layers }) => layers))).toBeLessThanOrEqual(2);
    releaseStale();
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute(
      'data-viewer-image',
      'p0000004',
    );
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await page.goForward();
    await expect(dialog.locator('[data-viewer-image="p0000004"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.reload();
    await expect(dialog.locator('[data-viewer-image="p0000004"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  } finally {
    releaseNext();
    releaseStale();
  }
});

test('viewer actions wait for the first frame without blocking back navigation', async ({
  page,
}) => {
  await mockApi(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/photos/p0000001/thumbnails?type=lg*', async (route) => {
    await pending;
    await route.fallback();
  });
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const toolbar = viewer.locator('[data-slot="action-toolbar"]');
  try {
    await page.goto('/photos?photo=p0000001');
    await expect(viewer.locator('[data-slot="viewer-loading"]')).toBeVisible();
    await expect(toolbar.getByRole('button', { name: '删除' })).toBeDisabled();
    await expect(toolbar.locator('button:enabled')).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: '返回' })).toBeEnabled();
    await viewer.press('d');
    await expect(page.getByRole('dialog', { name: '删除' })).toHaveCount(0);
  } finally {
    release();
  }
  await expect(toolbar.getByRole('button', { name: '删除' })).toBeEnabled();
});

test('handles direct-link decode failures, missing close targets and narrow viewports', async ({
  page,
}) => {
  await mockApi(page);
  const broken = '**/photos/p0000001/thumbnails?type=lg*';
  await page.route(broken, (route) =>
    route.fulfill({ contentType: 'image/jpeg', body: 'not an image' }),
  );
  await page.goto('/photos?photo=p0000001');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert').filter({ hasText: '图片加载失败' })).toBeVisible();
  await expect(dialog.locator('[data-viewer-image]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.unroute(broken);

  await page.getByRole('button', { name: '照片 p0000002', exact: true }).click();
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await dialog.getByRole('button', { name: '删除', exact: true }).click();
  await page
    .getByRole('dialog', { name: '删除', exact: true })
    .getByRole('button', { name: '删除', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-photo-id="p0000002"]')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/photos?photo=p0000001');
  const image = dialog.locator('[data-viewer-image]');
  await expect(image).toHaveAttribute('data-resolution', 'lg');
  await expect
    .poll(async () => {
      const bounds = await image.boundingBox();
      return (
        !!bounds &&
        bounds.x >= -1 &&
        bounds.y >= -1 &&
        bounds.x + bounds.width <= 391 &&
        bounds.y + bounds.height <= 845
      );
    })
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('reverses an interrupted close and does not dismiss twice before history updates', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/albums');
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await page.evaluate(() => {
    const viewer = document.querySelector('[role="dialog"]')!;
    viewer.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    viewer.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await expect(page).toHaveURL(/\/photos$/);
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await page.goBack();
  await expect(page).toHaveURL(/\/photos$/);
  await expect(dialog).toHaveCount(1);
  await page.goForward();
  await expect(page).toHaveURL(/photo=p0000001/);
  await expect
    .poll(async () => (await dialog.locator('[data-viewer-image]').boundingBox())?.width ?? 0)
    .toBeGreaterThan(1000);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/photos$/);
  await expect(dialog).toHaveCount(0);
});

test('preserves image proportions across all layouts and handles offscreen and reduced-motion closes', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await mockApi(page, 60, [2, 0.6, 1]);
  await page.goto('/photos');
  for (const layout of ['适应', '方形', '等高', '分栏', '瀑布流']) {
    await page.getByRole('button', { name: '照片布局' }).click();
    const picker = page.getByRole('dialog', { name: '照片布局' });
    await picker.getByRole('button', { name: layout, exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    const source = page.locator('[data-photo-id="p0000002"]');
    await expect
      .poll(() =>
        source
          .locator('img')
          .evaluate(
            (image: HTMLImageElement) =>
              image.complete && image.naturalWidth > 0 && getComputedStyle(image).opacity === '1',
          ),
      )
      .toBe(true);
    if (layout === '方形') await expect(source.locator('img')).toHaveCSS('object-fit', 'cover');
    const samples = await sampleViewer(page, () =>
      source.getByRole('button', { name: /^照片 p/ }).click(),
    );
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
    expect(samples.length).toBeGreaterThan(10);
    expect(samples.every(({ width, height }) => Math.abs(width / height - 0.6) < 0.01)).toBe(true);
    if (layout === '方形') {
      expect(
        samples.some(({ clip }) => Number.parseFloat(clip.slice('inset('.length)) > 1),
        samples.map(({ clip }) => clip).join('; '),
      ).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }

  await loadAllPhotoPages(page, 60);
  const last = page.locator('[data-photo-id="p0000060"]');
  await last.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      last
        .locator('img')
        .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
    )
    .toBe(true);
  await last.getByRole('button', { name: /^照片 p/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const returned = await last.boundingBox();
  expect(returned!.y).toBeGreaterThanOrEqual(0);
  expect(returned!.y + returned!.height).toBeLessThanOrEqual(721);
  await expect(last.getByRole('button', { name: /^照片 p/ })).toBeFocused();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await last.getByRole('button', { name: /^照片 p/ }).click();
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('settings sidebar collapses to accessible icons and stays collapsed across categories', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/settings');
  const navigation = page.getByRole('navigation', { name: '设置分类', exact: true });
  const preferences = navigation.getByRole('link', { name: '界面与偏好', exact: true });
  const sources = navigation.getByRole('link', { name: '内容源', exact: true });
  const content = page.getByRole('region', { name: '界面与偏好', exact: true });
  await expect(preferences).toHaveAttribute('aria-current', 'page');
  const expandedBounds = await content.boundingBox();
  const collapse = page.getByRole('button', { name: '收起设置侧栏', exact: true });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  const expand = page.getByRole('button', { name: '展开设置侧栏', exact: true });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  expect((await content.boundingBox())!.x).toBeLessThan(expandedBounds!.x);
  await expect(navigation.getByRole('link')).toHaveCount(6);
  await expect(sources).toHaveAccessibleName('内容源');
  await sources.focus();
  await expect(page.getByRole('tooltip', { name: '内容源', exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/settings\/sources$/);
  await expect(sources).toHaveAttribute('aria-current', 'page');
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(
    page.getByRole('list', { name: '已配置的内容源' }).getByText('/photos', { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('settings-collapsed.png'),
    animations: 'disabled',
  });
  await navigation.getByRole('link', { name: '任务中心', exact: true }).click();
  await expect(page.locator('[data-task-type]')).toHaveCount(4);
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await preferences.click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await expand.click();
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await expect(preferences).toContainText('界面与偏好');
  await expect(page.getByRole('link', { name: '返回', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
  await page.setViewportSize({ width: 639, height: 800 });
  await expect(navigation).toHaveCount(0);
  await expect(page.getByRole('link', { name: '返回', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 640, height: 800 });
  await expect(navigation).toBeVisible();
  await expect(collapse).toBeVisible();
  await expect(page.getByRole('link', { name: '返回', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
});

for (const width of [375, 320]) {
  test(`settings use category and detail pages on ${width}px mobile screens`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 812 });
    await mockApi(page);
    await page.goto('/settings');
    const navigation = page.getByRole('navigation', { name: '设置分类', exact: true });
    await expect(navigation.getByRole('link')).toHaveCount(6);
    await expect(page.getByRole('combobox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '收起设置侧栏', exact: true })).toHaveCount(0);
    await expect(navigation.locator('[aria-current]')).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('settings-index.png'),
      animations: 'disabled',
    });
    await navigation.getByRole('link', { name: '内容源', exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/sources$/);
    await expect(navigation).toHaveCount(0);
    await expect(
      page.getByRole('list', { name: '已配置的内容源' }).getByText('/photos', { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('list', { name: '已配置的内容源' }).getByText('/photos', { exact: true }),
    ).toBeVisible();
    await expect(navigation).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({
      path: testInfo.outputPath('settings-sources.png'),
      animations: 'disabled',
    });
    await page.getByRole('link', { name: '返回', exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await navigation.getByRole('link', { name: '任务中心', exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/tasks$/);
    await expect(navigation).toHaveCount(0);
    await page.getByRole('button', { name: '索引照片', exact: true }).click();
    await expect(page.getByRole('heading', { name: '暂无任务记录', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.getByRole('link', { name: '返回', exact: true }).click();
    await navigation.getByRole('link', { name: '界面与偏好', exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/appearance$/);
    await expect(navigation).toHaveCount(0);
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: '深色', exact: true }).click();
    await page.getByRole('radio', { name: '纯色', exact: true }).check();
    await page.screenshot({
      path: testInfo.outputPath('settings-preferences.png'),
      animations: 'disabled',
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.goBack();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(navigation).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('radio', { name: '纯色', exact: true })).toBeChecked();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(navigation).toBeVisible();
    await expect(navigation.getByRole('link', { name: '界面与偏好', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
}

for (const width of [1280, 375]) {
  test(`settings overview shows totals, zero counts, and recoverable errors at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 812 });
    await mockApi(page);
    let totals = { photos: 1234, albums: 125 };
    let failed = false;
    const listQueries: URL[] = [];
    for (const resource of ['photos', 'albums'] as const) {
      await page.route(`**/api/v1/${resource}?**`, (route) => {
        const url = new URL(route.request().url());
        listQueries.push(url);
        if (failed && resource === 'photos') {
          return route.fulfill({
            status: 400,
            json: { error: { code: 'UNAVAILABLE', message: 'Counts unavailable' } },
          });
        }
        return route.fulfill({
          json: {
            total: totals[resource],
            skip: Number(url.searchParams.get('skip')),
            take: Number(url.searchParams.get('take')),
            groups:
              totals[resource] === 0
                ? []
                : resource === 'photos'
                  ? [{ title: '', photos: [photo(1)] }]
                  : [
                      {
                        title: '',
                        albums: [
                          {
                            albumId: 'album001',
                            ...albumDefaults,
                            title: 'Weekend',
                            coverId: null,
                            pinned: false,
                            createdAt: date,
                            photosCount: 1,
                            cover: null,
                          },
                        ],
                      },
                    ],
          },
        });
      });
    }
    await page.goto('/settings');
    const navigation = page.getByRole('navigation', { name: '设置分类', exact: true });
    await expect(navigation.getByRole('region', { name: '资料库' }).getByRole('link')).toHaveText([
      '内容源',
      '任务中心',
      '人物识别',
      '标签管理',
      '仪表板',
    ]);
    await navigation.getByRole('link', { name: '仪表板', exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/overview$/);
    const photos = page.locator('[data-slot="card"]').filter({
      has: page.getByRole('heading', { name: '照片', exact: true }),
    });
    const albums = page.locator('[data-slot="card"]').filter({
      has: page.getByRole('heading', { name: '相册', exact: true }),
    });
    await expect(photos.getByText('1,234', { exact: true })).toBeVisible();
    await expect(albums.getByText('125', { exact: true })).toBeVisible();
    expect(new Set(listQueries.map((url) => url.pathname))).toEqual(
      new Set(['/api/v1/photos', '/api/v1/albums']),
    );
    for (const url of listQueries) {
      expect(url.searchParams.get('take')).toBe('1');
      expect(url.searchParams.get('skip')).toBe('0');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.screenshot({
      path: testInfo.outputPath('settings-overview.png'),
      animations: 'disabled',
    });

    totals = { photos: 0, albums: 0 };
    await page.reload();
    await expect(photos.getByText('0', { exact: true })).toBeVisible();
    await expect(albums.getByText('0', { exact: true })).toBeVisible();
    failed = true;
    await page.reload();
    await expect(photos.getByRole('alert')).toContainText('服务暂时不可用');
    await expect(photos.getByText('0', { exact: true })).toHaveCount(0);
    await expect(albums.getByText('0', { exact: true })).toBeVisible();
    failed = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(photos.getByText('0', { exact: true })).toBeVisible();
    await expect(photos.getByRole('alert')).toHaveCount(0);
  });
}

test('manages content sources with bounded browsing, individual scans and removal to an empty list', async ({
  page,
}) => {
  await mockApi(page, 2, undefined, ['/photos/2025']);
  const deletions: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'DELETE') deletions.push(request.url());
  });
  await page.goto('/settings/sources');
  const add = page.getByRole('button', { name: '新增内容源', exact: true });
  const sources = page.getByRole('list', { name: '已配置的内容源', exact: true });
  await add.focus();
  await page.keyboard.press('Enter');
  const picker = page.getByRole('dialog', { name: '新增内容源', exact: true });
  await expect(picker.getByRole('button', { name: '添加此目录', exact: true })).toBeDisabled();
  await picker.getByRole('button', { name: '/photos', exact: true }).click();
  await picker.getByRole('button', { name: '2025', exact: true }).click();
  await expect(picker.getByRole('button', { name: '已添加', exact: true })).toBeDisabled();
  await picker.getByRole('button', { name: '上一级目录', exact: true }).click();
  await picker.getByRole('button', { name: 'school', exact: true }).click();
  await expect(picker.getByText('/photos/school', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: '上一级目录', exact: true }).click();
  await expect(picker.getByText('/photos', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: 'school', exact: true }).click();
  const saved = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/content-sources'),
  );
  await picker.getByRole('button', { name: '添加此目录', exact: true }).click();
  expect((await saved).postDataJSON()).toEqual({
    sourceVersions: [version(1)],
    sources: [{ ...newSource('/photos/2025'), ...version(1) }, newSource('/photos/school')],
  });
  await expect(picker).toHaveCount(0);
  await expect(add).toBeFocused();
  await page.reload();
  await expect(sources.getByText('/photos/school', { exact: true })).toBeVisible();
  const scan = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/photos/scan'),
  );
  const school = page.getByRole('button', { name: '扫描内容源「/photos/school」', exact: true });
  const all = page.getByRole('button', { name: '扫描全部内容源', exact: true });
  let releaseScan!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseScan = resolve;
  });
  await page.route(
    '**/api/v1/photos/scan',
    async (route) => {
      await gate;
      await route.fallback();
    },
    { times: 1 },
  );
  try {
    await school.click();
    expect((await scan).postDataJSON()).toEqual({ photoDirs: ['/photos/school'] });
    await expect(school.locator('[data-slot="spinner"]')).toBeVisible();
    await expect(all).toBeDisabled();
    await expect(all.locator('[data-slot="spinner"]')).toHaveCount(0);
    await expect(sources.locator('[aria-busy="true"]')).toHaveCount(1);
  } finally {
    releaseScan();
  }
  await expect(all).toBeEnabled();
  await page.getByRole('link', { name: '任务中心', exact: true }).click();
  await page.getByRole('button', { name: '索引照片', exact: true }).click();
  await expect(page.getByRole('link', { name: /索引照片 · task0001 · 已完成/ })).toBeVisible();
  await page.getByRole('link', { name: '内容源', exact: true }).click();
  const scanAll = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/photos/scan'),
  );
  await page.getByRole('button', { name: '扫描全部内容源', exact: true }).click();
  expect((await scanAll).postData()).toBeNull();
  await page.getByRole('button', { name: '移除内容源「/photos/2025」', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: '移除内容源', exact: true });
  await expect(confirm).toContainText('不会删除原始文件');
  await confirm.getByRole('button', { name: '取消', exact: true }).click();
  await expect(sources.getByText('/photos/2025', { exact: true })).toBeVisible();
  for (const [path, remaining] of [
    ['/photos/2025', ['/photos/school']],
    ['/photos/school', []],
  ] as const) {
    await page.getByRole('button', { name: `移除内容源「${path}」`, exact: true }).click();
    const saved = page.waitForRequest(
      (request) => request.method() === 'PUT' && request.url().endsWith('/content-sources'),
    );
    await confirm.getByRole('button', { name: '移除内容源', exact: true }).click();
    expect((await saved).postDataJSON()).toEqual({
      sourceVersions: remaining.length ? [version(1, 2), version(2)] : [version(2, 2)],
      sources: remaining.map((path) => ({ ...newSource(path), ...version(2) })),
    });
    await expect(confirm).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { name: '暂无内容源', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '扫描全部内容源', exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('heading', { name: '暂无内容源', exact: true })).toBeVisible();
  expect(deletions).toEqual([]);
});

test('content source edits use canonical revisions, bounded exclusions and manual scans only', async ({
  page,
}) => {
  await mockApi(page);
  const writes: unknown[] = [];
  const work: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') work.push(request.url());
    if (request.method() === 'PUT' && request.url().endsWith('/content-sources'))
      writes.push(request.postDataJSON());
  });
  await page.goto('/settings/sources');
  await expect(page.getByText('尚未扫描')).toBeVisible();
  const toggle = page.getByRole('switch', { name: '启用内容源「/photos」' });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole('button', { name: '扫描内容源「/photos」' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '扫描全部内容源' })).toBeDisabled();
  const ignored = page.getByText('school/trip', { exact: true });
  await expect(ignored).toHaveCount(0);
  const add = page.getByRole('button', { name: '为「/photos」添加忽略子目录' });
  await add.click();
  const dialog = page.getByRole('dialog', { name: '添加忽略子目录' });
  const ignore = dialog.getByRole('button', { name: '忽略此目录' });
  await expect(ignore).toBeDisabled();
  await expect(dialog.getByRole('button', { name: '上一级目录' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'school' }).click();
  await dialog.getByRole('button', { name: 'trip' }).click();
  await ignore.click();
  await expect(dialog).toHaveCount(0);
  const excluded = { path: '/photos', enabled: false, exclusions: ['school/trip'] };
  expect(writes[1]).toEqual({
    sourceVersions: [version(1, 2)],
    sources: [{ ...excluded, ...version(1, 2) }],
  });
  await add.click();
  await dialog.getByRole('button', { name: 'school' }).click();
  await expect(ignore).toBeDisabled();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(ignored).toHaveCSS('text-decoration-line', 'line-through');
  await ignored.hover();
  await page.getByRole('button', { name: '取消忽略「school/trip」' }).click();
  await expect(ignored).toHaveCount(0);
  await expect(add).toBeVisible();
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(writes[3]).toEqual({
    sourceVersions: [version(1, 4)],
    sources: [{ ...newSource('/photos'), ...version(1, 4) }],
  });
  expect(work).toEqual([]);
});

test('content source paths fit the exclusion list and both pickers on narrow screens', async ({
  page,
}) => {
  const root = `/${'photos'.repeat(15)}`;
  const name = 'long-directory-'.repeat(10);
  await mockApi(page, 2, undefined, [root]);
  await page.route('**/api/v1/storage/roots', (route) =>
    route.fulfill({ json: { roots: [{ path: root }] } }),
  );
  await page.route('**/api/v1/storage/directories?**', (route) => {
    const path = new URL(route.request().url()).searchParams.get('path');
    return route.fulfill({
      json: {
        path,
        parent: path === root ? null : root,
        directories: path === root ? [{ name, path: `${root}/${name}` }] : [],
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/settings/sources');
  const dialog = page.getByRole('dialog');
  const checkPathInset = async () => {
    const icon = await dialog
      .getByRole('button', { name: /存储根目录|内容源根目录/ })
      .locator('svg')
      .boundingBox();
    const left = await dialog.locator('p[aria-live="polite"]').evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().left;
    });
    expect(Math.abs(left - icon!.x)).toBeLessThanOrEqual(1);
  };
  const fits = async (container: Locator) => {
    await expect
      .poll(() =>
        container.evaluate((node) =>
          [
            node,
            ...node.querySelectorAll(
              'p, span:not(.sr-only), ul, li, button, [data-slot="toolbar-panel-body"]',
            ),
          ]
            .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
            .map((el) => [el.tagName, el.className, el.clientWidth, el.scrollWidth]),
        ),
      )
      .toEqual([]);
  };
  await page.getByRole('button', { name: '新增内容源', exact: true }).click();
  await dialog.getByRole('button', { name: root, exact: true }).click();
  await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
  await checkPathInset();
  await fits(dialog);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: `为「${root}」添加忽略子目录` }).click();
  await dialog.getByRole('button', { name, exact: true }).click();
  await expect(dialog.getByText(`${root}/${name}`, { exact: true })).toBeVisible();
  await checkPathInset();
  await fits(dialog);
  await dialog.getByRole('button', { name: '忽略此目录' }).click();
  const sources = page.getByRole('list', { name: '已配置的内容源' });
  await expect(sources.getByText(name, { exact: true })).toBeVisible();
  await fits(sources);
  await expect(sources.getByRole('button', { name: `取消忽略「${name}」` })).toBeInViewport();
});

test('content source conflict reloads concurrent additions', async ({ page }) => {
  await mockApi(page);
  let stale = false;
  await page.route('**/api/v1/content-sources', (route) => {
    if (route.request().method() === 'PUT') {
      stale = true;
      return route.fulfill({
        status: 409,
        json: { error: { code: 'CONFLICT', message: 'Changed' } },
      });
    }
    if (!stale) return route.fallback();
    return route.fulfill({
      json: {
        sources: [savedSource('/photos', 1), { ...savedSource('/other', 2), lastScannedAt: date }],
      },
    });
  });
  await page.goto('/settings/sources');
  await page.getByRole('switch').click();
  await expect(page.getByText('/other', { exact: true })).toBeVisible();
  await expect(page.getByText(/上次成功扫描/)).toBeVisible();
  const timestamp = page.locator(`time[datetime="${date}"]`);
  await timestamp.click();
  await expect(page.getByRole('tooltip')).toContainText(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d GMT[+-]/);
  await expect(page.getByRole('switch').first()).toBeChecked();
});

test('removing a source invalidates the photo index and exposes retryable cleanup warnings', async ({
  page,
}) => {
  await mockApi(page, 1);
  let removed = false;
  let cleanupPending = 1;
  let writes = 0;
  await page.route('**/api/v1/content-sources', async (route) => {
    if (route.request().method() === 'PUT') {
      writes++;
      if (writes === 2) return route.fulfill({ status: 503, json: {} });
      removed = true;
      return route.fulfill({ json: { sources: [], cleanupPending } });
    }
    return route.fulfill({ json: { sources: removed ? [] : [savedSource('/photos', 1)] } });
  });
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      json: {
        groups: removed ? [] : [{ title: '', photos: [photo(1)] }],
        total: removed ? 0 : 1,
        skip: 0,
        take: 10,
      },
    }),
  );
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  await page.goto('/settings/sources');
  await page.getByRole('button', { name: '移除内容源「/photos」', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '移除内容源', exact: true });
  await expect(dialog).toContainText('不会删除原始文件');
  await dialog.getByRole('button', { name: '移除内容源', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const warning = page.getByRole('alert').filter({ hasText: '资源未能回收' });
  await expect(warning).toBeVisible();
  await expect(warning).toHaveAttribute('data-variant', 'warning');
  await expect(page.getByRole('heading', { name: '暂无内容源', exact: true })).toBeVisible();
  await warning.getByRole('button', { name: '重试', exact: true }).click();
  await expect(warning).toContainText('服务暂时不可用');
  cleanupPending = 0;
  await warning.getByRole('button', { name: '重试', exact: true }).click();
  await expect(warning).toHaveCount(0);
  expect(writes).toBe(3);
  await page.getByRole('link', { name: '照片', exact: true }).click();
  await expect(page.getByRole('heading', { name: '还没有照片', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toHaveCount(0);
});

test('content source children remain browsable but cannot be added beneath an existing parent', async ({
  page,
}) => {
  await mockApi(page);
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT') writes.push(request.url());
  });
  await page.goto('/settings/sources');
  await page.getByRole('button', { name: '新增内容源', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '新增内容源', exact: true });
  await picker.getByRole('button', { name: '/photos', exact: true }).click();
  await expect(picker.getByRole('button', { name: '已添加', exact: true })).toBeDisabled();
  await picker.getByRole('button', { name: 'school', exact: true }).click();
  await expect(picker.getByRole('button', { name: '已被覆盖', exact: true })).toBeDisabled();
  await expect(picker.getByRole('status').filter({ hasText: '此目录已被内容源' })).toContainText(
    '此目录已被内容源「/photos」覆盖',
  );
  await picker.getByRole('button', { name: 'trip', exact: true }).click();
  await expect(picker.getByText('/photos/school/trip', { exact: true })).toBeVisible();
  await expect(picker.getByRole('button', { name: '已被覆盖', exact: true })).toBeDisabled();
  await expect(picker.getByRole('status').filter({ hasText: '此目录已被内容源' })).toContainText(
    '/photos',
  );
  expect(writes).toEqual([]);
});

test('content source parent replacement is confirmed, atomic and retryable even at the source limit', async ({
  page,
}) => {
  const children = Array.from({ length: 99 }, (_, index) => `/photos/album-${index}`);
  await mockApi(page, 2, undefined, [...children, '/family & friends']);
  let saveFails = true;
  const writes: unknown[] = [];
  await page.route('**/api/v1/content-sources', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    writes.push(route.request().postDataJSON());
    if (!saveFails) return route.fallback();
    return route.fulfill({
      status: 503,
      json: { error: { code: 'UNAVAILABLE', message: 'Save unavailable' } },
    });
  });
  await page.goto('/settings/sources');
  const sources = page.getByRole('list', { name: '已配置的内容源', exact: true });
  await expect(sources.getByRole('listitem')).toHaveCount(100);
  await page.getByRole('button', { name: '新增内容源', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '新增内容源', exact: true });
  await picker.getByRole('button', { name: '/photos', exact: true }).click();
  await picker.getByRole('button', { name: '添加此目录', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: '替换子内容源', exact: true });
  await expect(confirm).toHaveAccessibleDescription(
    '将添加父目录「/photos」，并移除以下子内容源及其设置。没有其他来源的照片将从图库中移除，不会删除原始文件。是否继续？',
  );
  const childPaths = confirm
    .getByRole('list', { name: '将被替换的子内容源', exact: true })
    .getByRole('listitem');
  await expect(childPaths).toHaveText(children);
  await expect(childPaths.first().locator('span')).toHaveText('/photos/');
  await expect(confirm.getByText('/photos', { exact: true })).toHaveCount(0);
  await expect(confirm.getByText('/family & friends', { exact: true })).toHaveCount(0);
  await confirm.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(picker.getByRole('button', { name: '添加此目录', exact: true })).toBeFocused();
  expect(writes).toEqual([]);
  await picker.getByRole('button', { name: '添加此目录', exact: true }).click();
  await confirm.getByRole('button', { name: '替换子内容源', exact: true }).click();
  await expect(confirm.getByRole('alert')).toContainText('服务暂时不可用');
  const replacement = {
    sourceVersions: Array.from({ length: 100 }, (_, index) => version(index + 1)),
    sources: [{ ...newSource('/family & friends'), ...version(100) }, newSource('/photos')],
  };
  expect(writes).toEqual([replacement]);
  await expect(
    page
      .getByRole('list', { name: '已配置的内容源', includeHidden: true })
      .getByRole('listitem', { includeHidden: true }),
  ).toHaveCount(100);
  await confirm.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(picker.getByRole('button', { name: '添加此目录', exact: true })).toBeFocused();
  await expect(picker.getByText('/photos', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: '添加此目录', exact: true }).click();
  await expect(confirm.getByRole('alert')).toHaveCount(0);
  saveFails = false;
  await confirm.getByRole('button', { name: '替换子内容源', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(picker).toHaveCount(0);
  await expect(page.locator('[data-slot="shell-bar"]')).toHaveAttribute('data-expanded', 'false');
  await expect(page.getByRole('button', { name: '新增内容源', exact: true })).toBeFocused();
  expect(writes).toEqual([replacement, replacement]);
  await expect(sources.getByRole('listitem')).toHaveCount(2);
  await expect(sources.getByText('/photos', { exact: true })).toBeVisible();
  await expect(sources.getByText('/family & friends', { exact: true })).toBeVisible();
  await page.reload();
  await expect(sources.getByRole('listitem')).toHaveCount(2);
});

test('content source browsing and saving errors remain visible and retryable', async ({ page }) => {
  await mockApi(page);
  let directoryFails = true;
  let saveFails = true;
  let saves = 0;
  await page.route('**/api/v1/storage/directories?**', (route) => {
    if (!directoryFails) return route.fallback();
    return route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND', message: 'NAS directory unavailable' } },
    });
  });
  await page.route('**/api/v1/content-sources', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    saves += 1;
    if (!saveFails) return route.fallback();
    return route.fulfill({
      status: 503,
      json: { error: { code: 'STORAGE_UNAVAILABLE', message: 'NAS permission denied' } },
    });
  });
  await page.goto('/settings/sources');
  await page.getByRole('button', { name: '新增内容源', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '新增内容源', exact: true });
  await picker.getByRole('button', { name: '/family & friends', exact: true }).click();
  await expect(picker.getByRole('alert')).toContainText('此内容不存在或已被移除');
  await expect(picker.getByRole('button', { name: '添加此目录', exact: true })).toBeDisabled();
  directoryFails = false;
  await picker.getByRole('button', { name: '重试', exact: true }).click();
  await expect(picker.getByText('没有子目录', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: '添加此目录', exact: true }).click();
  await expect(picker.getByRole('alert')).toContainText('无法访问存储目录');
  expect(saves).toBe(1);
  await expect(
    page
      .getByRole('list', { name: '已配置的内容源', includeHidden: true })
      .getByRole('listitem', { includeHidden: true }),
  ).toHaveCount(1);
  saveFails = false;
  await picker.getByRole('button', { name: '添加此目录', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(
    page
      .getByRole('list', { name: '已配置的内容源' })
      .getByText('/family & friends', { exact: true }),
  ).toBeVisible();
  expect(saves).toBe(2);
});

for (const [theme, material, width] of [
  ['浅色', '磨砂玻璃', 1280],
  ['深色', '纯色', 320],
] as const) {
  test(`content source picker is accessible at ${width}px with ${theme} ${material}`, async ({
    page,
  }, testInfo) => {
    await mockApi(page, 2, undefined, ['/photos/2025', '/photos/school']);
    await page.setViewportSize({ width, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/settings/appearance');
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: theme, exact: true }).click();
    await page.getByRole('radio', { name: material, exact: true }).check();
    await page.goto('/settings/sources');
    const add = page.getByRole('button', { name: '新增内容源', exact: true });
    await add.click();
    const picker = page.getByRole('dialog', { name: '新增内容源', exact: true });
    await picker.getByRole('button', { name: '/photos', exact: true }).click();
    await expect(picker.getByRole('button', { name: '添加此目录', exact: true })).toBeEnabled();
    await picker.getByRole('button', { name: '添加此目录', exact: true }).click();
    const replacement = page.getByRole('dialog', { name: '替换子内容源', exact: true });
    await expect(replacement.getByRole('listitem')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const box = await replacement.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: testInfo.outputPath('content-source-picker.png'),
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await expect(replacement).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '添加此目录', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(add).toBeFocused();
  });
}

test('adds a content source, polls a scan, and persists bilingual theme settings', async ({
  page,
}, testInfo) => {
  await mockApi(page, 2, undefined, []);
  await page.goto('/settings');
  await page.getByRole('link', { name: '内容源', exact: true }).click();
  await page.getByRole('button', { name: '新增内容源', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '新增内容源', exact: true });
  await picker.getByRole('button', { name: '/photos', exact: true }).click();
  await picker.getByRole('button', { name: 'school', exact: true }).click();
  const saved = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/content-sources'),
  );
  await picker.getByRole('button', { name: '添加此目录', exact: true }).click();
  expect((await saved).postDataJSON()).toEqual({
    sourceVersions: [],
    sources: [newSource('/photos/school')],
  });
  await expect(picker).toHaveCount(0);
  await page.getByRole('button', { name: '扫描全部内容源', exact: true }).click();
  await page.getByRole('link', { name: '任务中心', exact: true }).click();
  await page.getByRole('button', { name: '索引照片', exact: true }).click();
  await expect(page.getByRole('link', { name: /索引照片 · task0001 · 已完成/ })).toBeVisible();
  await page.getByRole('link', { name: '界面与偏好', exact: true }).click();
  await page.getByRole('combobox', { name: '主题', exact: true }).click();
  await page.getByRole('option', { name: '深色', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('combobox', { name: '语言', exact: true }).click();
  await page.getByRole('option', { name: 'English', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('link', { name: 'Task center', exact: true }).click();
  await page.getByRole('button', { name: 'Index photos', exact: true }).click();
  await expect(
    page.getByRole('link', { name: /Index photos · task0001 · Completed/ }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Albums', exact: true }).click();
  await page.getByRole('link', { name: 'Weekend 2 photos', exact: true }).click();
  await page.getByRole('button', { name: 'Select p0000001', exact: true }).click();
  await expect(page.getByText('Selected: 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove from album', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Remove from album', exact: true })
    .click();
  await page.getByRole('link', { name: 'Albums', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Weekend 1 photo', exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('albums-dark.png'), animations: 'disabled' });
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('combobox', { name: 'Language', exact: true }).click();
  await page.getByRole('option', { name: '简体中文', exact: true }).click();
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await page.getByRole('link', { name: '照片', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(3);
  await expect(page.locator('[data-slot="task-bar"]')).toHaveAttribute(
    'data-task-status',
    'completed',
  );
  await page.screenshot({ path: testInfo.outputPath('gallery-dark.png'), animations: 'disabled' });
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  await page.screenshot({ path: testInfo.outputPath('viewer-dark.png'), animations: 'disabled' });
});

test('caps and shrinks material cards without wrapping in narrow content', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/appearance');
  const cards = page.getByRole('group', { name: '材质', exact: true }).locator('label');
  await expect(cards).toHaveCount(2);

  for (const [width, cardWidth] of [
    [1024, 232],
    [1440, 232],
    [542, 232],
    [541, 231.5],
    [480, 201],
    [430, 176],
    [429, 175.5],
    [320, 121],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const [glass, solid] = await cards.evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y, width } = element.getBoundingClientRect();
        return { x, y, width };
      }),
    );
    expect(glass.width).toBe(cardWidth);
    expect(solid.width).toBe(cardWidth);
    expect(solid.y).toBe(glass.y);
    expect(solid.x).toBeGreaterThanOrEqual(glass.x + glass.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
});

test('previews and persists unified bar materials while keeping the header immersive', async ({
  page,
}, testInfo) => {
  await mockApi(page, 60);
  await page.goto('/settings/appearance');
  const materials = page.getByRole('group', { name: '材质', exact: true });
  const glass = materials.getByRole('radio', { name: '磨砂玻璃', exact: true });
  const solid = materials.getByRole('radio', { name: '纯色', exact: true });
  await expect(glass).toBeChecked();
  await expect(materials.locator('[data-material="glass"] .glass')).toHaveCSS(
    'backdrop-filter',
    'blur(24px)',
  );
  await expect(materials.locator('[data-material="solid"] .glass')).toHaveCSS(
    'backdrop-filter',
    'none',
  );
  await solid.check();
  await expect(page.locator('html')).toHaveAttribute('data-material', 'solid');
  await expect(materials.locator('[data-material="glass"] .glass')).toHaveCSS(
    'backdrop-filter',
    'blur(24px)',
  );
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await materials.screenshot({ path: testInfo.outputPath('material-previews.png') });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  await expect(solid).toBeChecked();
  await page.getByRole('combobox', { name: '主题', exact: true }).click();
  await page.getByRole('option', { name: '深色', exact: true }).click();
  await page.getByRole('link', { name: '照片', exact: true }).click();
  await loadAllPhotoPages(page, 60);
  await page.evaluate(() => window.scrollTo(0, 400));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const header = page.locator('header');
  await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(header).toHaveCSS('backdrop-filter', 'none');
  expect((await header.boundingBox())!.y).toBe(0);
  const surfaces = page.locator(
    '[data-slot="shell-surface"], header fieldset.glass, [data-slot="toolbar-surface"]',
  );
  await expect(surfaces).toHaveCount(3);
  const readSurfaces = () =>
    surfaces.evaluateAll((elements) =>
      elements.map((element) => {
        const style = getComputedStyle(element);
        return {
          background: style.backgroundColor,
          border: style.borderColor,
          backdrop: style.backdropFilter,
        };
      }),
    );
  const solidSurfaces = await readSurfaces();
  expect(new Set(solidSurfaces.map((surface) => JSON.stringify(surface))).size).toBe(1);
  expect(solidSurfaces[0].backdrop).toBe('none');
  expect(solidSurfaces[0].background).toBe(
    await page.locator('body').evaluate((element) => getComputedStyle(element).backgroundColor),
  );
  await page.screenshot({ path: testInfo.outputPath('solid-bars.png') });
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await solid.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(glass).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-material', 'glass');
  await page.getByRole('combobox', { name: '主题', exact: true }).click();
  await page.getByRole('option', { name: '浅色', exact: true }).click();
  await page.getByRole('link', { name: '照片', exact: true }).click();
  await expect(page.getByRole('img', { name: '照片 p0000001', exact: true })).toHaveCSS(
    'opacity',
    '1',
  );
  await page.evaluate(() => window.scrollTo(0, 400));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const glassSurfaces = await readSurfaces();
  expect(new Set(glassSurfaces.map((surface) => JSON.stringify(surface))).size).toBe(1);
  expect(glassSurfaces[0].backdrop).toBe('blur(24px)');
  await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(header).toHaveCSS('backdrop-filter', 'none');
  await page.screenshot({ path: testInfo.outputPath('glass-bars.png') });
});

test('applies the selected material to layout dialog and filter sidebar', async ({ page }) => {
  await mockApi(page);
  for (const [material, backdrop] of [
    ['磨砂玻璃', 'blur(24px)'],
    ['纯色', 'none'],
  ]) {
    await page.goto('/settings/appearance');
    await page.getByRole('radio', { name: material, exact: true }).check();
    await page.getByRole('link', { name: '照片', exact: true }).click();
    const expectedSurface = await page
      .locator('[data-slot="shell-surface"]')
      .evaluate((element) => {
        const style = getComputedStyle(element);
        return { background: style.backgroundColor, border: style.borderColor };
      });
    for (const label of ['照片布局', '排序和分组', '筛选照片']) {
      await page.getByRole('button', { name: label, exact: true }).click();
      const dialog = page.getByRole(label === '筛选照片' ? 'complementary' : 'dialog', {
        name: label,
        exact: true,
      });
      const surface = label === '筛选照片' ? dialog : dialog.locator('[data-toolbar-panel]');
      await expect(surface).toHaveCSS('transform', 'none');
      await expect(surface).toHaveCSS('backdrop-filter', backdrop);
      await expect(surface).toHaveCSS('background-color', expectedSurface.background);
      await expect(surface).toHaveCSS('border-color', expectedSurface.border);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('button', { name: label, exact: true })).toBeFocused();
    }
  }
});

for (const [material, label] of [
  ['glass', '磨砂玻璃'],
  ['solid', '纯色'],
] as const) {
  test(`shares ${material} material across albums, menus and viewer overlays`, async ({ page }) => {
    await mockApi(page);
    await page.goto('/settings/appearance');
    await page.getByRole('radio', { name: label, exact: true }).check();
    await expect(page.locator('html')).toHaveAttribute('data-material', material);
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: '深色', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    const navigation = page.getByRole('navigation', { name: '我的图库', exact: true });
    const expected = await page.locator('[data-slot="shell-surface"]').evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        border: style.borderColor,
        backdrop: style.backdropFilter,
      };
    });
    const expectMaterial = async (surface: Locator) => {
      await expect(surface).toHaveCSS('background-color', expected.background);
      await expect(surface).toHaveCSS('border-color', expected.border);
      await expect(surface).toHaveCSS('backdrop-filter', expected.backdrop);
    };
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await expectMaterial(page.getByRole('listbox'));
    await page.keyboard.press('Escape');
    await navigation.getByRole('link', { name: '相册', exact: true }).click();
    await page.getByRole('button', { name: '新建相册', exact: true }).click();
    await expectMaterial(page.getByRole('dialog').locator('[data-toolbar-panel]'));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const more = page.getByRole('button', { name: '更多操作', exact: true });
    await more.click();
    await expectMaterial(page.getByRole('menu'));
    await page.getByRole('menuitem', { name: '编辑相册', exact: true }).click();
    await expectMaterial(
      page.getByRole('dialog', { name: '编辑相册', exact: true }).locator('[data-shell-panel]'),
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await more.click();
    await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
    await expectMaterial(page.locator('span[aria-label="已置顶"]'));
    await navigation.getByRole('link', { name: '照片', exact: true }).click();
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await expect(viewer).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(viewer).toHaveCSS('backdrop-filter', 'none');
    await expectMaterial(viewer.locator('[data-slot="toolbar-surface"]'));
    await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
    await expectMaterial(viewer.getByRole('complementary', { name: '照片信息', exact: true }));
    await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
    const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
    await expectMaterial(picker.locator('[data-toolbar-panel]'));
    await picker.getByRole('button', { name: '新建相册', exact: true }).click();
    const nested = page.getByRole('dialog', { name: '新建相册', exact: true });
    await expectMaterial(nested.locator('[data-toolbar-panel]'));
    await expect(nested).toHaveCSS('opacity', '1');
    await expect(nested.getByLabel('相册名称')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(nested).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '新建相册', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: '加入相册', exact: true })).toBeFocused();
    await viewer.getByRole('button', { name: '隐藏信息', exact: true }).click();
    const next = viewer.getByRole('button', { name: '下一张', exact: true });
    const viewport = page.viewportSize()!;
    await page.mouse.move(viewport.width - 40, viewport.height / 2);
    await next.hover();
    const tooltip = page.locator('[data-slot="tooltip-content"]').filter({ hasText: '下一张' });
    await expectMaterial(tooltip);
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
  });

  test(`keeps the light app unchanged while the ${material} viewer and nested dialogs stay dark`, async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto('/settings/appearance');
    await page.getByRole('radio', { name: label, exact: true }).check();
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: '深色', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    const darkBackground = await page
      .locator('body')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    const themeColor = page.locator('head meta[name="theme-color"]');
    const colorScheme = page.locator('head meta[name="color-scheme"]');
    const darkThemeColor = await page
      .locator('html')
      .evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--background-dark').trim(),
      );
    const darkSurface = await page.locator('[data-slot="shell-surface"]').evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        color: style.color,
        border: style.borderColor,
        backdrop: style.backdropFilter,
      };
    });
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: '浅色', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/light/);
    const lightThemeColor = await page
      .locator('html')
      .evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--background-light').trim(),
      );
    await expect(themeColor).toHaveCount(1);
    await expect(themeColor).toHaveAttribute('content', lightThemeColor);
    await expect(colorScheme).toHaveCount(1);
    await expect(colorScheme).toHaveAttribute('content', 'light');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    const lightBackground = await page
      .locator('body')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.getByRole('link', { name: '照片', exact: true }).click();
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(viewer).toHaveCSS('color-scheme', 'dark');
    await expect(viewer).toHaveCSS('color', darkSurface.color);
    await expect(viewer.locator('[data-viewer-backdrop]')).toHaveCSS(
      'background-color',
      darkBackground,
    );
    const bars = viewer.locator('[data-slot="toolbar-surface"]');
    await expect(bars).toHaveCSS('background-color', darkSurface.background);
    await expect(bars).toHaveCSS('border-color', darkSurface.border);
    await expect(bars).toHaveCSS('backdrop-filter', darkSurface.backdrop);
    await expect(page.locator('html')).toHaveClass(/light/);
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await expect(themeColor).toHaveAttribute('content', darkThemeColor);
    await expect(colorScheme).toHaveAttribute('content', 'dark');
    await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
    const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
    await expect(picker).toHaveCSS('color-scheme', 'dark');
    await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS(
      'background-color',
      darkSurface.background,
    );
    await picker.getByRole('button', { name: '新建相册', exact: true }).click();
    const nested = page.getByRole('dialog', { name: '新建相册', exact: true });
    await expect(nested).toHaveCSS('color-scheme', 'dark');
    await expect(nested.locator('[data-toolbar-panel]')).toHaveCSS(
      'background-color',
      darkSurface.background,
    );
    await expect(nested.getByLabel('相册名称')).toHaveCSS('color-scheme', 'dark');
    await expect(nested).toHaveCSS('opacity', '1');
    await expect(nested.getByLabel('相册名称')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(nested).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '新建相册', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: '加入相册', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(page.locator('html')).toHaveClass(/light/);
    await expect(page.locator('body')).toHaveCSS('background-color', lightBackground);
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await expect(themeColor).toHaveAttribute('content', lightThemeColor);
    await expect(colorScheme).toHaveAttribute('content', 'light');
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');
  });
}

test('keeps browser hints dark through viewer exit and restores the latest system theme', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await mockApi(page);
  await page.goto('/photos');
  const root = page.locator('html');
  const themeColor = page.locator('head meta[name="theme-color"]');
  const colorScheme = page.locator('head meta[name="color-scheme"]');
  const expectBrowserTheme = async (mode: 'light' | 'dark') => {
    const color = await root.evaluate(
      (element, mode) => getComputedStyle(element).getPropertyValue(`--background-${mode}`).trim(),
      mode,
    );
    await expect(root).toHaveCSS('color-scheme', mode);
    await expect(themeColor).toHaveCount(1);
    await expect(themeColor).toHaveAttribute('content', color);
    await expect(colorScheme).toHaveCount(1);
    await expect(colorScheme).toHaveAttribute('content', mode);
    return color;
  };
  await expectBrowserTheme('light');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expectBrowserTheme('dark');
  await expect(root).toHaveClass(/light/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveClass(/dark/);
  await expectBrowserTheme('dark');
  await viewer.getByRole('button', { name: '返回', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  await expectBrowserTheme('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectBrowserTheme('light');
  await page.goto('/photos?photo=p0000001');
  const darkColor = await expectBrowserTheme('dark');
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  const closing = page.evaluate(async () => {
    const frames: { mounted: boolean; scheme: string; color: string | null }[] = [];
    const start = performance.now();
    while (performance.now() - start < 700) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      frames.push({
        mounted: !!document.querySelector('[data-viewer-backdrop]'),
        scheme: getComputedStyle(document.documentElement).colorScheme,
        color: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null,
      });
    }
    return frames;
  });
  await viewer.getByRole('button', { name: '返回', exact: true }).click();
  const frames = await closing;
  expect(frames.some((frame) => frame.mounted)).toBe(true);
  expect(
    frames
      .filter((frame) => frame.mounted)
      .every((frame) => frame.scheme === 'dark' && frame.color === darkColor),
  ).toBe(true);
  await expect(viewer).toHaveCount(0);
  await expectBrowserTheme('light');
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
  await page.getByRole('link', { name: '相册', exact: true }).click();
  await expectBrowserTheme('light');
});

test('submits multipart uploads and follows completion', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/content-sources', (route) =>
    route.fulfill({
      json: {
        sources: [
          savedSource('/photos', 1),
          savedSource('/family & friends', 2),
          { ...savedSource('/disabled', 3), enabled: false },
        ],
      },
    }),
  );
  await page.goto('/photos');
  const cancelledChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await (await cancelledChooser).setFiles([]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await (
    await chooser
  ).setFiles({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  const dialog = page.getByRole('dialog', { name: '上传照片', exact: true });
  await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
  await expect(dialog.getByText('上传 1 张照片', { exact: true }).first()).toBeVisible();
  const destination = dialog.getByRole('combobox', { name: '上传目标目录' });
  const submit = dialog.getByRole('button', { name: '上传 1 张照片' });
  await expect(destination).toHaveText('请选择目标目录');
  await expect(submit).toBeDisabled();
  await destination.click();
  await expect(page.getByRole('option', { name: '/disabled' })).toHaveCount(0);
  await page.getByRole('option', { name: '/family & friends', exact: true }).click();
  const upload = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/photos/upload'),
  );
  await submit.click();
  const request = await upload;
  expect(request.headers()['content-type']).toContain('multipart/form-data; boundary=');
  const payload = request.postDataBuffer();
  if (!payload) throw new Error('Missing multipart upload body');
  const fields = await new Response(new Uint8Array(payload), {
    headers: { 'content-type': request.headers()['content-type'] },
  }).formData();
  expect(fields.get('targetDir')).toBe('/family & friends');
  expect(fields.getAll('files')).toHaveLength(1);
  expect(fields.has('albumIds')).toBe(false);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-slot="task-bar"]')).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(3);
  await expect(page.getByText(/上传照片 · task0001 · 已完成/)).toHaveCount(0);
  await page.goto('/settings/tasks');
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await expect(page.getByRole('link', { name: /上传照片 · task0001 · 已完成/ })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await expect(page.getByRole('link', { name: /上传照片 · task0001 · 已完成/ })).toBeVisible();
  await expect(
    page.locator('[data-task-type="upload"]').getByText('100%', { exact: true }).first(),
  ).toBeVisible();
  await expect(page.locator('[data-slot="task-bar"]')).toHaveAttribute(
    'data-task-status',
    'completed',
  );
  await page.getByRole('link', { name: /上传照片 · task0001 · 已完成/ }).click();
  await expect(page).toHaveURL(/\/settings\/tasks\/task0001$/);
  await expect(page.getByRole('heading', { name: '任务详情' })).toBeVisible();
  await expect(page.getByText('创建时间', { exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="task-bar"]')).toHaveCount(0);
});

test('upload selection opens the destination dialog and handles settings failures or missing sources', async ({
  page,
}) => {
  await mockApi(page, 0, undefined, []);
  let settingsFail = true;
  let uploads = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/photos/upload')) uploads++;
  });
  await page.route('**/api/v1/content-sources', async (route) => {
    if (settingsFail) {
      await route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Settings unavailable' } },
      });
    } else await route.fallback();
  });
  await page.goto('/photos');
  await expect(page.getByRole('heading', { name: '还没有照片', exact: true })).toBeVisible();
  await expect(page.getByText('上传照片或在设置中配置内容源后扫描。')).toBeVisible();
  await expect(page.locator('a[href="/settings/sources"]')).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传照片', exact: true }).last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await (await chooser).setFiles({ name: 'test.avif', mimeType: 'image/avif', buffer: smallAvif });
  const dialog = page.getByRole('dialog', { name: '上传照片', exact: true });
  await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
  await expect(dialog.getByText(/服务暂时不可用/)).toBeVisible();
  settingsFail = false;
  await dialog.getByRole('button', { name: '重试', exact: true }).click();
  await expect(
    dialog.getByText('请先在内容源设置中添加或启用服务器目录，再上传照片。'),
  ).toBeVisible();
  await dialog.getByRole('link', { name: '内容源', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/sources$/);
  expect(uploads).toBe(0);
});

test('rejects non-image file drops without opening an upload dialog', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  expect(
    await dispatchFileDrag(page, { x: 8, y: 8 }, 'drop', {
      name: 'notes.txt',
      mimeType: 'text/plain',
      base64: Buffer.from('not an image').toString('base64'),
    }),
  ).toBe(true);
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: '请仅拖入图片文件' });
  await expect(toast).toBeVisible();
  await dispatchFileDrag(page, { x: 8, y: 8 }, 'drop', {
    name: 'notes.txt',
    mimeType: 'text/plain',
    base64: Buffer.from('not an image').toString('base64'),
  });
  await expect(toast).toHaveCount(1);
  await toast.getByRole('button', { name: '关闭' }).click();
  await expect(toast).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('suppresses full-screen upload when a dialog or photo viewer is open', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  const file = { name: 'test.avif', mimeType: 'image/avif', base64: smallAvif.toString('base64') };
  const position = { x: 8, y: 8 };
  const uploadDialog = page.getByRole('dialog', { name: '上传照片', exact: true });
  const hint = page.getByText('松开鼠标以上传照片', { exact: true });
  const layout = page.getByRole('dialog', { name: '照片布局', exact: true });
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  await expect(layout).toBeVisible();
  for (const dialog of [layout, page.getByRole('dialog', { name: '照片信息', exact: true })]) {
    if (dialog !== layout)
      await page
        .getByRole('button', { name: /^照片 p/ })
        .first()
        .click();
    await expect(dialog).toBeVisible();
    await dispatchFileDrag(page, position, 'dragenter', file);
    await expect(hint).toHaveCount(0);
    expect(await dispatchFileDrag(page, position, 'drop', file)).toBe(true);
    await expect(uploadDialog).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

for (const appearance of [
  { theme: 'dark', material: 'solid', width: 1280, reducedMotion: 'no-preference', count: 60 },
  { theme: 'light', material: 'glass', width: 360, reducedMotion: 'reduce', count: 0 },
] as const) {
  test(`album upload keeps destination and album on retry: ${appearance.width}`, async ({
    page,
  }) => {
    const viewport = { width: appearance.width, height: 720 };
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: appearance.reducedMotion });
    await page.addInitScript(({ theme, material }) => {
      localStorage.setItem('theme', theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { material }, version: 0 }),
      );
    }, appearance);
    await mockApi(page, appearance.count);
    let fail = true;
    await page.route('**/api/v1/photos/upload', async (route) => {
      if (fail) {
        await route.fulfill({
          status: 400,
          json: { error: { code: 'BAD_REQUEST', message: 'Destination is not writable' } },
        });
      } else await route.fallback();
    });
    await page.goto('/albums/album001');
    if (appearance.count === 0) {
      await expect(page.getByRole('heading', { name: '还没有照片', exact: true })).toBeVisible();
    } else {
      await loadAllPhotoPages(page, appearance.count);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(viewport.height);
    }
    const gallery = page.locator('[data-slot="photo-gallery"]');
    const scrollY = await page.evaluate(() => window.scrollY);
    const position = { x: 8, y: viewport.height - 8 };
    const droppedFile = {
      name: 'test.avif',
      mimeType: 'image/avif',
      base64: smallAvif.toString('base64'),
    };
    const hint = page.getByRole('status').filter({ hasText: '松开鼠标以上传照片' });
    await dispatchFileDrag(page, position, 'dragenter', droppedFile);
    await expect(hint).toBeVisible();
    const viewportBounds = await page.evaluate(() => ({
      x: 0,
      y: 0,
      width: document.documentElement.clientWidth,
      height: document.documentElement.clientHeight,
    }));
    expect(await hint.boundingBox()).toEqual(viewportBounds);
    const label = await hint.getByText('松开鼠标以上传照片', { exact: true }).boundingBox();
    expect(label!.y + label!.height / 2).toBeCloseTo(viewport.height / 2, 0);
    await dispatchFileDrag(page, position, 'dragleave', droppedFile);
    await expect(hint).toHaveCount(0);
    expect(await dispatchFileDrag(page, { x: 8, y: 8 }, 'dragover', droppedFile)).toBe(true);
    await expect(hint).toBeVisible();
    expect(await dispatchFileDrag(page, position, 'drop', droppedFile)).toBe(true);
    await expect(hint).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: '上传照片', exact: true });
    await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
    const select = dialog.getByRole('combobox', { name: '上传目标目录' });
    await expect(select).toHaveText('/photos');
    await dialog.getByRole('button', { name: '上传 1 张照片' }).click();
    await expect(dialog.getByText(/请求无效/)).toBeVisible();
    await expect(select).toHaveText('/photos');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    fail = false;
    const upload = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/photos/upload'),
    );
    await dialog.getByRole('button', { name: '上传 1 张照片' }).click();
    const request = await upload;
    const payload = request.postDataBuffer();
    if (!payload) throw new Error('Missing multipart upload body');
    const fields = await new Response(new Uint8Array(payload), {
      headers: { 'content-type': request.headers()['content-type'] },
    }).formData();
    expect(fields.get('targetDir')).toBe('/photos');
    expect(JSON.parse(String(fields.get('albumIds')))).toEqual(['album001']);
    expect(fields.getAll('files')).toHaveLength(1);
    await expect(dialog).toHaveCount(0);
    await expect(gallery).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });
}

for (const appearance of [
  {
    theme: 'light',
    material: 'glass',
    width: 1280,
    reducedMotion: 'no-preference',
    language: 'zh',
  },
  { theme: 'dark', material: 'solid', width: 1280, reducedMotion: 'no-preference', language: 'zh' },
  { theme: 'dark', material: 'glass', width: 360, reducedMotion: 'no-preference', language: 'zh' },
  { theme: 'light', material: 'solid', width: 320, reducedMotion: 'reduce', language: 'en' },
] as const) {
  test(`task bar morph preserves navigation and completion: ${JSON.stringify(appearance)}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: appearance.width, height: 720 });
    await page.emulateMedia({ reducedMotion: appearance.reducedMotion });
    await page.addInitScript((settings) => {
      localStorage.setItem('theme', settings.theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { material: settings.material, language: settings.language },
          version: 0,
        }),
      );
    }, appearance);
    await mockApi(page);
    let completed = false;
    const active = [
      {
        taskId: 'scan0001',
        type: 'scan',
        status: 'running',
        total: 10,
        processed: 4,
        success: 4,
        failed: 0,
        skipped: 0,
        createdAt: date,
        updatedAt: date,
      },
      {
        taskId: 'load0001',
        type: 'upload',
        status: 'pending',
        total: 2,
        processed: 0,
        success: 0,
        failed: 0,
        skipped: 0,
        createdAt: date,
        updatedAt: date,
      },
    ];
    await page.route('**/api/v1/photos/tasks/activity**', (route) =>
      route.fulfill({
        json: {
          tasks: completed ? [] : active,
          finished: completed
            ? active.map((task) => ({
                ...task,
                status: 'completed',
                processed: task.total,
                success: task.total,
              }))
            : [],
          completionCursor: date,
        },
      }),
    );
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/photos');
    const bar = page.locator('[data-slot="task-bar"]');
    const shell = page.locator('[data-slot="shell-bar"]');
    const trigger = bar.getByRole('button');
    await expect(trigger).toBeVisible();
    const bounds = await bar.boundingBox();
    const navBounds = await shell.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(navBounds!.x + navBounds!.width);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(appearance.width);
    await trigger.focus();
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('data-morph-origin', 'tasks');
    await expect(shell).toHaveAttribute('data-expanded', 'false');
    await expect(bar).toHaveAttribute('data-expanded', 'true');
    await expect(dialog.getByText(/scan0001/)).toBeVisible();
    await expect(dialog.getByRole('link', { name: /0001/ })).toHaveText([/load0001/, /scan0001/]);
    await expect(dialog.getByText(/load0001/)).toBeVisible();
    await expect(dialog.getByRole('link', { name: /scan0001/ })).toHaveAttribute(
      'href',
      '/settings/tasks/scan0001',
    );
    await expect(dialog.getByRole('progressbar').first()).not.toHaveAttribute('value');
    await expect(dialog.getByRole('progressbar').last()).toHaveAttribute('value', '40');
    await expect(dialog.locator('details')).toHaveCount(0);
    await expect(dialog.locator('[data-task-panel]')).toHaveCSS('transform', 'none');
    const panelBounds = await dialog.locator('[data-task-panel]').boundingBox();
    expect(panelBounds!.x).toBeGreaterThanOrEqual(0);
    expect(panelBounds!.x + panelBounds!.width).toBeLessThanOrEqual(appearance.width);
    expect(panelBounds!.y).toBeGreaterThanOrEqual(0);
    expect(panelBounds!.y + panelBounds!.height).toBeLessThanOrEqual(720);
    await page.screenshot({ path: testInfo.outputPath('task-dialog.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    completed = true;
    await expect(
      dialog.getByRole('heading', {
        name: appearance.language === 'en' ? 'New results' : '新的执行结果',
      }),
    ).toBeVisible();
    await expect(dialog.getByText('100%', { exact: true })).toHaveCount(2);
    await expect(bar).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(bar).toHaveCount(0);
    await expect(shell).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('preview rebuild requires confirmation and does not rescan sources', async ({ page }) => {
  await mockApi(page);
  const submitted: unknown[] = [];
  await page.route('**/api/v1/photos/preview', async (route) => {
    submitted.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, json: { taskId: 'task0001', jobId: 'job00001' } });
  });
  await page.route('**/api/v1/photos/scan', async (route) => {
    submitted.push('scan');
    await route.fallback();
  });
  await page.goto('/settings/tasks');
  await page.getByRole('button', { name: '高级维护' }).click();
  const rebuild = page.getByRole('button', { name: '重建预览图', exact: true });
  await rebuild.click();
  const dialog = page.getByRole('dialog', { name: '重建预览图' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-shell-panel]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(submitted).toEqual([]);
  await rebuild.click();
  await dialog.getByRole('button', { name: '重建预览图' }).click();
  await expect(dialog).toHaveCount(0);
  expect(submitted).toEqual([{ force: true }]);
});

for (const width of [390, 1280]) {
  test(`metadata refresh submits independently and appears in task center on ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({
      reducedMotion: 'reduce',
      colorScheme: width === 390 ? 'dark' : 'light',
    });
    await mockApi(page);
    let attempts = 0;
    await page.route('**/api/v1/photos/metadata-refresh', async (route) => {
      attempts++;
      if (attempts === 1) {
        await route.fulfill({
          status: 503,
          json: { error: { code: 'QUEUE_UNAVAILABLE', message: 'Metadata queue unavailable' } },
        });
      } else await route.fallback();
    });
    const scans: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/photos/scan')) scans.push(request.url());
    });
    await page.goto('/settings/tasks');
    await page.getByRole('button', { name: '高级维护' }).click();
    const refresh = page.getByRole('button', { name: '补齐照片拍摄信息', exact: true });
    await refresh.click();
    await expect(page.getByRole('alert').filter({ hasText: '任务未能提交' })).toBeVisible();
    await refresh.click();
    await expect(page.getByText('任务已提交，可在任务中心或任务栏查看进度。')).toBeVisible();
    expect(scans).toEqual([]);
    const card = page.locator('[data-task-type="metadata-refresh"]');
    await expect(card.getByRole('button', { name: '拍摄信息更新', exact: true })).toBeVisible();
    await card.getByRole('button', { name: '拍摄信息更新', exact: true }).click();
    await card.getByRole('link', { name: /拍摄信息更新 · task0001/ }).click();
    await expect(page).toHaveURL(/\/settings\/tasks\/task0001$/);
    await expect(page.getByText('拍摄信息更新', { exact: true })).toBeVisible();
    await expect(page.getByText('已完成', { exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}

test('task center discovers server history, expands details and recovers pagination errors', async ({
  page,
}, testInfo) => {
  await mockApi(page);
  let failNextPage = true;
  const records = Array.from({ length: 23 }, (_, index) => ({
    taskId: `scan${String(index).padStart(4, '0')}`,
    type: 'scan',
    status: index === 0 ? 'partial' : 'completed',
    total: 10,
    processed: 10,
    success: 10,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  }));
  await page.route('**/api/v1/photos/tasks/scan0000', (route) =>
    route.fulfill({ json: records[0] }),
  );
  await page.route('**/api/v1/photos/tasks?**', (route) => {
    const url = new URL(route.request().url());
    const skip = Number(url.searchParams.get('skip'));
    if (skip > 0 && failNextPage)
      return route.fulfill({
        status: 400,
        json: { error: { code: 'UNAVAILABLE', message: 'History unavailable' } },
      });
    const tasks = url.searchParams.get('type') === 'scan' ? records : [];
    return route.fulfill({
      json: { total: tasks.length, skip, take: 20, tasks: tasks.slice(skip, skip + 20) },
    });
  });
  await page.goto('/settings/tasks');
  const cards = page.locator('[data-task-type]');
  const maintenance = page.getByRole('button', { name: '高级维护' });
  await expect(cards).toHaveCount(4);
  await maintenance.click();
  await expect(cards).toHaveCount(5);
  expect(
    await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-task-type'))),
  ).toEqual(['scan', 'upload', 'metadata-refresh', 'preview', 'face-recognition']);
  await maintenance.click();
  await expect(page.locator('[data-task-type="metadata-refresh"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="task-bar"]')).toHaveCount(0);
  await expect(
    page.locator('[data-task-type="scan"]').getByText('100%', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('[data-task-type="scan"] [data-slot="card-header"] time'),
  ).toHaveAttribute('datetime', date);
  await page.screenshot({ path: testInfo.outputPath('task-center.png'), animations: 'disabled' });
  const scan = page.getByRole('button', { name: '索引照片', exact: true });
  await expect(page.locator('[data-task-type="scan"] h3')).toContainText('部分失败');
  await expect(page.locator('[data-task-type="scan"]')).toContainText('资源清理未完成');
  await expect(scan).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-task-type] button[aria-expanded="true"]')).toHaveCount(1);
  await scan.focus();
  await scan.press('Enter');
  await expect(scan).toHaveAttribute('aria-expanded', 'false');
  await scan.press('Enter');
  await expect(scan).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: /索引照片 · scan0000/ })).not.toContainText('100%');
  await expect(page.getByRole('link', { name: /索引照片 · scan0001/ })).not.toContainText('100%');
  await page.getByRole('link', { name: /索引照片 · scan0000 · 部分失败/ }).click();
  await expect(page).toHaveURL(/\/settings\/tasks\/scan0000$/);
  await expect(page.getByRole('link', { name: '任务中心', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('alert').filter({ hasText: '部分资源未能回收' })).toBeVisible();
  await expect(page.getByText('创建时间', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '任务详情' })).toBeVisible();
  await page.getByRole('link', { name: '返回任务中心', exact: true }).click();
  await expect(scan).toHaveAttribute('aria-expanded', 'true');
  const historyViewport = page.locator('[data-task-type="scan"] ul').locator('..');
  await expect(historyViewport.getByRole('link')).toHaveCount(20);
  const visibleRows = await historyViewport.evaluate(
    (viewport) =>
      viewport.clientHeight / viewport.querySelector('li')!.getBoundingClientRect().height,
  );
  expect(visibleRows).toBeGreaterThanOrEqual(3);
  expect(visibleRows).toBeLessThanOrEqual(5);
  await expect
    .poll(() =>
      page.getByRole('main').evaluate((main) => {
        if (!(main instanceof HTMLElement)) throw new Error('Expected HTML task center');
        return document.documentElement.scrollHeight - main.offsetHeight;
      }),
    )
    .toBeLessThanOrEqual(1);
  await historyViewport.evaluate((viewport) => {
    viewport.scrollTop = viewport.scrollHeight;
  });
  const paginationError = page.getByRole('alert').filter({ hasText: '服务暂时不可用' });
  await expect(paginationError).toBeVisible();
  await expect(page.getByRole('link', { name: /索引照片 · scan0000/ })).toHaveCount(1);
  failNextPage = false;
  await paginationError.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('link', { name: /索引照片 · scan0022/ })).toBeVisible();
  await scan.click();
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await expect(page.getByRole('heading', { name: '暂无任务记录', exact: true })).toBeVisible();
  await page.reload();
  await expect(scan).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: /索引照片 · scan0000/ })).toBeVisible();
});

test('task activity failure stays discoverable and retries without reporting idle', async ({
  page,
}) => {
  await mockApi(page);
  let failed = true;
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill(
      failed
        ? {
            status: 400,
            json: { error: { code: 'UNAVAILABLE', message: 'Activity unavailable' } },
          }
        : { json: { tasks: [], finished: [], completionCursor: date } },
    ),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '任务状态暂不可用', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(dialog.getByRole('heading', { name: '暂无运行中的任务' })).toHaveCount(0);
  failed = false;
  await dialog.getByRole('button', { name: '重试', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: '暂无运行中的任务' })).toBeVisible();
  await dialog.getByRole('link', { name: '查看任务中心', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/tasks$/);
  await expect(page.locator('[data-slot="task-bar"]')).toHaveCount(0);
});

test('face recognition appears in the task bar and retains its task center history', async ({
  page,
}) => {
  await mockApi(page);
  const task = {
    taskId: 'face0001',
    type: 'face-recognition',
    status: 'running',
    total: 5,
    processed: 2,
    success: 1,
    failed: 0,
    skipped: 1,
    createdAt: date,
    updatedAt: date,
  };
  const done = { ...task, status: 'completed', processed: 5, success: 4 };
  let running = true;
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill({
      json: {
        tasks: running ? [task] : [],
        finished: running ? [] : [done],
        completionCursor: date,
      },
    }),
  );
  await page.route('**/api/v1/photos/tasks?**', (route) => {
    const tasks =
      new URL(route.request().url()).searchParams.get('type') === task.type
        ? [running ? task : done]
        : [];
    return route.fulfill({ json: { tasks, total: tasks.length, skip: 0, take: 20 } });
  });
  await page.goto('/settings/tasks');
  const card = page.locator('[data-task-type="face-recognition"]');
  await expect(card.getByText('40%')).toBeVisible();
  await page.locator('[data-slot="task-bar"] button').first().click();
  await expect(page.getByText('人物识别 · face0001')).toBeVisible();
  running = false;
  await expect(page.locator('[data-slot="task-bar"]')).toHaveAttribute(
    'data-task-status',
    'completed',
  );
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: '人物识别', exact: true }).click();
  await expect(card.getByRole('link', { name: /人物识别 · face0001 · 已完成/ })).toBeVisible();
});

test('scan results distinguish file outcomes from processing progress', async ({ page }) => {
  await mockApi(page);
  const scan = page.locator('[data-task-type="scan"]');
  for (const [status, success, failed, skipped, summary] of [
    ['partial', 1, 1, 0, '1 个成功 · 1 个失败'],
    ['partial', 0, 1, 1, '1 个失败 · 1 个跳过'],
    ['failed', 0, 2, 0, '2 个文件处理失败'],
    ['failed', 1, 0, 0, '已处理 1 / 2'],
  ] as const) {
    const processed = success + failed + skipped;
    const record = {
      taskId: 'scan0001',
      type: 'scan',
      status,
      success,
      failed,
      skipped,
      processed,
      total: 2,
      createdAt: date,
      updatedAt: date,
    };
    await page.route('**/api/v1/photos/tasks?**', (route) => {
      const tasks =
        new URL(route.request().url()).searchParams.get('type') === 'scan' ? [record] : [];
      return route.fulfill({ json: { tasks, total: tasks.length, skip: 0, take: 20 } });
    });
    await page.goto('/settings/tasks');
    await expect(scan.getByText(summary, { exact: true })).toBeVisible();
    await expect(scan.getByRole('progressbar')).toHaveAttribute(
      'value',
      processed === 2 ? '100' : '50',
    );
    await expect(scan.getByRole('button', { name: '索引照片', exact: true })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const row = scan.getByRole('link', { name: /scan0001/ });
    await expect(row).toBeVisible();
    if (processed === 2) await expect(row).not.toContainText('100%');
    else await expect(row).toContainText('50%');
    await page.unroute('**/api/v1/photos/tasks?**');
  }
});

test('task summaries prefer active work and retain the latest completed result when idle', async ({
  page,
}) => {
  await mockApi(page);
  const active = {
    taskId: 'scan0001',
    type: 'scan',
    status: 'running',
    total: 10,
    processed: 4,
    success: 4,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  };
  const latest = {
    ...active,
    taskId: 'scan0002',
    status: 'completed',
    total: 0,
    processed: 0,
    success: 0,
    updatedAt: '2026-01-02T03:05:05.000Z',
  };
  let running = true;
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill({
      json: {
        tasks: running ? [active] : [],
        finished: running ? [] : [{ ...active, status: 'completed', processed: 10 }],
        completionCursor: date,
      },
    }),
  );
  await page.route('**/api/v1/photos/tasks?**', (route) => {
    const url = new URL(route.request().url());
    const tasks = url.searchParams.get('type') === 'scan' ? [latest] : [];
    return route.fulfill({ json: { tasks, total: tasks.length, skip: 0, take: 20 } });
  });
  await page.goto('/settings/tasks');
  const card = page.locator('[data-task-type="scan"]');
  await expect(card.getByText('40%', { exact: true })).toBeVisible();
  await expect(card.getByRole('progressbar')).toHaveAttribute('value', '40');
  await expect(card.getByText('已处理 4 / 10')).toBeVisible();
  await expect(card.getByRole('button', { name: '索引照片', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  running = false;
  await expect(card.getByText('100%', { exact: true })).toBeVisible();
  await expect(card.getByText('已处理 0 个文件')).toBeVisible();
  await expect(card.locator('time')).toHaveAttribute('datetime', latest.updatedAt);
  await page.reload();
  await expect(card.getByText('100%', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: '索引照片', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('task results retain simultaneous failures and fast completions until viewed, without replaying history', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await mockApi(page);
  const old = {
    taskId: 'past0001',
    type: 'scan',
    status: 'completed',
    total: 0,
    processed: 0,
    success: 0,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  };
  const results = [
    { ...old, taskId: 'fast0001' },
    {
      ...old,
      taskId: 'fail0001',
      status: 'failed',
      total: 10,
      processed: 3,
      failed: 1,
      errorCode: 'image',
      errorItem: 'broken.jpg',
    },
    { ...old, taskId: 'part0001', status: 'partial', total: 10, processed: 10, failed: 1 },
  ];
  let completed = false;
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill({
      json: {
        tasks: [],
        finished: completed ? [old, ...results] : [old],
        completionCursor: date,
      },
    }),
  );
  await page.route('**/api/v1/photos/tasks/fail0001', (route) =>
    route.fulfill({ json: results[1] }),
  );
  await page.route('**/api/v1/photos/tasks/lost0001', (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND', message: 'Task not found' } },
    }),
  );
  const baseline = page.waitForResponse((response) =>
    response.url().includes('/photos/tasks/activity'),
  );
  await page.goto('/settings/tasks');
  await baseline;
  await expect(page.getByRole('heading', { name: '任务中心', exact: true })).toBeVisible();
  const bar = page.locator('[data-slot="task-bar"]');
  await expect(bar).toHaveCount(0);
  completed = true;
  await expect(bar).toHaveAttribute('data-task-status', 'failed', { timeout: 10000 });
  await page.reload();
  await expect(bar).toHaveAttribute('data-task-status', 'failed');
  await bar.getByRole('button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('link', { name: /past0001/ })).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: /0001/ })).toHaveCount(3);
  await expect(dialog.getByRole('link', { name: /0001/ })).toHaveText([
    /part0001/,
    /fail0001/,
    /fast0001/,
  ]);
  await expect(dialog.getByText('100%', { exact: true })).toHaveCount(2);
  await expect(dialog.getByText('30%', { exact: true })).toBeVisible();
  await expect(dialog.getByText('部分失败', { exact: true })).toBeVisible();
  await expect(dialog.locator('[data-task-panel]')).toHaveCSS('transform', 'none');
  await page.screenshot({
    path: testInfo.outputPath('task-results-mobile.png'),
    animations: 'disabled',
  });
  await dialog.getByRole('link', { name: /fail0001/ }).click();
  await expect(page).toHaveURL(/\/settings\/tasks\/fail0001$/);
  await expect(page.getByRole('heading', { name: '任务详情' })).toBeVisible();
  await expect(page.getByText('30%', { exact: true })).toBeVisible();
  await expect(page.getByText(/无法读取或解码图片/)).toBeVisible();
  await expect(page.getByText('首个失败项：broken.jpg')).toBeVisible();
  await expect(bar).toHaveAttribute('data-task-status', 'failed');
  await page.getByRole('button', { name: '标记为已读', exact: true }).click();
  await expect(bar).toHaveAttribute('data-task-status', 'partial');
  await page.reload();
  await bar.getByRole('button').click();
  await expect(dialog.getByRole('link', { name: /0001/ })).toHaveCount(1);
  await dialog.getByRole('button', { name: '将 1 条异常标为已读' }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/tasks$/);
  const repeatedPoll = page.waitForResponse((response) =>
    response.url().includes('/photos/tasks/activity'),
  );
  await repeatedPoll;
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(bar).toHaveCount(0);
  await page.goto('/settings/tasks/lost0001');
  await expect(page.getByRole('alert').filter({ hasText: '此内容不存在或已被移除' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
});

test('rejects uploads exceeding the API file count before submission', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await (
    await chooser
  ).setFiles(
    Array.from({ length: 11 }, (_, index) => ({
      name: `${index}.png`,
      mimeType: 'image/png',
      buffer: Buffer.from('image'),
    })),
  );
  const dialog = page.getByRole('dialog', { name: '上传照片', exact: true });
  await expect(dialog.getByRole('button', { name: '上传 11 张照片' })).toBeDisabled();
  await expect(page.getByRole('alert').filter({ hasText: '1–10' })).toBeVisible();
  await expect(page.getByText(/上传照片 · task0001/)).toHaveCount(0);
});

test('retries failed thumbnails without adding unsupported API query parameters', async ({
  page,
}) => {
  await mockApi(page);
  const first = photo(1);
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      json: {
        groups: [
          { title: '', photos: [{ ...first, thumbnails: first.thumbnails.slice(0, 1) }, photo(2)] },
        ],
        total: 2,
        skip: 0,
        take: 10,
      },
    }),
  );
  let attempts = 0;
  await page.route('**/api/v1/photos/p0000001/thumbnails?type=md*', async (route) => {
    expect([...new URL(route.request().url()).searchParams.keys()]).toEqual(['type', 'v']);
    attempts += 1;
    if (attempts === 1) return route.fulfill({ status: 404 });
    return route.fallback();
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '重试', exact: true }).click();
  const image = page.getByRole('img', { name: '照片 p0000001', exact: true });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
  expect(attempts).toBe(2);
});

singleDensityTest(
  'upgrades available AVIF tiers without blanking or downgrading on resize',
  async ({ page }) => {
    await mockApi(page, 1);
    const thumbnails = [320, 640, 1280, 2560].map((width, index) => ({
      type: ['sm', 'md', 'lg', 'xl'][index],
      width,
      height: Math.round(width / 1.5),
      size: width,
      format: 'avif',
      version: String(index + 1).repeat(16),
    }));
    const item = { ...photo(1), thumbnails };
    await page.route('**/api/v1/photos?**', (route) =>
      route.fulfill({
        json: { groups: [{ title: '', photos: [item] }], total: 1, skip: 0, take: 10 },
      }),
    );
    const requested: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/photos/p0000001/thumbnails?**', async (route) => {
      const type = new URL(route.request().url()).searchParams.get('type');
      const thumbnail = thumbnails.find((candidate) => candidate.type === type)!;
      requested.push(type!);
      if (type === 'lg') await gate;
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${thumbnail.width}" height="${thumbnail.height}"><rect width="100%" height="100%" fill="green"/></svg>`,
      });
    });
    try {
      await page.goto('/photos');
      const tile = page.locator('[data-photo-id="p0000001"]');
      const image = tile.locator('img');
      await expect(image).toBeVisible();
      const initial = await image.getAttribute('src');
      await image.evaluate((element) => {
        element.dataset['instance'] = 'retained';
      });
      await tile.evaluate((element) => {
        element.style.width = '900px';
        element.style.height = '900px';
      });
      await expect.poll(() => requested.includes('lg')).toBe(true);
      await expect(image).toHaveAttribute('src', initial!);
      await expect(tile.locator('canvas')).toHaveCount(0);
      release();
      await expect(image).toHaveAttribute('src', /type=lg&v=/);
      await expect(image).toHaveAttribute('data-instance', 'retained');
      await tile.evaluate((element) => {
        element.style.width = '100px';
        element.style.height = '100px';
      });
      await expect.poll(() => tile.evaluate((element) => element.clientWidth)).toBe(100);
      await expect(image).toHaveAttribute('src', /type=lg&v=/);
      await page.setViewportSize({ width: 1800, height: 1200 });
      await tile.getByRole('button', { name: /^照片 p/ }).click();
      await expect(page.getByRole('dialog').locator('img[src*="type=xl"]')).toBeVisible();
      expect(requested).toContain('xl');
    } finally {
      release();
    }
  },
);

test('shares the sole small preview between list and fullscreen without an original request', async ({
  page,
}) => {
  await mockApi(page, 1);
  const item = {
    ...photo(1),
    thumbnails: [
      {
        type: 'sm',
        width: 180,
        height: 120,
        size: smallAvif.length,
        format: 'avif',
        version: '1111111111111111',
      },
    ],
  };
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      json: { groups: [{ title: '', photos: [item] }], total: 1, skip: 0, take: 10 },
    }),
  );
  await page.route('**/photos/p0000001/thumbnails?**', (route) =>
    route.fulfill({ contentType: 'image/avif', body: smallAvif }),
  );
  const imageRequests: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'image') imageRequests.push(request.url());
  });
  await page.goto('/photos');
  const tile = page.locator('[data-photo-id="p0000001"]');
  await expect(tile.locator('img')).toBeVisible();
  await expect
    .poll(() => tile.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(180);
  await tile.getByRole('button', { name: /^照片 p/ }).click();
  await expect(page.getByRole('dialog').locator('[data-viewer-image]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  expect(imageRequests.length).toBeGreaterThan(0);
  expect(imageRequests.every((url) => url.includes('/thumbnails?type=sm&v='))).toBe(true);
});

test('loads album cover candidates without an extra photo-details request', async ({ page }) => {
  await mockApi(page);
  const cover = {
    ...photo(1),
    thumbnails: [
      {
        type: 'sm',
        width: 180,
        height: 120,
        size: smallAvif.length,
        format: 'avif',
        version: '1111111111111111',
      },
    ],
  };
  await page.route('**/api/v1/albums?**', (route) =>
    route.fulfill({
      json: {
        groups: [
          {
            title: '',
            albums: [
              {
                albumId: 'album001',
                title: 'Preview album',
                ...albumDefaults,
                coverId: cover.photoId,
                cover,
                pinned: false,
                createdAt: date,
                photosCount: 1,
              },
            ],
          },
        ],
        total: 1,
        skip: 0,
        take: 10,
      },
    }),
  );
  await page.route('**/photos/p0000001/thumbnails?**', (route) =>
    route.fulfill({ contentType: 'image/avif', body: smallAvif }),
  );
  const details: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/photos/p0000001') details.push(request.url());
  });
  await page.goto('/albums');
  const image = page.getByRole('img', { name: '照片 p0000001', exact: true });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(180);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(picker.getByRole('button', { name: 'Preview album 1 张照片' })).toBeVisible();
  const preview = picker.getByRole('img', { name: '照片 p0000001' });
  await expect(preview).toBeVisible();
  await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const bounds = (await preview.boundingBox())!;
  expect(bounds.width).toBeCloseTo(bounds.height, 0);
  expect(details).toEqual([]);
});

test('offline gallery gives English recovery guidance without showing an empty library', async ({
  page,
}) => {
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en' }, version: 0 }),
    );
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/photos?**', (route) => route.abort('internetdisconnected'));
  await page.goto('/photos');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Check your connection', {
    timeout: 10000,
  });
  const art = page.locator('[data-illustration="offline"]');
  await expect(art).toBeVisible();
  await expectCenteredIllustration(page);
  expect(await art.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(page.locator('[data-illustration="photos"]')).toHaveCount(0);
  await page.unroute('**/api/v1/photos?**');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('[data-photo-id]')).toHaveCount(2);
});

test('a failed cover update keeps selection and replaces the error toast on success', async ({
  page,
}) => {
  await mockApi(page);
  await page.route(
    '**/albums/album001/cover',
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  const cover = page.getByRole('button', { name: '设为封面', exact: true });
  await cover.click();
  const toast = page.locator('[data-sonner-toast]');
  await expect(toast).toContainText('无法更新相册封面');
  await expect(toast).toContainText('服务暂时不可用');
  await cover.click();
  await expect(toast).toContainText('已设为相册封面');
  await expect(toast).not.toContainText('服务暂时不可用');
  await expect(cover).toHaveCount(0);
});

test('shows API errors rather than an empty success state and supports retry', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      status: 400,
      json: { error: { code: 'BAD_REQUEST', message: 'Invalid query' } },
    }),
  );
  await page.goto('/photos');
  await expect(page.getByRole('alert').filter({ hasText: '请求无效' })).toBeVisible();
  await expect(page.getByText('Invalid query')).toHaveCount(0);
  await expect(page.locator('[data-illustration="offline"]')).toBeVisible();
  await expect(page.getByText('还没有照片', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/photos?**');
  await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
});

test('keeps core controls usable on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto('/photos');
  await expect(page.getByRole('heading', { name: '照片', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
});

test('preserves image ratios, customizes layout, and persists presentation preferences', async ({
  page,
}, testInfo) => {
  const ratios = [2, 0.75, 1.5, 1];
  await mockApi(page, 16, ratios);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(16);
  const tiles = page.locator('[data-photo-id]');
  for (let index = 0; index < ratios.length; index += 1) {
    const box = await tiles.nth(index).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width / box!.height).toBeCloseTo(ratios[index], 2);
  }
  await page.screenshot({
    path: testInfo.outputPath('gallery-desktop.png'),
    animations: 'disabled',
    fullPage: true,
  });
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: '等高', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByRole('button', { name: '方形', exact: true }).click();
  await dialog.getByRole('slider', { name: '照片大小', exact: true }).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await dialog.getByRole('slider', { name: '间距', exact: true }).focus();
  await page.keyboard.press('End');
  await dialog.getByRole('slider', { name: '圆角', exact: true }).focus();
  await page.keyboard.press('End');
  await expect(dialog.getByRole('slider', { name: '照片大小', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '120',
  );
  await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  await page.screenshot({ path: testInfo.outputPath('layout-panel.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  const square = await tiles.first().boundingBox();
  expect(square).not.toBeNull();
  expect(square!.width / square!.height).toBeCloseTo(1, 2);
  await expect(tiles.first()).toHaveCSS('border-radius', '48px');
  await page.reload();
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '方形', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(dialog.getByRole('slider', { name: '照片大小', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '120',
  );
  await expect(dialog.getByRole('slider', { name: '间距', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '24',
  );
  await dialog.getByRole('button', { name: '重置布局', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '等高', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('已选择：1', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const [layout, label] of [
  ['columns', '分栏'],
  ['masonry', '瀑布流'],
] as const) {
  test(`renders ${layout} without cropping and preserves responsive layout preferences`, async ({
    page,
  }, testInfo) => {
    const ratios = [2, 0.75, 1.5, 1, 0.6];
    await mockApi(page, 12, ratios);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片布局', exact: true }).click();
    const panel = page.getByRole('dialog');
    await panel.getByRole('button', { name: label, exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    const album = page.locator(`.react-photo-album--${layout}`);
    const tracks = album.locator(':scope > .react-photo-album--track');
    await expect(album.locator('[data-photo-id]')).toHaveCount(12);
    expect(await tracks.count()).toBeGreaterThan(2);
    const geometry = await tracks.evaluateAll((elements) =>
      elements.map((track) => {
        const tiles = [...track.querySelectorAll<HTMLElement>('[data-photo-id]')];
        return {
          width: track.getBoundingClientRect().width,
          bottom: tiles[tiles.length - 1].getBoundingClientRect().bottom,
          photos: tiles.map((tile) => ({
            id: tile.dataset.photoId ?? '',
            width: tile.getBoundingClientRect().width,
            height: tile.getBoundingClientRect().height,
          })),
        };
      }),
    );
    for (const track of geometry) {
      for (const tile of track.photos) {
        const index = Number(tile.id.slice(1)) - 1;
        expect(tile.width / tile.height).toBeCloseTo(ratios[index % ratios.length], 2);
        expect(tile.width).toBeCloseTo(track.width, 0);
      }
    }
    if (layout === 'columns') {
      const bottoms = geometry.map((track) => track.bottom);
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThan(1);
    } else {
      const widths = geometry.map((track) => track.width);
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
      const bottoms = geometry.map((track) => track.bottom);
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeGreaterThan(5);
    }
    await expect(album.getByRole('img').first()).toHaveCSS('opacity', '1');
    await page.screenshot({
      path: testInfo.outputPath(`gallery-${layout}.png`),
      animations: 'disabled',
      fullPage: true,
    });
    await page.getByRole('button', { name: '照片布局', exact: true }).click();
    await panel.getByRole('slider', { name: '照片大小', exact: true }).focus();
    await page.keyboard.press('End');
    await panel.getByRole('slider', { name: '间距', exact: true }).focus();
    await page.keyboard.press('End');
    await expect(tracks).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    const gap = await tracks.first().evaluate((track) => {
      const tiles = track.querySelectorAll('[data-photo-id]');
      return tiles[1].getBoundingClientRect().top - tiles[0].getBoundingClientRect().bottom;
    });
    expect(gap).toBeCloseTo(24, 0);
    await page.reload();
    await page.getByRole('button', { name: '照片布局', exact: true }).click();
    await expect(panel.getByRole('button', { name: label, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(panel.getByRole('slider', { name: '照片大小', exact: true })).toHaveAttribute(
      'aria-valuenow',
      '600',
    );
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await expect(tracks).toHaveCount(2);
    const photoButton = page.getByRole('button', { name: '照片 p0000001', exact: true });
    await photoButton.focus();
    await page.keyboard.press('Space');
    await expect(page.getByText('已选择：1', { exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
    await photoButton.click();
    await expect(page).toHaveURL(/photo=p0000001/);
    await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeVisible();
  });
}

for (const appearance of [
  { width: 1280, theme: 'light', material: 'glass', album: false },
  { width: 640, theme: 'light', material: 'glass', album: true },
  { width: 390, theme: 'dark', material: 'solid', album: true },
  { width: 320, theme: 'light', material: 'glass', album: false },
]) {
  test(`photo filters apply, count and reset on ${appearance.width}px ${appearance.material}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: appearance.width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, material }) => {
      localStorage.setItem('theme', theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { material }, version: 0 }),
      );
    }, appearance);
    await mockApi(page, 30, [1.5, 0.75, 1]);
    const path = appearance.album ? '/albums/album001/photos' : '/photos';
    const requests: URL[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === `/api/v1${path}` || url.pathname === `/api/v1${path}/timeline`)
        requests.push(url);
    });
    await page.goto(appearance.album ? '/albums/album001' : '/photos');
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    if (appearance.width >= 1024) {
      await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
      await expect(toolbar.getByText('已选择：1', { exact: true })).toBeVisible();
      await expect(toolbar.getByRole('button', { name: /^筛选照片/ })).toHaveCount(0);
      await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
    }
    const trigger = toolbar.getByRole('button', { name: /^筛选照片/, includeHidden: true });
    await trigger.click();
    const panel = page.getByRole(appearance.width >= 1024 ? 'complementary' : 'dialog', {
      name: '筛选照片',
      exact: true,
    });
    await expect(panel).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('button', { name: /^重置.+分组$/ })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: '重置全部筛选', exact: true })).toHaveCount(0);
    const groups = panel.locator('[data-slot="collapsible"]');
    await expect(groups).toHaveCount(4);
    await expect(groups.locator(':scope > [data-slot="separator"]')).toHaveCount(3);
    await expect(groups.last().locator('[data-slot="separator"]')).toHaveCount(0);
    const groupTriggers = groups.locator('button[aria-expanded]');
    await expect(groupTriggers).toHaveText(['整理', '拍摄设备', '画面', '时间']);
    for (let index = 0; index < 4; index++) {
      await expect(groupTriggers.nth(index)).toHaveAttribute('aria-expanded', String(index === 0));
    }
    await expect(groups.first().locator('[data-slot="collapsible-content"]')).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('photo-filters-default.png'),
      animations: 'disabled',
    });
    for (let index = 1; index < 4; index++) {
      await groupTriggers.nth(index).focus();
      await groupTriggers.nth(index).press('Enter');
    }
    const mutedLabelColor = await panel
      .locator('output.text-muted-foreground')
      .first()
      .evaluate((element) => getComputedStyle(element).color);
    const groupLayouts = await groups.evaluateAll((elements) =>
      elements.map((group) => {
        const trigger = group.querySelector('button[aria-expanded]')!;
        const title = trigger.querySelector('span')!;
        const content = group.querySelector('[data-slot="collapsible-content"]')!;
        const label = content.querySelector('[data-slot="field-label"]')!;
        const fields = Array.from(content.querySelectorAll('[data-slot="field"]'));
        const separator = group.querySelector('[data-slot="separator"]');
        return {
          titleSize: getComputedStyle(title).fontSize,
          labelColor: getComputedStyle(label).color,
          contentSizes: Array.from(
            content.querySelectorAll('button,input,label,p,output,[role=alert]'),
            (element) => getComputedStyle(element).fontSize,
          ),
          aligned:
            Math.abs(label.getBoundingClientRect().left - title.getBoundingClientRect().left) < 1,
          contained: fields.every(
            (field) =>
              field.getBoundingClientRect().left >= title.getBoundingClientRect().left &&
              field.getBoundingClientRect().right <= trigger.getBoundingClientRect().right - 12,
          ),
          separatorGap: separator
            ? separator.getBoundingClientRect().top - content.getBoundingClientRect().bottom
            : null,
        };
      }),
    );
    for (const layout of groupLayouts) {
      expect(layout.titleSize).toBe('14px');
      expect(layout.labelColor).toBe(mutedLabelColor);
      expect(layout.contentSizes.length).toBeGreaterThan(0);
      expect([...new Set(layout.contentSizes)]).toEqual(['14px']);
      expect(layout.aligned).toBe(true);
      expect(layout.contained).toBe(true);
      if (layout.separatorGap !== null) expect(layout.separatorGap).toBeGreaterThanOrEqual(12);
    }
    await expect
      .poll(async () => {
        const bounds = await panel.boundingBox();
        return bounds ? bounds.x + bounds.width : Infinity;
      })
      .toBeLessThanOrEqual(appearance.width);
    const panelBounds = (await panel.boundingBox())!;
    expect(panelBounds.y).toBeCloseTo(0, 0);
    expect(panelBounds.height).toBeCloseTo(800, 0);
    if (appearance.width < 640) {
      expect(panelBounds.x).toBeCloseTo(0, 0);
      expect(panelBounds.width).toBeCloseTo(appearance.width, 0);
    } else if (appearance.width < 1024) {
      expect(panelBounds.width).toBeCloseTo(384, 0);
      expect(panelBounds.x).toBeCloseTo(appearance.width - 384, 0);
    }
    await expect(panel.getByRole('button', { name: '时间', exact: true })).toBeVisible();
    await expect(panel.locator('input[type="date"]')).toHaveCount(2);
    const dates = await panel.locator('input[type="date"]').evaluateAll((inputs) =>
      inputs.map((input) => ({
        y: input.getBoundingClientRect().y,
        right: input.getBoundingClientRect().right,
      })),
    );
    expect(dates[0].y).toBe(dates[1].y);
    expect(dates[1].right).toBeLessThanOrEqual(appearance.width);
    await expect(panel.getByRole('button', { name: /^(元数据|文件与归属)$/ })).toHaveCount(0);
    await expect(panel.getByRole('textbox', { name: /相机/ })).toHaveCount(0);
    const orientation = panel.getByRole('toolbar', { name: '画面方向', exact: true });
    const directionWidth = await orientation.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      available: element.parentElement!.getBoundingClientRect().width,
    }));
    expect(directionWidth.width).toBeLessThan(directionWidth.available - 16);
    await orientation.getByRole('button', { name: '竖图', exact: true }).click();
    await expect(panel.getByRole('status')).toHaveText('匹配 10 张照片');
    await expect(toolbar.getByText(/^已选择/)).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（1 组条件）');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.pathname.endsWith('/timeline') &&
            url.searchParams.get('orientation') === 'portrait',
        ),
      )
      .toBe(true);
    expect(
      [...requests]
        .reverse()
        .find((url) => url.pathname === `/api/v1${path}`)
        ?.searchParams.get('skip'),
    ).toBe('0');
    await orientation.getByRole('button', { name: '横图', exact: true }).click();
    await expect(orientation.getByRole('button', { pressed: true })).toHaveCount(2);
    await expect(panel.getByRole('status')).toHaveText('匹配 20 张照片');
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（1 组条件）');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.pathname.endsWith('/timeline') &&
            url.searchParams.getAll('orientation').join(',') === 'landscape,portrait',
        ),
      )
      .toBe(true);
    await orientation.getByRole('button', { name: '横图', exact: true }).click();
    await panel.getByRole('button', { name: '画面', exact: true }).click();
    await expect(orientation).toBeHidden();
    const collapsedSpacing = await groups.nth(2).evaluate((group) => {
      const trigger = group.querySelector('button[aria-expanded]')!.getBoundingClientRect();
      const separator = group.querySelector('[data-slot="separator"]')!.getBoundingClientRect();
      const nextTrigger = group
        .nextElementSibling!.querySelector('button[aria-expanded]')!
        .getBoundingClientRect();
      return { above: separator.top - trigger.bottom, below: nextTrigger.top - separator.bottom };
    });
    expect(collapsedSpacing.above).toBeGreaterThanOrEqual(12);
    expect(collapsedSpacing.below).toBeGreaterThanOrEqual(12);
    const resetImage = panel.getByRole('button', { name: '重置画面分组', exact: true });
    await expect(resetImage).toBeVisible();
    await expect(resetImage).toHaveText('重置');
    await expect(resetImage).toHaveAttribute('data-variant', 'ghost');
    await expect(resetImage.locator('svg.lucide-rotate-ccw')).toBeVisible();
    await panel.getByRole('button', { name: '画面', exact: true }).click();
    const makes = panel.getByRole('toolbar', { name: '相机品牌', exact: true });
    const models = panel.getByRole('toolbar', { name: '相机型号', exact: true });
    await expect(models).toHaveCount(0);
    await makes.getByRole('button', { name: 'Canon', exact: true }).click();
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（2 组条件）');
    await expect(panel.getByRole('status')).toHaveText('匹配 5 张照片');
    await expect(models.getByRole('button', { name: 'Z 6', exact: true })).toHaveCount(0);
    await models.getByRole('button', { name: 'EOS', exact: true }).click();
    await makes.getByRole('button', { name: 'Nikon', exact: true }).click();
    await expect(models.getByRole('button', { name: 'EOS', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await models.getByRole('button', { name: 'Z 6', exact: true }).click();
    await expect(makes.getByRole('button', { pressed: true })).toHaveCount(2);
    await expect(models.getByRole('button', { pressed: true })).toHaveCount(2);
    await expect(panel.getByRole('status')).toHaveText('匹配 10 张照片');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.searchParams.getAll('cameraMake').join(',') === 'Canon,Nikon' &&
            url.searchParams.getAll('cameraModel').join(',') === 'EOS,Z 6',
        ),
      )
      .toBe(true);
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（2 组条件）');
    await makes.getByRole('button', { name: 'Canon', exact: true }).click();
    await expect(models.getByRole('button', { name: 'EOS', exact: true })).toHaveCount(0);
    await expect(models.getByRole('button', { name: 'Z 6', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(panel.getByRole('status')).toHaveText('匹配 5 张照片');
    await expect
      .poll(() =>
        [...requests]
          .reverse()
          .find((url) => url.pathname === `/api/v1${path}`)
          ?.searchParams.getAll('cameraModel'),
      )
      .toEqual(['Z 6']);
    await makes.getByRole('button', { name: 'Nikon', exact: true }).click();
    await expect(models).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（1 组条件）');
    await expect(panel.getByRole('status')).toHaveText('匹配 10 张照片');
    await makes.getByRole('button', { name: 'Canon', exact: true }).click();
    await expect(models.getByRole('button', { pressed: true })).toHaveCount(0);
    await models.getByRole('button', { name: 'EOS', exact: true }).click();
    await panel.getByRole('button', { name: '重置拍摄设备分组', exact: true }).click();
    await expect(models).toHaveCount(0);
    await expect(makes.getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: '重置拍摄设备分组', exact: true })).toHaveCount(
      0,
    );
    await expect(panel.getByRole('status')).toHaveText('匹配 10 张照片');
    const shutterMin = panel.getByRole('slider', { name: '快门 起始', exact: true });
    const shutterMax = panel.getByRole('slider', { name: '快门 截止', exact: true });
    for (const name of ['ISO', '快门', '光圈']) {
      const field = panel.getByRole('group', { name, exact: true });
      await expect(field.locator('p[id$="-range"]')).toHaveText('不限');
      const labelBox = (await field.locator('[data-slot="field-label"]').boundingBox())!;
      const valueBox = (await field.locator('p[id$="-range"]').boundingBox())!;
      expect(labelBox.x + labelBox.width).toBeLessThan(valueBox.x);
      expect(
        Math.abs(labelBox.y + labelBox.height / 2 - valueBox.y - valueBox.height / 2),
      ).toBeLessThanOrEqual(1);
      await expect(field.locator('[data-slot="slider-track"]')).toHaveCSS('height', '4px');
      for (const thumb of await field.getByRole('slider').all()) {
        await expect(thumb).toHaveCSS('width', '12px');
        await expect(thumb).toHaveCSS('height', '12px');
      }
    }
    const exposureBoxes = await Promise.all(
      ['ISO', '快门', '光圈'].map((name) =>
        panel.getByRole('group', { name, exact: true }).boundingBox(),
      ),
    );
    for (let index = 1; index < exposureBoxes.length; index++) {
      const previous = exposureBoxes[index - 1]!;
      expect(exposureBoxes[index]!.y - previous.y - previous.height).toBeCloseTo(28);
    }
    await expect(panel.locator('[id$="-exposureTimeMin-hint"]')).toHaveCount(0);
    await shutterMax.press('ArrowLeft');
    await expect(shutterMax).toBeFocused();
    await expect(shutterMax).toHaveAttribute('aria-valuetext', '1 s');
    await expect
      .poll(() => requests.some((url) => url.searchParams.get('exposureTimeMax') === '1'))
      .toBe(true);
    await shutterMax.press('ArrowRight');
    await shutterMin.press('ArrowRight');
    await shutterMax.press('ArrowLeft');
    await shutterMin.press('ArrowRight');
    await shutterMax.press('ArrowLeft');
    await panel.getByRole('slider', { name: '光圈 起始', exact: true }).press('ArrowRight');
    await panel.getByRole('slider', { name: '光圈 起始', exact: true }).press('ArrowRight');
    await expect(shutterMin).toHaveAttribute('aria-valuetext', '1/1000 s');
    await expect(shutterMax).toHaveAttribute('aria-valuetext', '1/125 s');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.searchParams.get('exposureTimeMin') === '0.001' &&
            url.searchParams.get('exposureTimeMax') === '0.008' &&
            url.searchParams.get('fNumberMin') === '2.8',
        ),
      )
      .toBe(true);
    await shutterMin.press('ArrowLeft');
    await shutterMax.press('ArrowRight');
    await shutterMin.press('ArrowLeft');
    await shutterMax.press('ArrowRight');
    await panel.getByRole('slider', { name: '光圈 起始', exact: true }).press('ArrowLeft');
    await panel.getByRole('slider', { name: '光圈 起始', exact: true }).press('ArrowLeft');
    await expect(panel.getByRole('button', { name: '重置拍摄设备分组', exact: true })).toHaveCount(
      0,
    );
    const isoMin = panel.getByRole('slider', { name: 'ISO 起始', exact: true });
    const isoMax = panel.getByRole('slider', { name: 'ISO 截止', exact: true });
    const isoRange = panel.locator('p[id$="-isoMin-range"]');
    await expect(isoRange).toHaveText('不限');
    await expect(panel.getByText('不限', { exact: true })).toHaveCount(3);
    await isoMin.scrollIntoViewIfNeeded();
    const minBox = (await isoMin.boundingBox())!;
    const maxBox = (await isoMax.boundingBox())!;
    const requestCountBeforeDrag = requests.filter(
      (url) => url.pathname === `/api/v1${path}`,
    ).length;
    await page.mouse.move(minBox.x + minBox.width / 2, minBox.y - 4);
    await page.mouse.down();
    await page.mouse.move(
      minBox.x + minBox.width / 2 + (maxBox.x - minBox.x) / 3,
      minBox.y + minBox.height / 2,
      { steps: 5 },
    );
    await expect(isoMin).toHaveAttribute('aria-valuetext', '160');
    await expect(isoRange).toHaveText('160 - 不限');
    expect(requests.filter((url) => url.pathname === `/api/v1${path}`)).toHaveLength(
      requestCountBeforeDrag,
    );
    await page.mouse.up();
    await expect(isoMin).toHaveAttribute('aria-valuetext', '160');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.searchParams.get('isoMin') === '160' &&
            !url.searchParams.has('exposureTimeMin') &&
            !url.searchParams.has('exposureTimeMax') &&
            !url.searchParams.has('fNumberMin'),
        ),
      )
      .toBe(true);
    await isoMax.press('ArrowLeft');
    await isoMax.press('ArrowLeft');
    await expect(isoMax).toHaveAttribute('aria-valuetext', '800');
    await expect(isoMax).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（2 组条件）');
    await isoMax.press('ArrowLeft');
    await expect(isoRange).toHaveText('160');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.searchParams.get('isoMin') === '160' && url.searchParams.get('isoMax') === '160',
        ),
      )
      .toBe(true);
    await panel.getByRole('button', { name: '重置拍摄设备分组', exact: true }).click();
    await expect(isoMin).toHaveAttribute('aria-valuetext', '不限');
    await expect(isoMax).toHaveAttribute('aria-valuetext', '不限');
    await expect(isoRange).toHaveText('不限');
    await expect(panel.getByRole('alert')).toHaveCount(0);
    if (appearance.width >= 1024) await trigger.click();
    else await panel.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(panel).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-pressed', 'false');
    await expect(trigger).toHaveAccessibleName('筛选照片（1 组条件）');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      appearance.width,
    );
    await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(10);
    await trigger.click();
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: '画面', exact: true }).click();
    await orientation.getByRole('button', { name: '竖图', exact: true }).click();
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片');
    await expect(panel.getByRole('button', { name: '重置全部筛选', exact: true })).toHaveCount(0);
    await orientation.getByRole('button', { name: '横图', exact: true }).click();
    const resetAll = panel.getByRole('button', { name: '重置全部筛选', exact: true });
    await expect(resetAll).toHaveAttribute('data-variant', 'ghost');
    await expect(resetAll.locator('svg.lucide-rotate-ccw')).toBeVisible();
    await resetAll.click();
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片');
    await expect(panel.getByRole('status')).toHaveText('匹配 30 张照片');
    await expect(resetAll).toHaveCount(0);
    const box = await panel.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(appearance.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      appearance.width,
    );
    await page.screenshot({ path: testInfo.outputPath('photo-filters.png') });
    if (appearance.width >= 1024) {
      await page.setViewportSize({ width: 390, height: 800 });
      await expect(page.getByRole('dialog', { name: '筛选照片', exact: true })).toBeVisible();
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(panel).toBeVisible();
    }
    await panel.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(trigger).toBeFocused();
  });
}

test('photo filter camera options use the album scope and recover from loading errors', async ({
  page,
}) => {
  await mockApi(page, 3);
  let failed = true;
  const paths: string[] = [];
  await page.route('**/photos/filter-options', (route) => {
    paths.push(new URL(route.request().url()).pathname);
    return route.fulfill(
      failed
        ? { status: 500, json: { error: { message: 'Camera options unavailable' } } }
        : {
            json: {
              cameras: [{ make: 'Album only', models: [] }],
              iso: [160],
              exposureTime: [],
              fNumber: [],
            },
          },
    );
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const panel = page.getByRole('complementary', { name: '筛选照片', exact: true });
  await panel.getByRole('button', { name: '拍摄设备', exact: true }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByText('当前范围暂无相机信息。')).toHaveCount(0);
  failed = false;
  await panel.getByRole('button', { name: '重试', exact: true }).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(
    panel.getByRole('toolbar', { name: '相机品牌' }).getByRole('button', { name: 'Album only' }),
  ).toBeVisible();
  await expect(panel.getByRole('toolbar', { name: '相机型号' })).toHaveCount(0);
  await expect(panel.getByText('不限', { exact: true })).toHaveCount(1);
  const isoMin = panel.getByRole('slider', { name: 'ISO 起始', exact: true });
  const isoMax = panel.getByRole('slider', { name: 'ISO 截止', exact: true });
  await expect(isoMin).toHaveAttribute('aria-valuetext', '不限');
  await expect(isoMax).toHaveAttribute('aria-valuetext', '不限');
  await isoMin.press('ArrowRight');
  await expect(isoMin).toHaveAttribute('aria-valuetext', '160');
  await expect(panel.getByText('当前范围暂无此拍摄参数。')).toHaveCount(2);
  await panel
    .getByRole('toolbar', { name: '相机品牌' })
    .getByRole('button', { name: 'Album only' })
    .click();
  await expect(panel.getByText('当前范围暂无相机信息。')).toHaveCount(1);
  expect(new Set(paths)).toEqual(new Set(['/api/v1/albums/album001/photos/filter-options']));
});

test('photo filter sidebar moves the header and gallery together without scaling controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 30, [1.5, 0.75, 1]);
  await page.goto('/photos');
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const trigger = toolbar.getByRole('button', { name: /^筛选照片/ });
  await expect(page.locator('[data-photo-id]').first()).toBeVisible();
  const before = (await toolbar.boundingBox())!;
  const sample = page.evaluate(async () => {
    const frames: { headerRight: number; galleryRight: number; buttonWidth: number }[] = [];
    const start = performance.now();
    while (performance.now() - start < 1000) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const header = document.querySelector('main header')!.getBoundingClientRect();
      const gallery = document
        .querySelector('[data-slot="photo-gallery"]')!
        .getBoundingClientRect();
      const button = document
        .querySelector('[data-slot="action-toolbar"] button')!
        .getBoundingClientRect();
      frames.push({
        headerRight: header.right,
        galleryRight: gallery.right,
        buttonWidth: button.width,
      });
    }
    return frames;
  });
  await trigger.click();
  const frames = await sample;
  const panel = page.getByRole('complementary', { name: '筛选照片' });
  const after = (await toolbar.boundingBox())!;
  const bounds = (await panel.boundingBox())!;
  expect(before.x - after.x).toBeCloseTo(320, 0);
  expect(bounds.y).toBeCloseTo(0, 0);
  expect(bounds.height).toBeCloseTo(800, 0);
  expect(
    frames.filter((frame) => frame.galleryRight > 965 && frame.galleryRight < 1275).length,
  ).toBeGreaterThan(3);
  expect(
    Math.max(...frames.map((frame) => Math.abs(frame.headerRight - frame.galleryRight))),
  ).toBeLessThan(1);
  expect(
    Math.max(...frames.map((frame) => frame.buttonWidth)) -
      Math.min(...frames.map((frame) => frame.buttonWidth)),
  ).toBeLessThan(1);
  await panel.getByRole('button', { name: '画面', exact: true }).click();
  await panel
    .getByRole('toolbar', { name: '画面方向', exact: true })
    .getByRole('button', { name: '横图' })
    .click();
  const count = trigger.locator('span[aria-hidden="true"]');
  await expect(count).toHaveText('1');
  expect(await count.evaluate((element) => getComputedStyle(element).position)).toBe('static');
  await panel.getByRole('button', { name: '时间', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 300));
  expect((await page.locator('main header').boundingBox())!.y).toBeCloseTo(0, 0);
  await trigger.click();
  await expect(panel).toHaveCount(0);
  await expect
    .poll(async () => (await page.locator('main header').boundingBox())!.width)
    .toBeCloseTo(1280, 0);
});

test('sorts from the independent toolbar dialog and selects an entire timeline group', async ({
  page,
}) => {
  await mockApi(page, 5);
  await page.goto('/photos');
  await page.getByRole('button', { name: '排序和分组', exact: true }).click();
  const panel = page.getByRole('dialog', { name: '排序和分组' });
  await panel.getByRole('combobox', { name: '排序依据', exact: true }).click();
  const sorted = page.waitForRequest((request) => request.url().includes('orderBy=createdAt'));
  await page.getByRole('option', { name: '导入时间', exact: true }).click();
  await sorted;
  await panel.getByRole('combobox', { name: '时间分组', exact: true }).click();
  await page.getByRole('option', { name: '月', exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  const heading = page.getByRole('heading', { name: '2026年1月', exact: true });
  const checkbox = page.getByRole('checkbox', { name: '选择分组 2026年1月', exact: true });
  await expect(checkbox).toHaveCSS('opacity', '0');
  await checkbox.focus();
  await expect(checkbox).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await page.getByRole('heading', { name: '照片', exact: true }).click();
  await expect(checkbox).toHaveCSS('opacity', '0');
  await heading.hover();
  await expect(checkbox).toHaveCSS('opacity', '1');
  await expect(checkbox).toHaveCSS('width', '16px');
  expect(
    await checkbox.evaluate((element) => parseFloat(getComputedStyle(element).borderRadius)),
  ).toBeGreaterThanOrEqual(8);
  await checkbox.click();
  await expect(page.getByText('已选择：5', { exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(checkbox).toBeVisible();
  await expect(checkbox).toBeChecked();
  await checkbox.click();
  await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
});

for (const path of ['/photos', '/albums/album001']) {
  test(`selection dialogs follow their toolbar with filters open and closed in ${path}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page, 5);
    await page.goto(path);
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    const initial = (await toolbar.boundingBox())!;
    for (const filtersOpen of [true, false]) {
      await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
      await expect
        .poll(async () => {
          const bounds = (await toolbar.boundingBox())!;
          return initial.x + initial.width - bounds.x - bounds.width;
        })
        .toBeCloseTo(filtersOpen ? 320 : 0, 0);
      await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
      await expect(toolbar.locator('[data-slot="toolbar-surface"]')).toHaveCSS('transform', 'none');
      const bounds = (await toolbar.boundingBox())!;
      const labels = path === '/photos' ? ['加入相册', '删除'] : ['加入相册', '删除', '移出相册'];
      for (const label of labels) {
        const trigger = toolbar.getByRole('button', { name: label, exact: true });
        await trigger.click();
        const dialog = page.getByRole('dialog', { name: label, exact: true });
        await expect(dialog).toHaveAttribute('data-morph-origin', 'toolbar');
        await expect(dialog.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
        const panel = (await dialog.boundingBox())!;
        expect(Math.abs(panel.x + panel.width - bounds.x - bounds.width)).toBeLessThan(1);
        if (label === '加入相册') {
          await dialog.getByRole('button', { name: '新建相册', exact: true }).click();
          const create = page.getByRole('dialog', { name: '新建相册', exact: true });
          await expect(create).toBeVisible();
          await expect(create).toHaveAttribute('data-morph-origin', 'toolbar');
          await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(1);
          await create.getByRole('button', { name: '取消', exact: true }).click();
          await expect(create).toHaveCount(0);
          await expect(dialog).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(trigger).toBeFocused();
      }
      await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
    }
  });
}

test('person filter morph follows the shifted Shell bar on opening and closing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 30);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并开启' }).click();
  await expect(page.getByRole('button', { name: '关闭识别' })).toBeVisible();
  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const trigger = page.getByRole('button', { name: '添加人物', exact: true });
  await expect(trigger).toBeVisible();
  const shell = page.locator('[data-slot="shell-bar"]');
  await expect(page.locator('[data-slot="shell-dock"]')).toHaveCSS('transform', 'none');
  await page.evaluate(() => window.scrollTo(0, 300));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await trigger.scrollIntoViewIfNeeded();
  const bar = (await shell.boundingBox())!;
  const center = bar.x + bar.width / 2;
  expect(center).toBeLessThan(640);
  const selectors = {
    surfaceSelector: '[data-slot="shell-surface"]',
    panelSelector: '[data-shell-panel]',
    contentSelector: '[data-slot="shell-content"]',
  };
  const opening = await sampleSurfaceMorph(page, () => trigger.click(), selectors);
  const dialog = page.getByRole('dialog', { name: '添加人物' });
  const box = (await dialog.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(center, 0);
  const closing = await sampleSurfaceMorph(page, () => page.keyboard.press('Escape'), selectors);
  for (const frames of [opening, closing]) {
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) {
      expect(Math.abs(frame.panelCenterX - center)).toBeLessThan(2);
      expect(Math.abs(frame.panelBottom - bar.y - bar.height)).toBeLessThan(2);
    }
  }
  await expect(trigger).toBeFocused();
});

test('album photo picker fits beside the filter sidebar and aligns with its toolbar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await mockApi(page);
  await page.goto('/albums/album001');
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
  await toolbar.getByRole('button', { name: '添加照片', exact: true }).click();
  await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const bar = (await toolbar.boundingBox())!;
  const box = (await page.getByRole('dialog').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeCloseTo(bar.x + bar.width, 0);
});

test('layout and sort dialogs align with the shifted toolbar while filters are open', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 5);
  await page.goto('/photos');
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '筛选照片' })).toBeVisible();
  await expect
    .poll(async () => {
      const first = (await toolbar.boundingBox())!.x;
      await page.waitForTimeout(100);
      return Math.abs(first - (await toolbar.boundingBox())!.x);
    })
    .toBeLessThan(0.1);
  const toolbarBounds = await toolbar.boundingBox();
  expect(toolbarBounds).not.toBeNull();

  for (const label of ['照片布局', '排序和分组']) {
    await toolbar.getByRole('button', { name: label, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: label, exact: true });
    await expect(dialog).toBeVisible();
    const dialogBounds = await dialog.boundingBox();
    expect(dialogBounds).not.toBeNull();
    expect(
      Math.abs(dialogBounds!.x + dialogBounds!.width - (toolbarBounds!.x + toolbarBounds!.width)),
    ).toBeLessThan(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

for (const [action, label] of [
  ['edit', '编辑相册'],
  ['delete', '删除'],
] as const) {
  test(`album ${action} dialog follows its toolbar with filters open and closed`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page, 5);
    await page.goto('/albums/album001');
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    const trigger = toolbar.getByRole('button', { name: '更多操作', exact: true });
    await expect(trigger).toBeVisible();
    const initial = (await toolbar.boundingBox())!;

    for (const filtersOpen of [true, false]) {
      await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
      await expect
        .poll(async () => {
          const bounds = (await toolbar.boundingBox())!;
          return initial.x + initial.width - (bounds.x + bounds.width);
        })
        .toBeCloseTo(filtersOpen ? 320 : 0, 0);
      await expect
        .poll(async () => {
          const first = (await toolbar.boundingBox())!.x;
          await page.waitForTimeout(100);
          return Math.abs(first - (await toolbar.boundingBox())!.x);
        })
        .toBeLessThan(0.1);
      const bounds = (await toolbar.boundingBox())!;

      await trigger.click();
      await page.getByRole('menuitem', { name: label, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      await expect(dialog).toHaveAttribute('data-morph-origin', 'toolbar');
      await expect(dialog.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
      const panel = (await dialog.boundingBox())!;
      expect(Math.abs(panel.x + panel.width - (bounds.x + bounds.width))).toBeLessThan(1);
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toolbar).toHaveAttribute('data-expanded', 'false');
      await expect(trigger).toBeFocused();
    }
  });
}

test('keeps the dock and top-right layout panel inside a small viewport', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, 12, [1.5, 0.75, 2]);
  await page.goto('/photos');
  await loadAllPhotoPages(page, 12);
  await page.evaluate(() => window.scrollTo(0, 0));
  const navigation = page.getByRole('navigation', { name: '我的图库', exact: true });
  const navBox = await navigation.boundingBox();
  expect(navBox).not.toBeNull();
  expect(navBox!.x).toBeGreaterThanOrEqual(0);
  expect(navBox!.y + navBox!.height).toBeLessThanOrEqual(844);
  const activeLink = navigation.getByRole('link', { name: '照片', exact: true });
  expect((await activeLink.boundingBox())!.width).toBeLessThan(80);
  await page.screenshot({
    path: testInfo.outputPath('gallery-mobile.png'),
    animations: 'disabled',
    fullPage: true,
  });
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  const panel = page.getByRole('dialog');
  await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const panelBox = await panel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(panelBox!.width).toBeLessThanOrEqual(390);
  expect(panelBox!.y).toBeGreaterThanOrEqual(0);
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(844);
  expect(panelBox!.y).toBeLessThan(32);
  await page.screenshot({ path: testInfo.outputPath('layout-mobile.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeFocused();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const narrowBox = await panel.boundingBox();
  expect(narrowBox).not.toBeNull();
  expect(narrowBox!.x).toBeGreaterThanOrEqual(0);
  expect(narrowBox!.x + narrowBox!.width).toBeLessThanOrEqual(320);
  expect(narrowBox!.y + narrowBox!.height).toBeLessThanOrEqual(640);
});

test('uses matching top-right icon close buttons in photo control panels', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
    await page.goto('/settings/appearance');
    await page
      .getByRole('radio', { name: width === 320 ? '纯色' : '磨砂玻璃', exact: true })
      .check();
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: width === 320 ? '深色' : '浅色', exact: true }).click();
    await page.getByRole('link', { name: '照片', exact: true }).click();
    for (const label of ['照片布局', '排序和分组']) {
      const trigger = page.getByRole('button', { name: label, exact: true });
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      await expect(dialog.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
      const close = dialog.getByRole('button', { name: '关闭', exact: true });
      await expect(close).toHaveCount(1);
      await expect(close.locator('svg')).toHaveCount(1);
      const closeBox = (await close.boundingBox())!;
      const panelBox = (await dialog.boundingBox())!;
      const titleRight = await dialog
        .getByRole('heading', { name: label, exact: true })
        .evaluate((heading) => {
          const text = document.createRange();
          text.selectNodeContents(heading);
          return text.getBoundingClientRect().right;
        });
      await expect(close).toHaveAttribute('data-slot', 'dialog-close');
      expect(closeBox.width).toBe(16);
      expect(closeBox.width).toBe(closeBox.height);
      expect(panelBox.x + panelBox.width - closeBox.x - closeBox.width).toBeCloseTo(16, 0);
      expect(closeBox.y - panelBox.y).toBeCloseTo(16, 0);
      expect(titleRight).toBeLessThanOrEqual(closeBox.x);
      await close.focus();
      await expect(close).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

test('keeps toolbar panel close buttons anchored throughout opening and scrolling', async ({
  page,
}) => {
  await mockApi(page);
  for (const [width, height, reducedMotion] of [
    [1280, 800, 'no-preference'],
    [390, 320, 'no-preference'],
    [320, 640, 'reduce'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion });
    await page.goto('/photos');
    for (const label of ['照片布局', '排序和分组']) {
      const trigger = page.getByRole('button', { name: label, exact: true });
      await expect(page.locator('[data-slot="toolbar-surface"]')).toHaveCSS('transform', 'none');
      const samples = page.evaluate(async () => {
        const frames: { right: number; top: number; scale: number; height: number }[] = [];
        const start = performance.now();
        while (performance.now() - start < 1000) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const panel = document.querySelector<HTMLElement>('[data-toolbar-panel]');
          const close = panel
            ?.closest('[role="dialog"]')
            ?.querySelector<HTMLElement>('[data-slot="dialog-close"]');
          if (!panel || !close) continue;
          const panelBox = panel.getBoundingClientRect();
          const closeBox = close.getBoundingClientRect();
          frames.push({
            right: panelBox.right - closeBox.right,
            top: closeBox.top - panelBox.top,
            scale: closeBox.width / close.offsetWidth,
            height: panelBox.height,
          });
        }
        return frames;
      });
      await trigger.click();
      const frames = await samples;
      expect(frames.length).toBeGreaterThan(5);
      const resting = frames.at(-1)!;
      if (reducedMotion === 'no-preference') {
        expect(
          frames.some((frame) => frame.height < resting.height - 5),
          `${label} at ${width}px must sample the opening morph`,
        ).toBe(true);
      }
      expect(frames.filter((frame) => Math.abs(frame.right - resting.right) > 2)).toEqual([]);
      expect(frames.filter((frame) => Math.abs(frame.top - resting.top) > 2)).toEqual([]);
      expect(frames.filter((frame) => Math.abs(frame.scale - 1) > 0.05)).toEqual([]);
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      const close = dialog.getByRole('button', { name: '关闭', exact: true });
      const beforeScroll = await close.boundingBox();
      await dialog.locator('[data-slot="toolbar-panel-body"]').evaluate((body) => {
        body.scrollTop = body.scrollHeight;
      });
      expect(await close.boundingBox()).toEqual(beforeScroll);
      await close.click();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

for (const language of ['zh', 'en'] as const) {
  test(`reset controls follow changes and preserve other scopes in ${language}`, async ({
    page,
  }) => {
    const labels =
      language === 'zh'
        ? {
            layout: '照片布局',
            resetLayout: '重置布局',
            square: '方形',
            rows: '等高',
            sort: '排序和分组',
            resetSort: '重置排序和分组',
            fields: [
              ['排序依据', '拍摄时间', '导入时间'],
              ['排序方向', '从新到旧', '从旧到新'],
              ['时间分组', '不分组', '月'],
            ],
            filter: '筛选照片',
            resetImage: '重置画面分组',
            reset: '重置',
            portrait: '竖图',
            resetAll: '重置全部筛选',
            close: '关闭',
            empty: '没有匹配的照片',
          }
        : {
            layout: 'Photo layout',
            resetLayout: 'Reset layout',
            square: 'Square',
            rows: 'Justified',
            sort: 'Sort and group',
            resetSort: 'Reset sorting and grouping',
            fields: [
              ['Sort by', 'Date taken', 'Date added'],
              ['Order', 'Newest first', 'Oldest first'],
              ['Timeline', 'No grouping', 'Month'],
            ],
            filter: 'Filter photos',
            resetImage: 'Reset Image filters',
            reset: 'Reset',
            portrait: 'Portrait',
            resetAll: 'Reset all filters',
            close: 'Close',
            empty: 'No matching photos',
          };
    await page.setViewportSize({ width: 320, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((language) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { language }, version: 0 }),
      );
    }, language);
    await mockApi(page);
    await page.goto('/photos');
    const dialog = page.getByRole('dialog');
    const resetLayout = dialog.getByRole('button', { name: labels.resetLayout, exact: true });
    await page.getByRole('button', { name: labels.layout, exact: true }).click();
    await expect(resetLayout).toHaveCount(0);
    for (const slider of await dialog.getByRole('slider').all()) {
      const original = await slider.getAttribute('aria-valuenow');
      await slider.press('ArrowRight');
      await expect(resetLayout).toBeVisible();
      await expect(resetLayout).toHaveAttribute('data-variant', 'ghost');
      await expect(resetLayout.locator('svg.lucide-rotate-ccw')).toBeVisible();
      await resetLayout.click();
      await expect(slider).toHaveAttribute('aria-valuenow', original!);
      await expect(resetLayout).toHaveCount(0);
    }
    await dialog.getByRole('button', { name: labels.square, exact: true }).click();
    await expect(resetLayout).toBeVisible();
    await dialog.getByRole('button', { name: labels.rows, exact: true }).click();
    await expect(resetLayout).toHaveCount(0);
    await dialog.getByRole('button', { name: labels.square, exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: labels.sort, exact: true }).click();
    const resetSort = dialog.getByRole('button', { name: labels.resetSort, exact: true });
    await expect(resetSort).toHaveCount(0);
    for (const [field, original, changed] of labels.fields) {
      const select = dialog.getByRole('combobox', { name: field, exact: true });
      await select.click();
      await page.getByRole('option', { name: changed, exact: true }).click();
      await expect(resetSort).toBeVisible();
      await expect(resetSort).toHaveAttribute('data-variant', 'ghost');
      await expect(resetSort.locator('svg.lucide-rotate-ccw')).toBeVisible();
      const box = (await resetSort.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(
        await resetSort.evaluate((element) => element.scrollWidth <= element.clientWidth),
      ).toBe(true);
      await resetSort.click();
      await expect(select).toHaveText(original);
      await expect(resetSort).toHaveCount(0);
      await select.click();
      await page.getByRole('option', { name: changed, exact: true }).click();
      await select.click();
      await page.getByRole('option', { name: original, exact: true }).click();
      await expect(resetSort).toHaveCount(0);
    }
    await dialog.getByRole('button', { name: labels.close, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: labels.layout, exact: true }).click();
    await expect(dialog.getByRole('button', { name: labels.square, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await resetLayout.click();
    await expect(resetLayout).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: labels.filter, exact: true }).click();
    await expect(dialog.getByRole('button', { name: labels.resetAll, exact: true })).toHaveCount(0);
    await dialog
      .getByRole('button', { name: language === 'zh' ? '画面' : 'Image', exact: true })
      .click();
    await dialog.getByRole('button', { name: labels.portrait, exact: true }).click();
    const resetImage = dialog.getByRole('button', { name: labels.resetImage, exact: true });
    await expect(resetImage).toHaveText(labels.reset);
    await expect(resetImage).toBeInViewport();
    await dialog.getByRole('button', { name: labels.close, exact: true }).click();
    await expect(page.getByText(labels.empty, { exact: true })).toBeVisible();
    const resetEmpty = page.getByRole('button', { name: labels.resetAll, exact: true });
    await expect(resetEmpty).toHaveAttribute('data-variant', 'ghost');
    await expect(resetEmpty.locator('svg.lucide-rotate-ccw')).toBeVisible();
    await resetEmpty.click();
    await expect(resetEmpty).toHaveCount(0);
    await expect(page.locator('[data-photo-id]')).toHaveCount(2);
  });
}

test('scrolls layout and sorting controls inside short toolbar panels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 320 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { arrangement: 'square', order: 'asc' }, version: 0 }),
    );
  });
  await mockApi(page);
  await page.goto('/photos');
  for (const label of ['照片布局', '排序和分组']) {
    await page.getByRole('button', { name: label, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const body = dialog.locator('[data-slot="toolbar-panel-body"]');
    await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
    expect(
      await body.evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBeGreaterThan(0);
    await expect(body).toHaveCSS('overflow-y', 'auto');
    const reset = dialog.getByRole('button', {
      name: label === '照片布局' ? '重置布局' : '重置排序和分组',
      exact: true,
    });
    await reset.scrollIntoViewIfNeeded();
    expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const bounds = await reset.boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(320);
    await reset.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: label, exact: true })).toBeFocused();
  }
});

async function sampleSurfaceMorph(
  page: Page,
  action: () => Promise<unknown>,
  {
    surfaceSelector = '[data-slot="toolbar-surface"]',
    panelSelector = '[data-toolbar-panel]',
    contentSelector = '[data-slot="toolbar-content"]',
  } = {},
) {
  const samples = page.evaluate(
    async ({ surfaceSelector, panelSelector, contentSelector }) => {
      const frames: {
        sourceHeight: number;
        panelHeight: number;
        panelY: number;
        panelBottom: number;
        panelRight: number;
        panelCenterX: number;
        textScale: number;
        sourceOpacity: number;
        sourceScale: number;
        closeOutside: boolean;
        closeScale: number;
      }[] = [];
      const start = performance.now();
      while (performance.now() - start < 1000) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const source = document.querySelector(surfaceSelector);
        const panel = document.querySelector(panelSelector);
        const heading = panel?.querySelector('h2');
        const sourceContent = source?.parentElement?.querySelector<HTMLElement>(contentSelector);
        const close = panel
          ?.closest('[role="dialog"]')
          ?.querySelector<HTMLElement>('[data-slot="dialog-close"]');
        if (source && panel && heading && sourceContent) {
          const sourceBox = source.getBoundingClientRect();
          const panelBox = panel.getBoundingClientRect();
          frames.push({
            sourceHeight: sourceBox.height,
            panelHeight: panelBox.height,
            panelY: panelBox.y,
            panelBottom: panelBox.bottom,
            panelRight: panelBox.right,
            panelCenterX: panelBox.x + panelBox.width / 2,
            textScale: heading.getBoundingClientRect().height / heading.offsetHeight,
            sourceOpacity: Number(getComputedStyle(sourceContent).opacity),
            sourceScale: sourceContent.getBoundingClientRect().height / sourceContent.offsetHeight,
            closeOutside:
              !!close &&
              Number(getComputedStyle(close.parentElement!).opacity) > 0.1 &&
              close.getBoundingClientRect().top < panelBox.top - 1,
            closeScale: close ? close.getBoundingClientRect().width / close.offsetWidth : 1,
          });
        }
      }
      return frames;
    },
    { surfaceSelector, panelSelector, contentSelector },
  );
  await action();
  return samples;
}

for (const [width, theme, material, reducedMotion] of [
  [1280, 'light', 'glass', 'no-preference'],
  [320, 'dark', 'solid', 'no-preference'],
  [390, 'light', 'glass', 'reduce'],
] as const) {
  test(`morphs source dialogs from the shell at ${width}px with ${theme} ${material} ${reducedMotion}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 812 });
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript(
      ({ theme, material }) => {
        localStorage.setItem('theme', theme);
        localStorage.setItem(
          'day-r-preferences',
          JSON.stringify({ state: { material }, version: 0 }),
        );
      },
      { theme, material },
    );
    await mockApi(page, 2, undefined, ['/photos/2025']);
    await page.goto('/settings/sources');
    await expect(page.getByRole('list', { name: '已配置的内容源' })).toBeVisible();
    const shell = page.locator('[data-slot="shell-bar"]');
    const content = page.locator('[data-slot="shell-content"]');
    const source = page.locator('[data-slot="shell-surface"]');
    const selectors = {
      surfaceSelector: '[data-slot="shell-surface"]',
      panelSelector: '[data-shell-panel]',
      contentSelector: '[data-slot="shell-content"]',
    };
    for (const [label, triggerLabel] of [
      ['新增内容源', '新增内容源'],
      ['移除内容源', '移除内容源「/photos/2025」'],
    ]) {
      const trigger = page.getByRole('button', { name: triggerLabel, exact: true });
      await expect(source).toHaveCSS('transform', 'none');
      const sourceBox = (await source.boundingBox())!;
      const shellBox = await shell.boundingBox();
      const opening = await sampleSurfaceMorph(page, () => trigger.click(), selectors);
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      const panel = dialog.locator('[data-shell-panel]');
      await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
      await expect(panel).toBeVisible();
      const panelBox = (await panel.boundingBox())!;
      const panelBottom = panelBox.y + panelBox.height;
      expect(panelBox.x).toBeGreaterThanOrEqual(0);
      expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(width);
      expect(Math.abs(panelBottom - sourceBox.y - sourceBox.height)).toBeLessThanOrEqual(2);
      if (reducedMotion === 'no-preference') {
        expect(
          opening.some(
            (frame) =>
              frame.panelHeight > sourceBox.height + 5 && frame.panelHeight < panelBox.height - 5,
          ),
        ).toBe(true);
      }
      expect(
        opening.filter(
          (frame) =>
            Math.abs(frame.panelBottom - panelBottom) > 2 ||
            Math.abs(frame.panelCenterX - width / 2) > 2 ||
            Math.abs(frame.textScale - 1) > 0.05 ||
            frame.closeOutside ||
            Math.abs(frame.closeScale - 1) > 0.05,
        ),
      ).toEqual([]);
      await expect(shell).toHaveAttribute('data-expanded', 'true');
      await expect(content).toHaveJSProperty('inert', true);
      await expect(content).toHaveAttribute('aria-hidden', 'true');
      expect(await shell.boundingBox()).toEqual(shellBox);
      await expect(panel).toHaveCSS(
        'backdrop-filter',
        material === 'glass' ? 'blur(24px)' : 'none',
      );
      if (label === '新增内容源') {
        const originalPanel = await panel.elementHandle();
        await dialog.getByRole('button', { name: '/photos', exact: true }).click();
        await expect(panel).toHaveCSS('transform', 'none');
        const pickerHeight = (await panel.boundingBox())!.height;
        const changingStep = await sampleSurfaceMorph(
          page,
          () => dialog.getByRole('button', { name: '添加此目录', exact: true }).click(),
          selectors,
        );
        const confirmation = page.getByRole('dialog', { name: '替换子内容源', exact: true });
        await expect(confirmation).toBeVisible();
        await expect(confirmation).toHaveAttribute('data-morph-origin', 'shell');
        await expect(
          confirmation.getByRole('heading', { name: '替换子内容源', exact: true }),
        ).toBeFocused();
        await expect(page.getByRole('dialog', { includeHidden: true })).toHaveCount(1);
        await expect(page.locator('[data-shell-panel]')).toHaveCount(1);
        expect(await originalPanel!.evaluate((element) => element.isConnected)).toBe(true);
        await expect(shell).toHaveAttribute('data-expanded', 'true');
        await expect(content).toHaveJSProperty('inert', true);
        const confirmationHeight = (await confirmation.locator('[data-shell-panel]').boundingBox())!
          .height;
        if (reducedMotion === 'no-preference') {
          expect(
            changingStep.some(
              (frame) =>
                frame.panelHeight > Math.min(pickerHeight, confirmationHeight) + 5 &&
                frame.panelHeight < Math.max(pickerHeight, confirmationHeight) - 5,
            ),
          ).toBe(true);
        }
        expect(
          changingStep.filter(
            (frame) =>
              Math.abs(frame.panelBottom - panelBottom) > 2 ||
              Math.abs(frame.textScale - 1) > 0.05 ||
              frame.closeOutside ||
              Math.abs(frame.closeScale - 1) > 0.05 ||
              frame.sourceOpacity > 0.01,
          ),
        ).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(confirmation).toHaveCount(0);
        await expect(dialog.getByRole('button', { name: '添加此目录', exact: true })).toBeFocused();
        expect(await originalPanel!.evaluate((element) => element.isConnected)).toBe(true);
        await originalPanel!.dispose();
      }
      await page.screenshot({
        path: testInfo.outputPath(`${label}-shell.png`),
        animations: 'disabled',
      });
      const closing = await sampleSurfaceMorph(
        page,
        () => page.keyboard.press('Escape'),
        selectors,
      );
      if (reducedMotion === 'no-preference') {
        expect(
          closing.some(
            (frame) => frame.sourceOpacity > 0.1 && frame.sourceHeight > sourceBox.height + 5,
          ),
        ).toBe(true);
      }
      expect(closing.filter((frame) => Math.abs(frame.sourceScale - 1) > 0.05)).toEqual([]);
      await expect(dialog).toHaveCount(0);
      await expect(shell).toHaveAttribute('data-expanded', 'false');
      await expect(content).toHaveJSProperty('inert', false);
      await expect(trigger).toBeFocused();
      expect(await shell.boundingBox()).toEqual(shellBox);
    }
    await page.getByRole('link', { name: '照片', exact: true }).click();
    await expect(page).toHaveURL(/\/photos$/);
  });
}

test('keeps shell dialog controls usable in a short viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 320 });
  await mockApi(page);
  await page.goto('/settings/sources');
  const trigger = page.getByRole('button', { name: '新增内容源', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '新增内容源', exact: true });
  const panel = dialog.locator('[data-shell-panel]');
  await expect(panel).toHaveCSS('transform', 'none');
  const bounds = (await panel.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(320);
  const body = panel.locator('[data-slot="toolbar-panel-body"]');
  expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  const close = dialog.getByRole('button', { name: '关闭', exact: true });
  const beforeScroll = await close.boundingBox();
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await close.boundingBox()).toEqual(beforeScroll);
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('anchors source removal to the shell after scrolling and restores the row trigger', async ({
  page,
}) => {
  await mockApi(
    page,
    2,
    undefined,
    Array.from({ length: 30 }, (_, index) => `/photos/source-${index}`),
  );
  await page.goto('/settings/sources');
  const trigger = page.getByRole('button', {
    name: '移除内容源「/photos/source-29」',
    exact: true,
  });
  await trigger.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  const dock = (await page.locator('[data-slot="shell-bar"]').boundingBox())!;
  const frames = await sampleSurfaceMorph(page, () => trigger.click(), {
    surfaceSelector: '[data-slot="shell-surface"]',
    panelSelector: '[data-shell-panel]',
    contentSelector: '[data-slot="shell-content"]',
  });
  expect(frames.length).toBeGreaterThan(5);
  expect(frames.filter((frame) => Math.abs(frame.panelBottom - dock.y - dock.height) > 2)).toEqual(
    [],
  );
  await page
    .getByRole('dialog', { name: '移除内容源', exact: true })
    .getByRole('button', { name: '取消', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('morphs the scrolled top-right toolbar into a panel and back without moving navigation', async ({
  page,
}) => {
  await mockApi(page, 60);
  await page.goto('/photos');
  await loadAllPhotoPages(page, 60);
  await page.evaluate(() => window.scrollTo(0, 600));
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const sourceBox = await toolbar.boundingBox();
  const navigation = page.getByRole('navigation');
  const navBox = await navigation.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  const opening = await sampleSurfaceMorph(page, () =>
    page.getByRole('button', { name: '照片布局', exact: true }).click(),
  );
  const panel = page.getByRole('dialog');
  const panelBox = await panel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(panelBox!.y).toBeCloseTo(sourceBox!.y, 0);
  expect(panelBox!.x + panelBox!.width).toBeCloseTo(sourceBox!.x + sourceBox!.width, 0);
  expect(
    opening.some(
      (frame) =>
        frame.panelHeight > sourceBox!.height + 5 && frame.panelHeight < panelBox!.height - 5,
    ),
  ).toBe(true);
  expect(opening.every((frame) => Math.abs(frame.panelY - sourceBox!.y) < 2)).toBe(true);
  expect(opening.filter((frame) => Math.abs(frame.textScale - 1) > 0.05)).toEqual([]);
  const closing = await sampleSurfaceMorph(page, () => page.keyboard.press('Escape'));
  expect(
    closing.some(
      (frame) => frame.sourceOpacity > 0.1 && frame.sourceHeight > sourceBox!.height + 5,
    ),
  ).toBe(true);
  expect(closing.filter((frame) => Math.abs(frame.sourceScale - 1) > 0.05)).toEqual([]);
  expect(
    closing.some(
      (frame) =>
        frame.sourceHeight > sourceBox!.height + 5 && frame.sourceHeight < panelBox!.height - 5,
    ),
  ).toBe(true);
  await expect(panel).toHaveCount(0);
  await expect(toolbar).toHaveAttribute('data-expanded', 'false');
  await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeFocused();
  expect(await navigation.boundingBox()).toEqual(navBox);
  const restored = await toolbar.boundingBox();
  expect(restored).toEqual(sourceBox);
  for (const label of ['照片布局', '排序和分组']) {
    const trigger = page.getByRole('button', { name: label, exact: true });
    await trigger.click();
    await expect(toolbar).toHaveAttribute('data-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(toolbar).toHaveAttribute('data-expanded', 'false');
    await expect(trigger).toBeFocused();
  }
});

test('morphs viewer album and delete dialogs from its own action toolbar', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true, includeHidden: true });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  const toolbar = viewer.locator('[data-slot="action-toolbar"]');
  await expect(toolbar).toHaveCount(1);
  const navigation = page.locator('nav');
  const dock = await navigation.boundingBox();
  const sourceSelector = '[role="dialog"] [data-slot="toolbar-surface"]';
  for (const detailsOpen of [true, true, false]) {
    const detailsTrigger = viewer.locator('button[aria-expanded][aria-pressed]');
    if (((await detailsTrigger.getAttribute('aria-expanded')) === 'true') !== detailsOpen) {
      await detailsTrigger.click();
      await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS(
        'width',
        `${page.viewportSize()!.width - (detailsOpen ? 320 : 0)}px`,
      );
    }
    const source = (await toolbar.boundingBox())!;
    for (const label of ['加入相册', '删除']) {
      const trigger = viewer.getByRole('button', { name: label, exact: true });
      const opening = await sampleSurfaceMorph(page, () => trigger.click(), {
        surfaceSelector: sourceSelector,
      });
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      const panel = dialog.locator('[data-toolbar-panel]');
      await expect(panel).toBeVisible();
      await expect(toolbar).toHaveAttribute('data-expanded', 'true');
      const box = (await panel.boundingBox())!;
      expect(box.y).toBeLessThan(32);
      expect(box.x + box.width).toBeCloseTo(source.x + source.width, 0);
      expect(
        Math.max(...opening.map((frame) => Math.abs(frame.panelRight - source.x - source.width))),
      ).toBeLessThan(2);
      expect(
        opening.some(
          (frame) => frame.panelHeight > source.height + 5 && frame.panelHeight < box.height - 5,
        ),
      ).toBe(true);
      expect(opening.every((frame) => frame.panelY < source.y + 2)).toBe(true);
      const closing = await sampleSurfaceMorph(page, () => page.keyboard.press('Escape'), {
        surfaceSelector: sourceSelector,
      });
      expect(
        Math.max(...closing.map((frame) => Math.abs(frame.panelRight - source.x - source.width))),
      ).toBeLessThan(2);
      expect(
        closing.some(
          (frame) => frame.sourceOpacity > 0.1 && frame.sourceHeight > source.height + 5,
        ),
      ).toBe(true);
      expect(closing.filter((frame) => Math.abs(frame.sourceScale - 1) > 0.05)).toEqual([]);
      expect(
        closing.some(
          (frame) => frame.sourceHeight > source.height + 5 && frame.sourceHeight < box.height - 5,
        ),
      ).toBe(true);
      await expect(dialog).toHaveCount(0);
      await expect(toolbar).toHaveAttribute('data-expanded', 'false');
      await expect(trigger).toBeFocused();
      await expect(viewer).toBeVisible();
      await expect(viewer.locator('[data-slot="photo-details-panel"]')).toHaveCount(
        detailsOpen ? 1 : 0,
      );
      expect(await navigation.boundingBox()).toEqual(dock);
      expect(await toolbar.boundingBox()).toEqual(source);
    }
  }
  await expect(viewer.locator('[data-slot="photo-details-panel"]')).toHaveCount(0);
  await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS(
    'width',
    `${page.viewportSize()!.width}px`,
  );
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const bounds = (await picker.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(640);
  const membership = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/albums/album001/photos'),
  );
  await picker.getByRole('button', { name: /Weekend/ }).click();
  expect((await membership).postDataJSON()).toEqual({ photoIds: ['p0000001'] });
  await expect(picker).toHaveCount(0);
  await expect(viewer).toBeVisible();
});

test('respects reduced motion and can repeatedly dismiss toolbar panels outside or with Escape', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/photos');
  for (const label of ['照片布局', '排序和分组']) {
    const trigger = page.getByRole('button', { name: label, exact: true });
    await trigger.click();
    const panel = page.getByRole('dialog');
    const surface = page.locator('[data-toolbar-panel]');
    await expect(surface).toHaveCSS('transform', 'none');
    const box = await panel.boundingBox();
    expect(await surface.boundingBox()).toEqual(box);
    await page.mouse.click(16, 200);
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page.locator('[data-slot="toolbar-content"]')).toHaveCSS('opacity', '1');
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});
