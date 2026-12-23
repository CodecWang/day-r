import { expect, test } from '@playwright/test';

import { touchTest } from './support/fixtures';
import { tabIntoScroller } from './support/helpers';
import { albumDefaults, date, mockApi, photo } from './support/mock-api';

test.use({ reducedMotion: 'reduce' });

touchTest(
  'mobile settings starts at the top after scrolling photos and restores category on Back',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 568 });
    await mockApi(page, 40);
    await page.goto('/photos');
    await expect(page.locator('[data-photo-id]').first()).toBeVisible();
    const scrollY = () => page.evaluate(() => window.scrollY);
    await page.evaluate(() => window.scrollTo(0, 48));
    await expect.poll(scrollY).toBe(48);
    await page.getByRole('link', { name: '设置', exact: true }).tap();
    const about = page.getByRole('link', { name: '关于', exact: true });
    await expect(about).toBeVisible();
    await expect.poll(scrollY).toBe(0);
    await about.scrollIntoViewIfNeeded();
    const before = await scrollY();
    expect(before).toBeGreaterThan(0);
    await about.tap();
    await expect(page).toHaveURL(/\/settings\/about$/);
    await page.goBack();
    await expect(about).toBeFocused();
    await expect.poll(scrollY).toBe(before);
  },
);

test('settings sidebar stays in place while long pages scroll on short desktops', async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await mockApi(page);
  await page.goto('/settings/appearance');
  const sidebar = page.getByRole('navigation', { name: '设置分类' });
  await expect(sidebar).toBeVisible();
  await page.locator('[aria-controls="settings-sidebar"]').focus();
  await tabIntoScroller(sidebar, browserName);
  const firstLink = sidebar.getByRole('link').first();
  await expect(firstLink).toBeFocused();
  expect(
    await firstLink.evaluate((link) => {
      const item = link.getBoundingClientRect();
      const nav = link.closest('nav')!.getBoundingClientRect();
      return Math.min(item.left - nav.left, nav.right - item.right);
    }),
  ).toBeGreaterThanOrEqual(3);
  const before = await sidebar.boundingBox();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(page.locator('[data-slot="page-header"]')).toHaveCSS('--scrim-strength', '1');
  expect((await sidebar.boundingBox())!.y).toBeCloseTo(before!.y, 0);
  await sidebar.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  expect(await sidebar.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(sidebar.getByRole('link', { name: '仪表板' })).toBeInViewport();
});

test('dashboard hides duplicate metrics and actions when only originals remain', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/storage/summary', (route) =>
    route.fulfill({
      json: {
        files: 2,
        bytes: 12000000,
        duplicateFiles: 0,
        duplicateBytes: 0,
        movableBytes: 0,
        previews: {
          libraryLogicalBytes: 0,
          installationLogicalBytes: 0,
          installationIndexedBytes: 0,
          installationSavedBytes: 0,
        },
      },
    }),
  );
  await page.goto('/settings/overview');
  await expect(page.getByText('12 MB', { exact: true })).toBeVisible();
  await expect(page.getByText('磁盘文件', { exact: true })).toBeVisible();
  await expect(page.getByText(/重复文件|重复占用空间|可删除的重复文件大小/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: '管理重复文件' })).toHaveCount(0);
});

