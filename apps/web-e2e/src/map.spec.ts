import { expect, test } from '@playwright/test';

import { mockApi, photo } from './support/mock-api';

test('switching offline updates an open details map even when both sources credit OpenStreetMap', async ({
  page,
  context,
}) => {
  const location = { lat: 31.2, lng: 121.5 };
  const hash = 'a'.repeat(64);
  const settings = await context.newPage();
  const requests: string[] = [];
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  for (const tab of [page, settings]) {
    await mockApi(tab, 1, undefined, undefined, { p0000001: location });
    await tab.route('**/api/v1/map/packages', (route) =>
      route.fulfill({
        json: { catalogSource: 'custom', installed: [], catalog: [], freeBytes: 10000 },
      }),
    );
    await tab.route('**/api/v1/map/source', (route) =>
      route.fulfill({
        json: {
          id: 'local',
          name: 'Shanghai',
          sha256: hash,
          minzoom: 0,
          maxzoom: 15,
          bounds: [-180, -85, 180, 85],
          attribution: '© OpenStreetMap contributors · Protomaps',
        },
      }),
    );
    await tab.route(/tile\.openstreetmap\.org\/|\/api\/v1\/map\/tiles\//, (route) => {
      requests.push(route.request().url());
      return route.fulfill({
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: image,
      });
    });
  }
  await settings.goto('/settings/map');
  const mode = settings.getByRole('combobox', { name: '地图来源' });
  await mode.click();
  await settings.getByRole('option', { name: '在线地图', exact: true }).click();
  await settings.getByRole('combobox', { name: '地图服务' }).click();
  await settings.getByRole('option', { name: 'OpenStreetMap', exact: true }).click();
  await settings.getByRole('button', { name: '确认并启用在线地图' }).click();
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect
    .poll(() => requests.some((url) => url.startsWith('https://tile.openstreetmap.org/')))
    .toBe(true);
  await expect(page.getByText('在线地图', { exact: true })).toBeVisible();
  await mode.click();
  await settings.getByRole('option', { name: '离线地图', exact: true }).click();
  await expect(page.getByText(/Protomaps/)).toBeVisible();
  await expect(page.getByText('离线地图', { exact: true })).toBeVisible();
  await expect
    .poll(() => requests.some((url) => url.includes(`/api/v1/map/tiles/${hash}/`)))
    .toBe(true);
  const viewer = page.getByRole('dialog', { name: '照片信息' });
  await viewer.press('i');
  await expect(page.getByText(/Protomaps/)).toHaveCount(0);
  requests.length = 0;
  await viewer.press('i');
  await expect(page.getByText(/Protomaps/)).toBeVisible();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  expect(requests.every((url) => url.includes(`/api/v1/map/tiles/${hash}/`))).toBe(true);
});

test('online maps require consent, persist across all views and can be switched off by a viewer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const location = { lat: 31.2, lng: 121.5 };
  await mockApi(page, 1, undefined, undefined, { p0000001: location });
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({
      json: {
        total: 1,
        points: [{ photoId: 'p0000001', ...location, rating: null }],
      },
    }),
  );
  const tiles: string[] = [];
  const serverRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/map/packages')) serverRequests.push(request.url());
  });
  await page.route(
    /^https:\/\/(tile\.openstreetmap\.org|a\.tile\.opentopomap\.org|custom\.example\.invalid)\//,
    (route) => {
      tiles.push(new URL(route.request().url()).host);
      return route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64',
        ),
      });
    },
  );
  const mode = page.getByRole('combobox', { name: '地图来源' });
  const service = page.getByRole('combobox', { name: '地图服务' });
  const enable = page.getByRole('button', { name: '确认并启用在线地图' });
  await page.goto('/settings/map');
  await mode.click();
  await page.getByRole('option', { name: '在线地图', exact: true }).click();
  await service.click();
  await page.getByRole('option', { name: 'OpenStreetMap', exact: true }).click();
  await expect(page.getByText(/tile\.openstreetmap\.org/)).toBeVisible();
  expect(tiles).toEqual([]);
  await enable.click();
  await page.goto('/explore');
  await expect.poll(() => tiles.length).toBeGreaterThan(0);
  await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
  await page.getByRole('link', { name: '在地图中查看' }).click();
  await expect(page.getByRole('button', { name: '切换为离线地图' })).toBeVisible();
  await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
  await page.getByRole('link', { name: '地图来源' }).click();
  await service.click();
  await page.getByRole('option', { name: '自定义地图服务' }).click();
  await page.getByLabel('数据来源及署名').fill('Example attribution');
  const url = page.getByLabel('瓦片地址');
  await url.fill('http://custom.example.invalid/{z}/{x}/{y}.png');
  await expect(enable).toHaveCount(0);
  await url.fill('https://custom.example.invalid/{z}/{x}/{y}.png');
  await expect(enable).toBeEnabled();
  expect(tiles).not.toContain('custom.example.invalid');
  await enable.click();
  await page.goto('/explore/map');
  await expect.poll(() => tiles).toContain('custom.example.invalid');
  await expect(page.getByText('Example attribution')).toBeVisible();
  await page.getByRole('button', { name: '切换为离线地图' }).click();
  await expect(page.getByText('Example attribution')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.maplibregl-marker img')).toBeVisible();
  await expect(page.getByText('Example attribution')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '地图来源' })).toBeVisible();
  expect(serverRequests).toEqual([]);
});

