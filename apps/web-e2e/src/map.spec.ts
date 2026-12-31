import { expect, test, type Locator } from '@playwright/test';

import { tabIntoScroller } from './support/helpers';
import { date, mockApi, photo } from './support/mock-api';

async function openSelect(trigger: Locator) {
  await trigger.scrollIntoViewIfNeeded();
  const button = await trigger.boundingBox();
  await trigger.click();
  const list = trigger.page().getByRole('listbox');
  await expect(list).toBeVisible();
  await expect
    .poll(async () => {
      const popup = await list.boundingBox();
      return (
        !!button &&
        !!popup &&
        (popup.y >= button.y + button.height || popup.y + popup.height <= button.y)
      );
    })
    .toBe(true);
}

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
  const current = settings.getByRole('definition');
  await expect(current).toHaveText('离线地图 · Shanghai');
  await expect(settings.getByText(/可安装多个数据包/)).toBeVisible();
  await expect(settings.getByRole('heading', { name: '离线底图数据包' })).toHaveCount(0);
  await settings.getByRole('radio', { name: '在线地图', exact: true }).click();
  await expect(settings.getByText(/地图细节取决于服务商的覆盖范围/)).toBeVisible();
  await expect(current).toHaveText('离线地图 · Shanghai');
  await settings.getByRole('combobox', { name: '地图服务' }).click();
  await settings.getByRole('option', { name: 'OpenStreetMap', exact: true }).click();
  await settings.getByRole('button', { name: '确认并启用在线地图' }).click();
  await expect(current).toHaveText('在线地图 · tile.openstreetmap.org');
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect
    .poll(() => requests.some((url) => url.startsWith('https://tile.openstreetmap.org/')))
    .toBe(true);
  await expect(page.getByText('在线地图', { exact: true })).toBeVisible();
  await settings.getByRole('radio', { name: '离线地图', exact: true }).click();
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
  const service = page.getByRole('combobox', { name: '地图服务' });
  const enable = page.getByRole('button', { name: '确认并启用在线地图' });
  await page.goto('/settings/map');
  await expect(page.getByRole('tab', { name: '行政区边界' })).toHaveCount(0);
  await page.getByRole('radio', { name: '在线地图', exact: true }).click();
  await openSelect(service);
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
  await expect(page.locator('[data-slot="map-browser"]')).toBeVisible();
  await expect(page.getByRole('button', { name: '切换为离线地图' })).toHaveCount(0);
  await expect(page.getByText('tile.openstreetmap.org', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeVisible();
  await page.getByRole('link', { name: '地图来源' }).click();
  await service.click();
  await page.getByRole('option', { name: '自定义地图服务' }).click();
  await expect(enable).toBeDisabled();
  const credit = page.getByLabel('数据来源及署名');
  const url = page.getByLabel('瓦片地址');
  await expect(url).toHaveAttribute('aria-invalid', 'false');
  await credit.fill('   ');
  await expect(credit).toHaveAccessibleDescription('请填写数据来源及署名。');
  await credit.fill('Example attribution');
  await url.fill('bad');
  await expect(url).toHaveAccessibleDescription(/请输入有效的瓦片地址/);
  await url.fill('http://custom.example.invalid/{z}/{x}/{y}.png');
  await expect(url).toHaveAccessibleDescription(/请使用 HTTPS 地址/);
  await url.fill('https://custom.example.invalid/{x}/{y}.png');
  await expect(url).toHaveAccessibleDescription(/瓦片地址需包含/);
  await expect(enable).toBeDisabled();
  await url.fill('https://custom.example.invalid/{z}/{x}/{y}.png');
  await expect(url).toHaveAttribute('aria-invalid', 'false');
  await expect(enable).toBeEnabled();
  expect(tiles).not.toContain('custom.example.invalid');
  await enable.click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/explore/map');
  await expect.poll(() => tiles).toContain('custom.example.invalid');
  await expect(page.getByText('Example attribution')).toBeVisible();
  const toolbar = await page.locator('header [data-slot="toolbar-surface"]').boundingBox();
  const tile = await page.locator('aside [data-photo]').first().boundingBox();
  expect(tile!.y - toolbar!.y - toolbar!.height).toBeCloseTo(10, 1);
  await page.getByRole('link', { name: '地图来源' }).click();
  await page.getByRole('radio', { name: '离线地图', exact: true }).click();
  await page.goto('/explore/map');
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
  const sources = page.getByRole('tabpanel', { name: '地图来源' });
  await expect(sources.getByRole('radio', { name: '离线地图' })).toBeChecked();
  await sources.getByRole('radio', { name: '内置基础地图' }).click();
  await expect(page.getByRole('region', { name: '离线底图数据包' })).toHaveCount(0);
  await expect(sources.getByText(/不显示街道和建筑/)).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByText(/中国 ADM1–3/)).toHaveCount(0);
  await page.getByRole('tab', { name: '行政区边界' }).click();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '行政区边界' })).toHaveCount(0);
  await expect(page.getByText(/geoBoundaries gbOpen.*2017–2019/)).toBeVisible();
  await expect(page.getByText(/Natural Earth/)).toHaveCount(0);
  const picker = page.getByRole('combobox', { name: '搜索地区、拼音或行政区代码' });
  await expect(install).toHaveCount(0);
  await picker.fill('中国');
  await page.getByRole('option', { name: /中国 ADM1–3/ }).click();
  await expect(install).toBeVisible();
  await page.getByRole('tab', { name: '地图来源' }).click();
  await expect(sources.getByRole('radio', { name: '内置基础地图' })).toBeChecked();
  await expect(picker).toHaveCount(0);
  await sources.getByRole('radio', { name: '离线地图' }).click();
  await expect(page.getByText(/Natural Earth.*OpenStreetMap/)).toBeVisible();
  await expect(install).toHaveCount(0);
  await picker.fill('杭州');
  await page.getByRole('option', { name: /浙江省 · 杭州市/ }).click();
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
  await page.getByRole('radio', { name: '在线地图' }).click();
  await expect(page.getByRole('region', { name: '离线底图数据包' })).toHaveCount(0);
  await expect(progress).toBeVisible();
  await page.route('**/api/v1/map/packages/progress', (route) =>
    route.fulfill({
      json: { ...job, state: 'failed', error: 'Map package checksum mismatch' },
    }),
  );
  await expect(page.getByText(/地图数据包校验失败/)).toBeVisible();
});

