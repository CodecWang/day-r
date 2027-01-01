import { type Page } from '@playwright/test';

export const date = '2026-01-02T03:04:05.000Z';

export const newSource = (path: string) => ({ path, enabled: true, exclusions: [] as string[] });

export const version = (id: number, revision = 1) => ({ id, revision });

export const savedSource = (path: string, id: number) => ({
  ...newSource(path),
  ...version(id),
  lastScannedAt: null,
});

export const albumDefaults = { featured: false, startDate: null, endDate: null };

export const smallAvif = Buffer.from(
  'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAD0AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAALQAAAB4AAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAABFbWRhdBIACgk4Haz7tICGg0gyLhgbCYwSgAPKAAAAAAAQTGMMlAUD01SMbCM8kcmoddBMYwyUBQPTVIxsIzyRyao=',
  'base64',
);

export const photo = (index: number, ratio = 1.5) => ({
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

export async function mockApi(
  page: Page,
  count: number | ((take: number) => number) = 2,
  ratios?: readonly number[],
  sourcePaths = ['/photos'],
  locations: Record<string, { lat: number; lng: number }> = {},
) {
  const createPhotos = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...photo(index + 1, ratios?.length ? ratios[index % ratios.length] : 1.5),
    }));
  let generated = typeof count === 'number';
  let photos = createPhotos(typeof count === 'number' ? count : 0);
  const trashed = new Map<string, (typeof photos)[number]>();
  const tags = [
    { tagId: 'tag00001', name: '旅行' },
    { tagId: 'tag00002', name: '风景' },
  ];
  const favorites = new Set<string>();
  const attributes = new Map<string, { rating: number | null; tagIds: string[] }>();
  const getAttributes = (id: string) => attributes.get(id) ?? { rating: null, tagIds: [] };
  const detailAttributes = (id: string) => ({
    favorite: favorites.has(id),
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
  let semantic = { enabled: false, paused: false, installed: false, records: 0 };
  let recognition = {
    enabled: false,
    model: 'standard',
    installed: [] as string[],
    active: null as string | null,
    error: null,
    busy: false,
    total: 2,
    processed: 0,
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
    if (path === '/shared') return respond([]);
    if (path === '/libraries') {
      return respond({
        currentId: 1,
        libraries: [
          {
            id: 1,
            name: 'Default',
            role: 'OWNER',
            memberCount: 1,
            memberInitials: ['OW'],
            sources: contentSources.sources.map(({ path, enabled }) => ({
              label: path.split('/').at(-1) || '/',
              enabled,
              managed: false,
            })),
          },
        ],
      });
    }
    if (path === '/libraries/members') {
      return respond({
        userId: 1,
        members: [{ userId: 1, username: 'owner', role: 'OWNER' }],
        invitations: [],
      });
    }
    if (path === '/storage/locations') {
      return respond({
        defaultRoot: '/photos',
        roots: [
          {
            path: '/photos',
            displayPath: '/photos',
            writable: true,
            available: true,
            freeBytes: 123456789,
          },
        ],
      });
    }
    if (path === '/auth/session') {
      return respond({
        setupRequired: false,
        user: { username: 'owner', role: 'OWNER', systemAdmin: true },
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      });
    }
    if (path === '/trash/photos/count') return respond({ count: 0 });
    if (path === '/map/points') return respond({ total: photos.length, points: [] });
    if (path === '/map/source') return respond(null);
    if (path === '/people/settings/clear-preview') {
      return respond({ faces: 4, people: 2 });
    }
    if (path === '/semantic/parse') {
      const q = url.searchParams.get('q');
      if (q?.startsWith('去年在合肥'))
        return respond({
          ...(q.includes('狗狗') && { q: '狗狗' }),
          place: '合肥',
          timelineFrom: '2025-01-01',
          timelineTo: '2025-12-31',
        });
      return respond({ q });
    }
    if (path === '/semantic') {
      if (method === 'PATCH') {
        const { action } = request.postDataJSON();
        semantic = {
          enabled: !['disable', 'reset'].includes(action),
          paused: action === 'pause',
          installed: true,
          records: action === 'reset' ? 0 : photos.length,
        };
        if (action === 'download')
          return respond({
            enabled: false,
            paused: false,
            downloadBytes: 153000000,
            total: photos.length,
            indexed: 0,
            failed: 0,
            error: null,
          });
      }
      return respond({
        ...semantic,
        total: photos.length,
        indexed: semantic.records,
        failed: 0,
        error: null,
      });
    }
    if (path === '/people/settings') {
      if (method === 'POST') {
        const body = request.postDataJSON();
        const enabled = body.action === 'enable';
        recognition = { ...recognition, enabled };
        if (enabled) {
          recognition.model = body.model;
          recognition.active = body.model;
          recognition.installed = [body.model];
          recognition.processed = recognition.total;
        } else if (body.action === 'uninstall') {
          recognition.installed = [];
        } else if (body.action === 'clear') {
          recognition.active = null;
          recognition.processed = 0;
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
    if (path === '/photos/activity') return respond([]);
    if (path === '/photos/library-stats')
      return respond({
        photos: 12,
        addedThisMonth: 3,
        albums: 2,
        inAlbums: 9,
        favorites: 2,
        people: 3,
        namedPeople: 1,
        cameras: [],
      });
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
        if (body.favorite === true) favorites.add(id);
        if (body.favorite === false) favorites.delete(id);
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
    if (path === '/photos/upload/preflight') return respond({ conflicts: [] });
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
    if (path === '/storage/resources') {
      return respond({
        models: { detector: 232589, standard: 38696353, light: 0, semantic: 308418015 },
        maps: { tiles: 64000000, boundaries: 3000000, freeBytes: 8000000000 },
      });
    }
    if (path === '/storage/summary') {
      return respond({
        files: 12,
        bytes: 12000000,
        duplicateFiles: 2,
        duplicateBytes: 2000000,
        movableBytes: 1000000,
        previews: {
          libraryLogicalBytes: 4000000,
          installationLogicalBytes: 11000000,
          installationIndexedBytes: 6000000,
          installationSavedBytes: 5000000,
        },
      });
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
        writable: true,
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
      const scoped =
        url.searchParams.get('scope') === 'pinned'
          ? albums.filter((album) => album.pinned)
          : albums;
      const items = scoped.slice(skip, skip + take);
      return respond({
        total: scoped.length,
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
      for (const item of photos) if (ids.includes(item.photoId)) trashed.set(item.photoId, item);
      photos = photos.filter((item) => !ids.includes(item.photoId));
      return respond({ count: ids.length });
    }
    if (path === '/trash/photos/restore') {
      const ids: string[] = request.postDataJSON().photoIds;
      const restored = [...trashed.values()].filter((item) => ids.includes(item.photoId));
      for (const item of restored) trashed.delete(item.photoId);
      photos = [...photos, ...restored].sort((a, b) => a.photoId.localeCompare(b.photoId));
      return respond({ count: restored.length });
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
      const hybrid = url.searchParams.get('mode') === 'hybrid' && url.searchParams.has('q');
      const ranked =
        (hybrid || url.searchParams.get('mode') === 'semantic') && url.searchParams.has('q');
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
        const favorite = url.searchParams.get('favorite');
        if (favorite !== null && favorite !== String(favorites.has(item.photoId))) return false;
        const q = url.searchParams.get('q')?.toLowerCase();
        return (
          (ranked ||
            !q ||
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
      if (hybrid && !semantic.enabled)
        return respond({
          groups: [],
          total: 0,
          skip,
          take,
          visualUnavailable: true,
        });
      if (ranked) filtered.reverse();
      const items = filtered.slice(skip, skip + take);
      const timeline = ranked ? 'none' : url.searchParams.get('timeline');
      return respond({
        total: filtered.length,
        skip,
        take,
        ...(picker && {
          memberCount: membership.size,
          memberPhotoIds: items
            .filter((item) => membership.has(item.photoId))
            .map((item) => item.photoId),
        }),
        groups: items.length
          ? [
              {
                title: hybrid
                  ? 'visual'
                  : timeline === 'none'
                    ? ''
                    : timeline === 'day'
                      ? '2026-01-02'
                      : timeline === 'year'
                        ? '2026'
                        : '2026-01',
                photos: items.map((item) => ({ ...item, favorite: favorites.has(item.photoId) })),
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
              captureTimeSource: 'exif',
              cameraMake: 'Test',
              cameraModel: 'Camera',
              iso: 100,
              exposureTime: 0.008,
              fNumber: 2.8,
              gpsLatitude: locations[item.photoId]?.lat ?? 0,
              gpsLongitude: locations[item.photoId]?.lng ?? 0,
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