test('searching the local catalog reveals off-page regions without downloading', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockApi(page);
  const catalog = Array.from({ length: 12 }, (_, i) => ({
    id: `cn-${i}`,
    name: i === 11 ? '浙江省 · 杭州市' : `City ${i}`,
    version: '1',
    bytes: 2000,
    sha256: 'b'.repeat(64),
    kind: 'tiles',
    attribution: 'Map data',
    url: `https://github.com/example/source/releases/download/1/${i}.pmtiles`,
  }));
  catalog.unshift({ ...catalog[0], kind: 'boundaries', id: 'gb-chn', name: '中国 ADM1–3' });
  const actions: string[] = [];
  await page.route('**/api/v1/map/packages', (route) => {
    actions.push(route.request().method());
    return route.fulfill({
      json: { catalogSource: 'builtin', catalog, installed: [], freeBytes: 10000 },
    });
  });
  await page.goto('/settings/map');
  const install = page.getByRole('button', { name: '安装', exact: true });
  await expect(install).toHaveCount(10);
  await expect(page.getByText(/Natural Earth.*OpenStreetMap/)).toBeVisible();
  await expect(page.getByText(/中国 ADM1–3/)).toHaveCount(0);
  await page.getByRole('tab', { name: '地点识别' }).click();
  await expect(page.getByText(/geoBoundaries gbOpen.*2017–2019/)).toBeVisible();
  await expect(page.getByText(/中国 ADM1–3/)).toBeVisible();
  await expect(page.getByText(/Natural Earth/)).toHaveCount(0);
  await expect(install).toHaveCount(1);
  await page.getByRole('tab', { name: '离线地图' }).click();
  await page.getByRole('searchbox').fill('杭州');
  await expect(install).toHaveCount(1);
  await install.click();
  await expect(page.getByRole('dialog').getByText(/11\.pmtiles/)).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();
  expect(actions).toEqual(['GET']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('map settings show downloaded bytes against the package size', async ({ page }) => {
  await mockApi(page);
  const job = { id: 'region', received: 1000, bytes: 4000, state: 'downloading' };
  await page.route('**/api/v1/map/packages', (route) =>
    route.fulfill({
      json: { catalogSource: 'custom', catalog: [], installed: [], freeBytes: 9000000, job },
    }),
  );
  await page.route('**/api/v1/map/packages/progress', (route) => route.fulfill({ json: job }));
  await page.goto('/settings/map');
  const progress = page.getByRole('progressbar', { name: /region/ });
  await expect(progress).toHaveAttribute('value', '1000');
  await expect(progress).toHaveAttribute('max', '4000');
});

test('map settings require download consent and support local import on a compact screen', async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  const entry = {
    id: 'region',
    name: 'Region',
    kind: 'tiles',
    version: '2026',
    bytes: 4000,
    sha256: 'a'.repeat(64),
    url: 'https://download.example.invalid/region.pmtiles',
    attribution: 'Map provider',
  };
  const actions: string[] = [];
  const installed: object[] = [];
  const state = () => ({
    catalogSource: 'custom',
    catalog: [entry],
    installed,
    freeBytes: 9000000,
  });
  await page.route('**/api/v1/map/packages', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      actions.push(body.action);
      if (body.action === 'download') {
        expect(body).toMatchObject({
          id: entry.id,
          sha256: entry.sha256,
          url: entry.url,
          bytes: entry.bytes,
        });
        const { url, ...meta } = entry;
        expect(url).toBe(body.url);
        installed.push({ ...meta, active: true });
      } else if (body.action === 'remove') installed.pop();
    }
    await route.fulfill({ json: state() });
  });
  await page.route('**/api/v1/map/import?*', async (route) => {
    const request = route.request();
    const meta = Object.fromEntries(new URL(request.url()).searchParams);
    expect(meta.kind).toBe('boundaries');
    expect(request.headers()['content-type']).toBe('application/octet-stream');
    expect(meta.bytes).toBe(String(Buffer.byteLength('test boundaries')));
    // WebKit does not expose file-backed request bodies to Playwright interception.
    if (browserName === 'chromium')
      expect(request.postDataBuffer()?.toString()).toBe('test boundaries');
    installed.push({ ...meta, bytes: Number(meta.bytes), active: true, sha256: 'b'.repeat(64) });
    actions.push('import');
    await route.fulfill({ json: state() });
  });
  await page.goto('/settings');
  await page.getByRole('link', { name: '地图', exact: true }).click();
  await expect(page.getByText(/maps\/catalog\.json/)).toBeVisible();
  const install = page.getByRole('button', { name: '安装', exact: true });
  await install.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/https:\/\/download.example.invalid/)).toBeVisible();
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toHaveCount(0);
  expect(actions).toEqual([]);
  await install.click();
  await dialog.getByRole('button', { name: '确认下载并安装' }).click();
  await expect(page.getByText(/Region · 离线地图 · 使用中/)).toBeVisible();
  await page.getByRole('button', { name: '卸载', exact: true }).click();
  await dialog.getByRole('button', { name: '卸载' }).click();
  await expect(install).toBeVisible();
  await page.getByLabel('导入本地文件').setInputFiles({
    name: 'area.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from('test boundaries'),
  });
  await page.getByLabel('数据来源及署名').fill('Local data');
  expect(actions).toEqual(['download', 'remove']);
  await page.getByRole('button', { name: '上传并安装' }).click();
  await expect(page.getByText(/area.geojson · 行政区边界 · 使用中/)).toBeVisible();
  await expect(page.getByRole('tab', { name: '地点识别' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: '离线地图' }).click();
  await expect(page.getByText(/area.geojson/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('local PMTiles are requested only from DayR and credited on the map', async ({ page }) => {
  await mockApi(page);
  const hash = 'a'.repeat(64);
  const requests: string[] = [];
  await page.route('**/api/v1/map/source', (route) =>
    route.fulfill({
      json: {
        id: 'local',
        name: 'Local',
        sha256: hash,
        minzoom: 0,
        maxzoom: 5,
        bounds: [-180, -85, 180, 85],
        attribution: 'Local map credit',
      },
    }),
  );
  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({
      json: { total: 1, points: [{ photoId: 'p0000001', lat: 31, lng: 121, rating: null }] },
    }),
  );
  await page.route('**/api/v1/map/tiles/**', (route) => {
    requests.push(route.request().url());
    return route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  });
  await page.goto('/explore/map');
  await expect(page.getByText('Local map credit')).toBeVisible();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  expect(
    requests.every((url) =>
      url.startsWith(`${new URL(page.url()).origin}/api/v1/map/tiles/${hash}/`),
    ),
  ).toBeTruthy();
  await expect(page.getByText(/地图不可用/)).toHaveCount(0);
  await page.route('**/api/v1/map/packages', (route) =>
    route.fulfill({
      json: { catalogSource: 'custom', catalog: [], installed: [], freeBytes: 10000 },
    }),
  );
  await page.getByRole('link', { name: '地图来源' }).click();
  await page.getByRole('combobox', { name: '地图来源' }).click();
  await page.getByRole('option', { name: '内置基础地图' }).click();
  requests.length = 0;
  await page.goto('/explore');
  await expect(page.locator('.maplibregl-marker img')).toBeVisible();
  await expect(page.getByText('Local map credit')).toHaveCount(0);
  expect(requests).toHaveLength(0);
});

test('city collection, album and date filters survive reopening the map', async ({ page }) => {
  await mockApi(page, 3);
  const points = [1, 2, 3].map((id) => ({
    photoId: photo(id).photoId,
    lat: 30,
    lng: 120 + id,
    rating: null,
    place: {
      province: '浙江省',
      city: id === 3 ? '宁波市' : '杭州市',
      district: id === 3 ? '鄞州区' : '西湖区',
    },
  }));
  await page.route('**/api/v1/map/points*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const filtered =
      params.get('albumId') === 'album001' && params.get('timelineFrom') === '2026-01-01';
    return route.fulfill({
      json: { placesEnabled: true, total: 3, points: filtered ? points.slice(0, 1) : points },
    });
  });
  await page.goto('/explore');
  await page.getByRole('searchbox', { name: '搜索城市或省份' }).fill('杭州');
  await expect(page.getByRole('link', { name: /宁波市/ })).toHaveCount(0);
  await page.getByRole('link', { name: /杭州市/ }).click();
  await expect(page.locator('[data-photo]')).toHaveCount(2);
  await page.getByRole('button', { name: /^筛选照片/ }).click();
  const panel = page.locator('[data-slot="photo-filter-panel"]');
  await panel.getByRole('combobox').first().click();
  await page.getByRole('option', { name: 'Weekend' }).click();
  const dates = panel.getByRole('button', { name: '时间', exact: true });
  if ((await dates.getAttribute('aria-expanded')) === 'false') await dates.click();
  await panel.locator('input[type=date]').first().fill('2026-01-01');
  await expect(page.locator('[data-photo]')).toHaveCount(1);
  await expect(page).toHaveURL(/timelineFrom=2026-01-01/);
  await expect(page.locator('.maplibregl-marker img')).toBeVisible();
  await page.goto('/explore/map');
  await expect(page).toHaveURL(/albumId=album001/);
  await expect(page.locator('[data-photo]')).toHaveCount(1);
  await page
    .getByRole('button', { name: /重置.*筛选/ })
    .first()
    .click();
  await expect(page.locator('[data-photo]')).toHaveCount(3);
});

test('details link focuses the map without putting GPS in the URL', async ({ page }) => {
  const here = { lat: 31.2, lng: 121.5 };
  await mockApi(page, 2, undefined, undefined, { p0000001: here });
  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({
      json: {
        total: 2,
        points: [
          { photoId: 'p0000001', ...here, rating: null },
          { photoId: 'p0000002', lat: 20, lng: -120, rating: null },
        ],
      },
    }),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  const link = page.getByRole('link', { name: /在地图中查看/ });
  await expect(link.locator('canvas')).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/explore\/map\?focus=p0000001$/);
  await expect(page.locator('[data-photo]')).toHaveCount(1);
  await expect(page.locator('[data-photo]')).toHaveAttribute('data-photo', 'p0000001');
  await page.getByRole('button', { name: '显示所有地点' }).click();
  await expect(page.locator('[data-photo]')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('.maplibregl-marker img')).toHaveCount(2);
  await expect(page.locator('[data-photo]')).toHaveCount(2);
});