test('long package titles wrap clear of the close control without narrowing the description', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  const item = {
    id: 'region',
    kind: 'tiles',
    name: '华东地区离线底图超长名称省市区县测试数据包',
    version: '2026',
    bytes: 4000,
    attribution: 'Provider',
    sha256: 'c'.repeat(64),
    active: true,
  };
  await page.route('**/api/v1/map/packages', (route) =>
    route.fulfill({
      json: { catalog: [], catalogSource: 'custom', installed: [item], freeBytes: 9000000 },
    }),
  );
  await page.goto('/settings/map');
  await page.getByRole('button', { name: '卸载', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-shell-panel]')).toHaveCSS('transform', 'none');
  const title = dialog.getByRole('heading');
  const close = dialog.getByRole('button', { name: '关闭', exact: true });
  const description = dialog.locator('[data-slot="dialog-description"]');
  const heading = (await title.boundingBox())!;
  const button = (await close.boundingBox())!;
  const body = (await description.boundingBox())!;
  expect(heading.height).toBeGreaterThanOrEqual(48);
  expect(heading.x + heading.width).toBeLessThanOrEqual(button.x - 8);
  expect(body.width).toBeGreaterThan(heading.width);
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
  const installed: { active: boolean; bytes: number; sha256: string }[] = [];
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
      } else if (body.action === 'select') {
        expect(body.id).toBeNull();
        installed[0].active = false;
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
  await page.getByRole('combobox', { name: '搜索地区、拼音或行政区代码' }).fill('Region');
  await page.getByRole('option', { name: /Region/ }).click();
  await install.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/https:\/\/download.example.invalid/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(install).toBeFocused();
  await install.press('Enter');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(install).toBeFocused();
  expect(actions).toEqual([]);
  await page.route(
    '**/api/v1/map/packages',
    (route) =>
      route.fulfill({
        status: 400,
        json: { error: { code: 'INVALID_REQUEST', message: 'Invalid map package metadata' } },
      }),
    { times: 1 },
  );
  await install.click();
  await dialog.getByRole('button', { name: '确认下载并安装' }).click();
  await expect(dialog.getByRole('alert')).toContainText('地图数据包无效');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(page.getByText(/地图数据包无效/)).toHaveCount(0);
  await install.click();
  await dialog.getByRole('button', { name: '确认下载并安装' }).click();
  await expect(page.getByText('Region · 使用中')).toBeVisible();
  await expect(page.getByRole('button', { name: '使用', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '停用', exact: true }).click();
  await expect(page.getByRole('button', { name: '使用', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '卸载', exact: true }).click();
  await dialog.getByRole('button', { name: '卸载' }).click();
  await expect(page.locator('#map-packages')).toBeFocused();
  await expect(page.getByRole('combobox', { name: '搜索地区、拼音或行政区代码' })).toBeVisible();
  const local = page.getByRole('button', { name: '导入本地文件' });
  await local.click();
  await expect(dialog.getByRole('button', { name: '上传并安装' })).toBeDisabled();
  await dialog.getByLabel('数据包文件').setInputFiles({
    name: 'wrong-tab.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from('not a map'),
  });
  await expect(dialog.getByLabel('数据包文件')).toHaveAccessibleDescription(/请选择非空/);
  await expect(dialog.getByLabel('数据包文件')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('tab', { name: '行政区边界' }).click();
  await local.click();
  await expect(dialog.getByLabel('数据包文件')).toHaveAttribute('accept', '.geojson');
  await expect(dialog.getByLabel('数据包文件')).toHaveValue('');
  await dialog.getByLabel('数据来源及署名').fill('  ');
  await expect(dialog.getByLabel('数据来源及署名')).toHaveAccessibleDescription(
    '请填写数据来源及署名。',
  );
  await dialog.getByLabel('数据包文件').setInputFiles({
    name: 'area.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from('test boundaries'),
  });
  await page
    .getByLabel('数据来源及署名')
    .fill('Local data · OpenStreetMap contributors · Administrative boundaries · '.repeat(4));
  expect(actions).toEqual(['download', 'select', 'remove']);
  await page.getByRole('button', { name: '上传并安装' }).click();
  await expect(dialog).toHaveCount(0);
  const boundary = page.getByText('area.geojson · 使用中');
  await expect(boundary).toBeVisible();
  const remove = page.getByRole('button', { name: '卸载', exact: true });
  expect((await remove.boundingBox())!.y).toBeCloseTo((await boundary.boundingBox())!.y, 0);
  await expect(page.getByRole('tab', { name: '行政区边界' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('tab', { name: '地图来源' }).click();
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
  await page.getByRole('radio', { name: '内置基础地图' }).click();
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
  const city = page.getByRole('link', { name: /杭州市/ });
  const shade = () =>
    city
      .locator('img')
      .evaluate((image) => getComputedStyle(image.parentElement!, '::after').opacity);
  await city.hover();
  await expect.poll(shade).toBe('0.06');
  await page.mouse.down();
  await expect.poll(shade).toBe('0.12');
  await page.mouse.up();
  await expect(page.locator('[data-photo]')).toHaveCount(2);
  const filter = page.getByRole('button', { name: /^筛选照片/ });
  await expect(filter).toHaveText('1');
  await page.keyboard.press('f');
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await expect(filter).toHaveAttribute('data-variant', 'secondary');
  const panel = page.locator('[data-slot="photo-filter-panel"]');
  await openSelect(panel.getByRole('combobox').first());
  await page.getByRole('option', { name: 'Weekend' }).click();
  const dates = panel.getByRole('button', { name: '时间', exact: true });
  if ((await dates.getAttribute('aria-expanded')) === 'false') await dates.click();
  await panel.locator('input[type=date]').first().fill('2026-01-01');
  await expect(page.locator('[data-photo]')).toHaveCount(1);
  await expect(page).toHaveURL(/timelineFrom=2026-01-01/);
  await expect(filter).toHaveText('3');
  await expect(page.locator('.maplibregl-marker img')).toBeVisible();
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/explore$/);
  await expect(page.getByRole('searchbox', { name: '搜索城市或省份' })).toHaveValue('杭州');
  await expect(city).toBeFocused();
  await page.goto('/explore/map');
  await expect(page).toHaveURL(/albumId=album001/);
  await expect(page.locator('[data-photo]')).toHaveCount(1);
  await page.keyboard.press('f');
  await expect(panel).toBeVisible();
  await page.keyboard.press('f');
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('r');
  await expect(filter).toHaveText('3');
  await page.getByRole('button', { name: '重置全部筛选', exact: true }).click();
  await expect(filter).toHaveAccessibleName('筛选照片');
  await expect(page.locator('[data-photo]')).toHaveCount(3);
});

test('wide map scrolls only photos and returns to the originating viewer', async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 1024, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const here = { lat: -35.67624, lng: -121.5 };
  await mockApi(page, 60, undefined, undefined, { p0000001: here });
  const points = Array.from({ length: 60 }, (_, i) => ({
    photoId: photo(i + 1).photoId,
    ...here,
    rating: null,
  }));
  await page.route('**/api/v1/map/points*', (route) =>
    route.fulfill({ json: { total: points.length, points } }),
  );
  await page.goto('/photos');
  const galleryTile = page.locator('[data-photo-id]').first();
  await expect(galleryTile).toBeVisible();
  const topGap = await galleryTile.evaluate(
    (tile) =>
      tile.getBoundingClientRect().top -
      document.querySelector('header [data-slot="toolbar-surface"]')!.getBoundingClientRect()
        .bottom,
  );
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  const details = page.locator('[data-slot="photo-details-panel"]');
  const link = details.getByRole('link', { name: '在地图中查看' });
  await expect(link).toBeVisible();
  await expect(details.getByText('拍摄位置')).toHaveCSS('font-variant-numeric', 'normal');
  const pathCopy = await details.getByRole('button', { name: '复制文件路径' }).boundingBox();
  const copy = details.getByRole('button', { name: '复制坐标', exact: true });
  expect(await copy.boundingBox()).toMatchObject({
    x: pathCopy?.x,
    width: pathCopy?.width,
    height: pathCopy?.height,
  });
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => sessionStorage.setItem('copied', text) },
    });
  });
  await copy.click();
  await expect(details.getByRole('button', { name: '已复制坐标' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe(
    `${here.lat}, ${here.lng}`,
  );
  await expect(copy).toBeVisible();
  await expect(details.getByText('35.6762° S, 121.5000° W')).toHaveCSS(
    'font-variant-numeric',
    'tabular-nums',
  );
  expect(await link.evaluate((el) => el.clientWidth)).toBe(
    await details
      .locator('.overflow-y-auto')
      .first()
      .evaluate((el) => el.clientWidth),
  );
  const origin = page.url();
  await link.click();
  const map = page.locator('[data-slot="map-browser"]');
  await expect(map.locator('header [data-slot="action-toolbar"]')).toBeVisible();
  await expect(map.locator('header [data-slot="action-toolbar"]')).toContainText(
    '当前区域 · 60 张',
  );
  expect(await map.locator('aside .overflow-y-auto').boundingBox()).toMatchObject({
    y: 0,
    height: 720,
  });
  expect(await map.locator('header').boundingBox()).toMatchObject({ x: 0, width: 1024 });
  await expect(map.locator('header .glass:has(h1)')).toHaveCount(0);
  await expect(map.locator('header')).toHaveCSS('--scrim-strength', '1');
  const canvas = page.locator('.maplibregl-canvas');
  await expect(canvas).toBeVisible();
  await map.getByRole('button', { name: '缩小地图' }).focus();
  await tabIntoScroller(map.locator('aside .overflow-y-auto'), browserName);
  const first = map.locator('aside [data-photo]').first();
  await expect(first.locator('button')).toBeFocused();
  await expect(first).not.toHaveCSS('box-shadow', 'none');
  const toolbar = await map.locator('header [data-slot="toolbar-surface"]').boundingBox();
  expect(topGap).toBeCloseTo(10, 1);
  expect((await first.boundingBox())!.y - toolbar!.y - toolbar!.height).toBeCloseTo(topGap, 1);
  await expect(first).toHaveCSS('border-radius', '0px');
  await expect(map.locator('aside .grid')).toHaveCSS('gap', '2px');
  await map.locator('[data-photo]').last().scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      map
        .locator('[data-photo]')
        .last()
        .evaluate((tile) => tile.getBoundingClientRect().bottom),
    )
    .toBeCloseTo(720, 0);
  expect(
    await map.locator('aside .overflow-y-auto').evaluate((el) => el.scrollTop),
  ).toBeGreaterThan(0);
  expect(await canvas.boundingBox()).toMatchObject({ y: 0, height: 720 });
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(720);
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(origin);
  await expect(page.locator('[data-viewer-image="p0000001"]')).toBeVisible();
});

test('map viewer refocuses identical photo and city links without losing filters', async ({
  page,
}) => {
  await mockApi(page, 2);
  const place = { country: '中国', province: '江苏省 (Jiangsu Province)', city: 'Shuzhoushi' };
  const city = Object.values(place).join(' · ');
  const points = [1, 2].map((id) => ({
    photoId: photo(id).photoId,
    lat: 31.2,
    lng: id === 1 ? 121.5 : -120,
    rating: null,
    place,
  }));
  await page.route('**/api/v1/map/points*', (route) =>
    route.fulfill({ json: { total: 2, points } }),
  );
  await page.route('**/api/v1/photos/p0000001', (route) =>
    route.fulfill({
      json: {
        ...photo(1),
        rating: null,
        files: [],
        tags: [],
        fileSize: null,
        width: null,
        height: null,
        modifiedTime: date,
        timelineLocal: date.slice(0, 19),
        place,
        exif: {
          shotTime: null,
          shotOffsetMinutes: null,
          cameraMake: null,
          cameraModel: null,
          iso: null,
          exposureTime: null,
          fNumber: null,
          gpsLatitude: 31.2,
          gpsLongitude: 121.5,
        },
      },
    }),
  );
  await page.goto(
    `/explore/map?albumId=album001&city=${encodeURIComponent(city)}&timelineFrom=2026-01-01`,
  );
  const tiles = page.locator('aside [data-photo]');
  const viewer = page.getByRole('dialog', { name: '照片信息' });
  const details = viewer.locator('[data-slot="photo-details-panel"]');
  const first = page.locator('aside [data-photo="p0000001"]');
  await expect(tiles).toHaveCount(2);
  for (const focus of [false, true, true, false]) {
    await first.locator('button').click();
    await expect(viewer).toBeVisible();
    await expect(first).toHaveCSS('box-shadow', 'none');
    if (!(await details.isVisible()))
      await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
    await details.getByRole('link', { name: focus ? '在地图中查看' : /Shuzhoushi/ }).click();
    await expect(viewer).toHaveCount(0);
    await expect(tiles).toHaveCount(focus ? 1 : 2);
    const params = new URL(page.url()).searchParams;
    expect(params.get('albumId')).toBe('album001');
    expect(params.get('timelineFrom')).toBe('2026-01-01');
    expect(params.get('city')).toBe(city);
    expect(params.get('focus')).toBe(focus ? 'p0000001' : null);
    if (focus) {
      await page.getByRole('button', { name: '显示所有地点' }).click();
      await expect(tiles).toHaveCount(2);
    }
  }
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
  await expect(page.locator('[data-slot="photo-details-panel"] canvas')).toBeVisible();
  await expect(page.getByText('31.2000° N, 121.5000° E')).toBeVisible();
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
  const openMap = page.getByRole('link', { name: '在地图中查看' });
  await expect(openMap).toBeVisible();
  const people = page.getByRole('region', { name: '人物' });
  await expect(people.getByText(/启用人脸识别后，就能按人物浏览照片/)).toBeVisible();
  await expect(people.getByRole('link', { name: '前往设置' })).toHaveAttribute(
    'href',
    '/settings/people',
  );
  await expect(page.locator('[data-slot="empty"]')).toHaveCount(0);
  await expect(page.getByText('4 张照片中有 3 张可定位')).toHaveCount(0);
  await openMap.click();
  await expect(page.getByText('4 张照片中有 3 张可定位')).toBeVisible();
  const group = page.getByRole('button', { name: '2 张照片', exact: true });
  await expect(group.locator('img')).toHaveAttribute('alt', '照片 p0000002');
  await group.click();
  const toggle = page.locator('header').getByRole('button', { name: /收起照片列表/ });
  await expect(toggle).toHaveText('此位置 · 2 张');
  await expect(toggle.getByText('· 2 张')).toHaveCSS('font-size', '14px');
  await expect(toggle.locator('svg')).toHaveCSS('width', '16px');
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

test('wide list toggles independently of the compact panel without resetting the map', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 720 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, 2);
  const points = [1, 2].map((id) => ({
    photoId: photo(id).photoId,
    lat: 31.2,
    lng: 121.5,
    rating: null,
  }));
  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({ json: { total: 2, points } }),
  );
  await page.goto('/explore/map');
  const map = page.locator('[data-slot="map-browser"]');
  const toggle = map.locator('header').getByRole('button', { name: /照片列表/ });
  const list = map.locator('aside');
  const canvas = map.locator('.maplibregl-canvas');
  await expect(canvas).toHaveCSS('width', '880px');
  const original = await canvas.elementHandle();
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(list).toBeHidden();
  await expect(canvas).toHaveCSS('width', '1200px');
  await map.getByRole('button', { name: '放大地图' }).click();
  const zoom = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem('day-r-preferences') ?? '{}').state?.mapView?.zoom,
    );
  await expect.poll(zoom).toBeGreaterThan(5);
  const previousZoom = await zoom();
  await page.setViewportSize({ width: 800, height: 720 });
  await expect(list).toBeVisible();
  await expect(list).toHaveCSS('height', '288px');
  await expect(canvas).toHaveCSS('width', '800px');
  await expect(canvas).toHaveCSS('height', '432px');
  await list.evaluate((element) => {
    const frames: number[] = [];
    const sample = () => {
      if (window.innerWidth >= 1024) {
        const style = getComputedStyle(element);
        frames.push(style.visibility === 'visible' ? Number(style.opacity) : 0);
      }
      if (frames.length < 8) requestAnimationFrame(sample);
      else element.setAttribute('data-peak-opacity', String(Math.max(...frames)));
    };
    requestAnimationFrame(sample);
  });
  await page.setViewportSize({ width: 1200, height: 720 });
  await expect(list).toHaveAttribute('data-peak-opacity', '0');
  await expect(list).toBeHidden();
  await expect(canvas).toHaveCSS('width', '1200px');
  await toggle.click();
  await expect(list).toBeVisible();
  await expect(canvas).toHaveCSS('width', '880px');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await original!.evaluate((element) => element.isConnected)).toBe(true);
  expect(await zoom()).toBeCloseTo(previousZoom);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1200);
});