test('dashboard separates shared storage from library files and refreshes usage', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mockApi(page);
  await page.route('**/api/v1/map/packages', (route) =>
    route.fulfill({
      json: { catalogSource: 'builtin', installed: [], catalog: [], freeBytes: 8000000000 },
    }),
  );
  await page.goto('/settings/map');
  const offline = page.getByRole('radio', { name: '离线地图' });
  await expect(offline).toBeChecked();
  await expect(page.getByRole('definition')).toHaveText('内置基础地图（未启用离线底图）');
  await offline.press('ArrowLeft');
  const builtIn = page.getByRole('radio', { name: '内置基础地图' });
  await expect(builtIn).toBeFocused();
  await page.keyboard.press('Space');
  await expect(builtIn).toBeChecked();
  await expect(builtIn).toBeFocused();
  await expect(page.getByText(/不受地图来源影响/)).toBeVisible();
  await expect(page.getByRole('region', { name: '离线底图数据包' })).toHaveCount(0);
  await page.getByRole('tab', { name: '行政区边界' }).click();
  await page.getByRole('link', { name: '查看离线数据包存储占用' }).click();
  await expect(page).toHaveURL(/\/settings\/overview#map-storage$/);
  await expect(
    page.locator('[aria-labelledby="overview-photos"]').getByText('磁盘文件'),
  ).toBeVisible();
  const storage = page.locator('#storage');
  await expect(storage.getByText('磁盘文件')).toHaveCount(0);
  for (const value of [
    '12 MB',
    '4 MB',
    '11 MB',
    '6 MB',
    '5 MB',
    '232.59 KB',
    '38.7 MB',
    '308.42 MB',
    '64 MB',
    '3 MB',
    '67 MB',
    '8 GB',
  ]) {
    await expect(storage.getByText(value, { exact: true })).toBeVisible();
  }
  await expect(storage.getByText('67 MB', { exact: true })).toBeInViewport();
  await page.route('**/api/v1/storage/resources', (route) =>
    route.fulfill({
      json: {
        models: { detector: 0, standard: 0, light: 0, semantic: 0 },
        maps: { tiles: 0, boundaries: 0, freeBytes: 9000000000 },
      },
    }),
  );
  await storage.getByRole('button', { name: '刷新' }).click();
  await expect(storage.getByText('9 GB')).toBeVisible();
  await expect(storage.getByRole('link', { name: '管理 AI 模型' })).toHaveAttribute(
    'href',
    '/settings/people',
  );
  await storage.getByRole('link', { name: '管理离线数据包' }).click();
  await expect(page).toHaveURL(/\/settings\/map#map-packages$/);
  await expect(page.getByRole('region', { name: '离线底图数据包' })).toBeInViewport();
  await expect(builtIn).toBeChecked();
  await page.getByRole('radio', { name: '在线地图' }).click();
  await expect(page.getByRole('region', { name: '离线底图数据包' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings\/map$/);
});

test('settings defaults follow available space until the user overrides them', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 640, height: 800 });
  await page.goto('/settings/appearance');
  const expand = page.getByRole('button', { name: '展开设置侧栏' });
  const collapse = page.getByRole('button', { name: '收起设置侧栏' });
  await expect(expand).toBeVisible();
  await expect(page.getByRole('link', { name: '界面与偏好' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(collapse).toBeVisible();
  await page.setViewportSize({ width: 1023, height: 768 });
  await expect(expand).toBeVisible();
  await expand.click();
  await page.getByRole('link', { name: '仪表板' }).click();
  await expect(page.getByRole('heading', { name: '仪表板' })).toBeVisible();
  await expect(collapse).toBeVisible();
  await page.setViewportSize({ width: 640, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
});

test('settings sidebar collapses to accessible icons and stays collapsed across categories', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/settings');
  const navigation = page.getByRole('navigation', { name: '设置分类', exact: true });
  const preferences = navigation.getByRole('link', { name: '界面与偏好', exact: true });
  const libraries = navigation.getByRole('link', { name: '我的图库', exact: true });
  const content = page.getByRole('region', { name: '界面与偏好', exact: true });
  await expect(preferences).toHaveAttribute('aria-current', 'page');
  const expandedBounds = await content.boundingBox();
  const collapse = page.getByRole('button', { name: '收起设置侧栏', exact: true });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  const expand = page.getByRole('button', { name: '展开设置侧栏', exact: true });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  expect((await content.boundingBox())!.x).toBeLessThan(expandedBounds!.x);
  await expect(navigation.getByRole('link')).toHaveCount(10);
  await expect(navigation.getByRole('link').last()).toHaveAccessibleName('关于');
  const sources = navigation.getByRole('link', { name: '源', exact: true });
  await expect(sources).toBeVisible();
  await expect(navigation.getByRole('link', { name: '存储位置' })).toHaveCount(0);
  await expect(navigation.getByRole('link', { name: '账户' })).toBeVisible();
  await expect(libraries).toHaveAccessibleName('我的图库');
  await libraries.focus();
  await expect(page.getByRole('tooltip', { name: '我的图库', exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  await page.getByRole('link', { name: '管理源' }).click();
  await expect(page).toHaveURL(/\/settings\/sources$/);
  await expect(page).toHaveTitle('源 · 设置 · DayR');
  await expect(sources).toHaveAttribute('aria-current', 'page');
  await expect(libraries).not.toHaveAttribute('aria-current', 'page');
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  await expect(
    page.getByRole('list', { name: '已配置的源' }).getByText('photos', { exact: true }),
  ).toBeVisible();
  await navigation.getByRole('link', { name: '任务中心', exact: true }).click();
  await expect(page.getByRole('region', { name: '任务中心', exact: true })).toBeVisible();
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

test('settings use category and detail pages on 320px mobile screens', async ({ page }) => {
  const width = 320;
  await page.setViewportSize({ width, height: 812 });
  await mockApi(page);
  await page.goto('/settings');
  const navigation = page.getByRole('navigation', { name: '设置分类', exact: true });
  await expect(navigation.getByRole('link')).toHaveCount(10);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '收起设置侧栏', exact: true })).toHaveCount(0);
  await expect(navigation.locator('[aria-current]')).toHaveCount(0);
  await navigation.getByRole('link', { name: '关于', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/about$/);
  await expect(page.getByRole('heading', { name: 'DayR', exact: true })).toBeVisible();
  await expect(page.getByText(/自部署的 AI 照片管理应用/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'GitHub · CodecWang' })).toHaveAttribute(
    'href',
    'https://github.com/CodecWang/day-r',
  );
  await expect(page.getByRole('link', { name: '用户文档' })).toHaveAttribute(
    'href',
    'https://dayr.codec.wang/',
  );
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await navigation.getByRole('link', { name: '源', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/sources$/);
  await expect(navigation).toHaveCount(0);
  await expect(
    page.getByRole('list', { name: '已配置的源' }).getByText('photos', { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('list', { name: '已配置的源' }).getByText('photos', { exact: true }),
  ).toBeVisible();
  await expect(navigation).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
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
for (const width of [1280, 375]) {
  test(`settings overview shows totals, zero counts, and recoverable errors at ${width}px`, async ({
    page,
  }) => {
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
    await expect(navigation.getByRole('region', { name: '图库' }).getByRole('link')).toHaveText([
      '源',
      '任务中心',
      'AI 模型',
      '地图',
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
    await expect(page.getByText('2 MB', { exact: true })).toBeVisible();
    await expect(page.getByText('1 MB', { exact: true })).toBeVisible();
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