test('Explore maps a photo group, opens the viewer and keeps the location list', async ({
  page,
}) => {
  await mockApi(page, 3);
  const points = [1, 2, 3].map((id) => ({
    photoId: photo(id).photoId,
    lat: 31.2,
    lng: id === 3 ? 12 : 121.5,
    rating: id === 2 ? 5 : null,
  }));
  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({ json: { total: 4, points } }),
  );
  await page.goto('/explore');
  await expect(page.getByText('4 张照片中有 3 张可定位')).toBeVisible();
  await page.getByRole('link', { name: '在地图中查看' }).click();
  const group = page.getByRole('button', { name: '2 张照片', exact: true });
  await expect(group.locator('img')).toHaveAttribute('alt', '照片 p0000002');
  await group.click();
  await expect(
    page.getByText('此位置 · 2 张', { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  const list = page.locator('aside');
  await expect(list.locator('[data-photo]')).toHaveCount(2);
  await list.getByRole('button', { name: '照片 p0000001' }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息' });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(viewer.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(list.locator('[data-photo]')).toHaveCount(2);
  await page.getByRole('button', { name: '显示所有地点' }).click();
  await expect(list.locator('[data-photo]')).toHaveCount(3);
});

test('compact map can expand and collapse the list without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await mockApi(page);
  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({
      json: {
        total: 2,
        points: [{ photoId: photo(1).photoId, lat: 0, lng: -20, rating: null }],
      },
    }),
  );
  await page.goto('/explore/map');
  const handle = page.getByRole('button', { name: /调整照片列表高度/ });
  await handle.click();
  await expect(page.locator('[data-photo]')).toBeVisible();
  await handle.click();
  await expect(page.locator('[data-photo]')).toBeHidden();
  await page.reload();
  await expect(handle).toBeVisible();
  await expect(page.locator('[data-photo]')).toBeHidden();
  await handle.click();
  await expect(page.locator('[data-photo]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
