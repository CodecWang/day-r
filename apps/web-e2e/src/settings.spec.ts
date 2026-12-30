import { expect, test } from '@playwright/test';

import { touchTest } from './support/fixtures';
import { tabIntoScroller } from './support/helpers';
import { mockApi } from './support/mock-api';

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
  await expect(page.locator('#storage dd').filter({ hasText: '12 MB' })).toBeVisible();
  await expect(page.getByText('磁盘文件', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '存储占用' }).click();
  await expect(page.getByText('磁盘文件', { exact: true })).toBeVisible();
  await expect(page.getByText('服务器预览图')).toBeVisible();
  await expect(page.getByText('共享已节省')).toHaveCount(0);
  await expect(page.getByText('没有重复文件')).toBeVisible();
  await expect(page.getByText(/重复占用空间|可删除的重复文件大小/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: '管理重复文件' })).toHaveCount(0);
});

test('dashboard shows daily counts across leap day and supports keyboard navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.clock.setFixedTime(new Date(2024, 2, 1, 12));
  await page.emulateMedia({ colorScheme: 'dark' });
  await mockApi(page);
  await page.route('**/api/v1/photos/activity?**', (route) =>
    route.fulfill({
      json: [
        { day: '2024-02-29', count: 9 },
        { day: '2024-03-01', count: 2 },
      ],
    }),
  );
  await page.goto('/settings/overview');
  const chart = page.locator('[aria-labelledby="activity-title"]');
  await expect(chart.getByText('2 天有拍摄 · 共 11 张照片')).toBeVisible();
  const cells = chart.getByRole('button');
  await expect(cells).toHaveCount(365);
  await cells.last().press('ArrowUp');
  await expect(chart.locator('output')).toContainText('9 张照片');
  await cells.nth(363).press('ArrowUp');
  await expect(chart.locator('output')).toContainText('0 张照片');
  await cells.last().click();
  await expect(chart.locator('output')).toContainText('2 张照片');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(cells.first()).toBeInViewport();
  await expect(cells.last()).toBeInViewport();
});

test('dashboard separates shared storage from library files and refreshes usage', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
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
  const storage = page.locator('#storage');
  await expect(storage.getByRole('button', { name: '存储占用' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(storage.getByText('16 MB', { exact: true })).toBeVisible();
  await expect(storage.locator('circle[stroke-dasharray]')).toHaveAttribute(
    'stroke-dasharray',
    '75 100',
  );
  await expect(storage.getByText('75%', { exact: true })).toBeVisible();
  await expect(storage.getByText('25%', { exact: true })).toBeVisible();
  await expect(storage.getByText('11 MB', { exact: true })).toHaveCount(0);
  await expect(storage.getByText('磁盘文件')).toBeVisible();
  for (const value of [
    '12 MB',
    '4 MB',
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
  const storageToggle = storage.getByRole('button', { name: '存储占用' });
  await storageToggle.click();
  await expect(storage.getByText('9 GB')).toBeHidden();
  await storageToggle.press('Space');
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
for (const width of [1280, 375, 320]) {
  test(`settings overview shows totals, zero counts, and recoverable errors at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 812 });
    await mockApi(page);
    let totals = {
      photos: 1234,
      addedThisMonth: 32,
      albums: 125,
      inAlbums: 617,
      favorites: 51,
      people: 8,
      namedPeople: 6,
      cameras: [
        { make: 'Nikon', model: 'Z 6', count: 600 },
        { make: 'Canon', model: 'Canon EOS R', count: 250 },
        { make: 'Sony', model: 'ILCE-7M4', count: 100 },
        { make: 'Test', model: 'A & B', count: 50 },
      ],
    };
    let failed = false;
    await page.route('**/api/v1/photos/library-stats?**', (route) => {
      if (failed) {
        return route.fulfill({
          status: 400,
          json: { error: { code: 'UNAVAILABLE', message: 'Counts unavailable' } },
        });
      }
      return route.fulfill({ json: totals });
    });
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
    const overview = page.locator('[aria-labelledby="overview-title"]');
    const photos = overview.locator('a[href="/photos"]');
    const albums = overview.locator('a[href="/albums"]');
    await expect(photos.getByText('1,234', { exact: true })).toBeVisible();
    await expect(albums.getByText('125', { exact: true })).toBeVisible();
    await expect(photos).toContainText('本月新增 32 张');
    await expect(albums).toContainText('50% 的照片已加入相册');
    const favorites = overview.locator('a[href="/favorites"]');
    await expect(favorites).toContainText('占图库 4.1%');
    await expect(overview.locator('a[href="/explore?people=main"]')).toContainText('已命名 6 人');
    const devices = overview.locator('[aria-labelledby="devices-title"]');
    await expect(devices.getByRole('link')).toHaveCount(3);
    await expect(devices.getByText('60%', { exact: true })).toBeVisible();
    await expect(devices.getByText('Canon EOS R', { exact: true })).toBeVisible();
    await devices.getByRole('button').click();
    await expect(devices.getByRole('link')).toHaveCount(4);
    await expect(devices.getByRole('link', { name: /A & B/ })).toHaveAttribute(
      'href',
      '/search?cameraMake=Test&cameraModel=A+%26+B',
    );
    expect((await favorites.boundingBox())?.y === (await photos.boundingBox())?.y).toBe(
      width === 1280,
    );
    const health = page.locator('#health');
    const toggle = health.getByRole('button', { name: '图库健康度' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(health.getByText('发现 2 个重复文件')).toBeVisible();
    await expect(health.getByText('1 MB', { exact: true })).toBeVisible();
    await expect(health.getByRole('link', { name: '管理重复文件' })).toHaveCount(0);
    await toggle.press('Enter');
    await expect(health.getByText('2 MB', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '存储占用' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );

    totals = {
      photos: 0,
      addedThisMonth: 0,
      albums: 0,
      inAlbums: 0,
      favorites: 0,
      people: 0,
      namedPeople: 0,
      cameras: [],
    };
    await page.reload();
    await expect(photos.getByText('0', { exact: true })).toBeVisible();
    await expect(albums.getByText('0', { exact: true })).toBeVisible();
    await expect(favorites).toContainText('占图库 0%');
    await expect(devices).toHaveCount(0);
    failed = true;
    await page.reload();
    await expect(overview.getByRole('alert')).toContainText('服务暂时不可用');
    await expect(photos).toHaveCount(0);
    await expect(page.locator('#health')).toBeVisible();
    failed = false;
    await page.getByRole('button', { name: '重试', exact: true }).click();
    await expect(photos.getByText('0', { exact: true })).toBeVisible();
    await expect(overview.getByRole('alert')).toHaveCount(0);
  });
}