test('map viewer follows the displayed photo across batches without moving the map', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const points = Array.from({ length: 72 }, (_, index) => ({
    photoId: photo(index + 1).photoId,
    lat: 31.2,
    lng: 121.5,
    rating: null,
  }));
  await mockApi(page, points.length);
  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({ json: { total: points.length, points } }),
  );
  await page.goto('/explore/map');
  const list = page.locator('aside [data-photo-scroll]');
  await expect(list.locator('[data-photo]')).toHaveCount(60);
  const canvas = page.locator('.maplibregl-canvas');
  await expect(canvas).toBeVisible();
  const before = await canvas.boundingBox();
  await list.locator('[data-photo]').last().locator('button').click();
  const viewer = page.getByRole('dialog', { name: '照片信息' });
  await expect(viewer).toBeFocused();
  const start = await list.evaluate((el) => el.scrollTop);
  for (let n = 61; n <= 68; n++) {
    await page.keyboard.press('ArrowRight');
    await expect(viewer.locator(`[data-viewer-image="${photo(n).photoId}"]`)).toBeVisible();
  }
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  const current = list.locator('[data-photo="p0000068"] button');
  await expect(current).toBeFocused();
  const bounds = (await current.boundingBox())!;
  const panel = (await list.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(panel.y);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(panel.y + panel.height);
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(start);
  expect(await canvas.boundingBox()).toEqual(before);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('compact map keeps load more above the dock but lets the final row reach the edge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const points = Array.from({ length: 63 }, (_, i) => ({
    photoId: photo(i + 1).photoId,
    lat: 31.2,
    lng: 121.5,
    rating: null,
  }));
  await mockApi(page, points.length);
  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({ json: { total: points.length, points } }),
  );
  await page.goto('/explore/map');
  await expect(page.locator('.maplibregl-marker img')).toBeVisible();
  const list = page.locator('aside .overflow-y-auto');
  const more = list.getByRole('button', { name: '加载更多照片' });
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const dock = (await page.locator('[data-slot="shell-dock"]').boundingBox())!;
  const button = (await more.boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(dock.y);
  await more.click();
  await expect(list.locator('[data-photo]')).toHaveCount(63);
  await expect(list).toHaveCSS('padding-bottom', '0px');
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const bottom = await list
    .locator('[data-photo]')
    .last()
    .evaluate((tile) => tile.getBoundingClientRect().bottom);
  expect(Math.abs(bottom - 844)).toBeLessThan(1);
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
  const list = page.locator('aside .overflow-y-auto');
  const bounds = await list.boundingBox();
  expect(bounds!.y + bounds!.height).toBeCloseTo(568, 0);
  expect(await list.locator('.grid').boundingBox()).toMatchObject({ x: 0, width: 320 });
  await expect(page.locator('aside')).toHaveCSS('transition-duration', '0s');
  await expect(page.locator('[data-slot="map-browser"] header')).toHaveCSS('--scrim-strength', '1');
  const canvas = page.locator('.maplibregl-canvas');
  await expect(canvas).toBeVisible();
  expect(await canvas.boundingBox()).toMatchObject({ y: 0 });
  await page.getByRole('button', { name: '放大地图' }).click();
  const row = handle.locator('..');
  await expect(handle.locator('svg')).toHaveCSS('width', '16px');
  await expect(handle).toHaveText('当前区域 · 1 张');
  await expect(handle.getByText('· 1 张')).toHaveCSS('font-size', '14px');
  await expect(handle.locator('svg')).toHaveCSS('transition-property', 'none');
  expect((await handle.boundingBox())!.width).toBeLessThan(320);
  await handle.hover();
  await expect(handle).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const middle = (await row.boundingBox())!;
  await page.mouse.move(middle.x + 8, middle.y + middle.height / 2);
  await page.mouse.down();
  await page.mouse.move(middle.x + 8, middle.y - 32);
  await page.mouse.up();
  await expect(page.locator('[data-photo]')).toBeVisible();
  await expect(handle.locator('svg')).toHaveCSS('rotate', '180deg');
  await handle.click();
  await expect(page.locator('[data-photo]')).toBeHidden();
  const collapsed = (await handle.boundingBox())!;
  expect(collapsed.y + collapsed.height).toBeLessThanOrEqual(
    (await page.locator('[data-slot="shell-dock"]').boundingBox())!.y,
  );
  expect(await canvas.boundingBox()).toMatchObject({ y: 0 });
  await page.reload();
  await expect(handle).toBeVisible();
  await expect(page.locator('[data-photo]')).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(handle.locator('svg')).toHaveCSS('transition-duration', '0.2s');
  for (const direction of ['up', 'up', 'down']) {
    const positions = await handle.evaluate(async (button) => {
      if (!(button instanceof HTMLButtonElement)) throw new Error('Expected a list handle');
      const top = () => button.getBoundingClientRect().top;
      const frames = [top()];
      button.click();
      // Sample the actual CSS transitions even when the runner drops frames.
      await Promise.resolve();
      const transitions = button.closest('aside')!.getAnimations();
      for (const transition of transitions) transition.pause();
      for (let time = 0; time < 300; time += 30) {
        for (const transition of transitions) transition.currentTime = time;
        frames.push(top());
      }
      for (const transition of transitions) transition.finish();
      frames.push(top());
      return frames;
    });
    const start = positions[0];
    const end = positions[positions.length - 1];
    expect(direction === 'up' ? start - end : end - start).toBeGreaterThan(50);
    expect(
      new Set(positions.filter((y) => y > Math.min(start, end) && y < Math.max(start, end))).size,
    ).toBeGreaterThan(2);
  }
  await expect(page.locator('[data-photo]')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
