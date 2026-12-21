import { expect, test, type Locator, type Page } from '@playwright/test';

import { installMotionClock, sampleSurfaceMorph } from './support/helpers';
import { date, mockApi, newSource, photo, savedSource, version } from './support/mock-api';

function textLeft(locator: Locator) {
  return locator.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect().left;
  });
}

async function sourceAction(page: Page, label: string, name: string) {
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: `「${label}」的更多操作`, exact: true }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

test('same-named sources show distinguishing parents and reveal or copy exact paths', async ({
  page,
}) => {
  await mockApi(page, 2, undefined, ['/mnt/camera/2026', '/mnt/phone/2026']);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => sessionStorage.setItem('copied', text) },
    });
  });
  await page.goto('/settings/sources');
  const list = page.getByRole('list', { name: '已配置的源' });
  await expect(list.getByText('camera › 2026')).toBeVisible();
  await expect(list.getByText('phone › 2026')).toBeVisible();
  await expect(list).not.toContainText('/mnt/');
  await sourceAction(page, 'camera › 2026', '查看完整路径');
  await expect(list.locator('code')).toHaveText('/mnt/camera/2026');
  await sourceAction(page, 'camera › 2026', '收起完整路径');
  await expect(list.locator('code')).toHaveCount(0);
  await sourceAction(page, 'phone › 2026', '复制完整路径');
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('copied')))
    .toBe('/mnt/phone/2026');
});

test('shows and copies the host path but saves the runtime source', async ({ page }) => {
  await mockApi(page);
  const source = savedSource('/photos', 1);
  const displayPath = '/volume1/家庭照片';
  await page.route('**/api/v1/content-sources', (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({ json: { sources: [{ ...source, displayPath }] } });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => sessionStorage.setItem('copied', text) },
    });
  });
  await page.goto('/settings/sources');
  await sourceAction(page, '家庭照片', '查看完整路径');
  await expect(page.getByRole('list', { name: '已配置的源' }).locator('code')).toHaveText(
    displayPath,
  );
  await sourceAction(page, '家庭照片', '复制完整路径');
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('copied'))).toBe(displayPath);
  const save = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/content-sources'),
  );
  await page.getByRole('switch', { name: '启用源「家庭照片」' }).click();
  expect((await save).postDataJSON().sources).toEqual([
    { ...newSource('/photos'), ...version(1), enabled: false },
  ]);
});

test('creates a folder separately from adding a source and handles read-only storage', async ({
  page,
}) => {
  await mockApi(page, 2, undefined, []);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/content-sources') && request.method() === 'PUT')
      writes.push(request.method());
  });
  await page.route('**/api/v1/storage/directories', (route) => {
    const body = route.request().postDataJSON();
    if (body.name === 'school')
      return route.fulfill({ status: 409, json: { error: { code: 'CONFLICT' } } });
    expect(body).toEqual({ path: '/photos', name: '旅行' });
    return route.fulfill({ status: 201, json: { path: '/photos/旅行' } });
  });
  await page.route('**/api/v1/storage/directories?**', (route) => {
    const path = new URL(route.request().url()).searchParams.get('path');
    return route.fulfill({
      json: {
        path,
        parent: path === '/photos/旅行' ? '/photos' : null,
        writable: path !== '/family & friends',
        directories: [],
      },
    });
  });
  await page.goto('/settings/sources');
  await page.getByRole('button', { name: '新增源', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  const create = dialog.getByRole('button', { name: '新建文件夹' });
  await dialog.getByRole('button', { name: 'family & friends' }).click();
  const readOnly = dialog.getByText(/此文件夹只读/);
  await expect(readOnly).toBeVisible();
  expect(await textLeft(readOnly)).toBeCloseTo(
    (await dialog.getByRole('button', { name: '存储位置' }).locator('svg').boundingBox())!.x,
    0,
  );
  await expect(create).toBeDisabled();
  await dialog.getByRole('button', { name: '存储位置' }).click();
  await dialog.getByRole('button', { name: 'photos' }).click();
  await create.click();
  await page.keyboard.press('Escape');
  await expect(create).toBeFocused();
  await create.click();
  const input = dialog.getByLabel('文件夹名称');
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(input).toHaveAccessibleDescription('请填写文件夹名称。');
  await input.fill('../trip');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await input.fill('school');
  await input.press('Enter');
  await expect(input).toHaveAccessibleDescription(/已存在同名/);
  await input.fill('旅行');
  await input.press('Enter');
  await expect(dialog.getByText('旅行', { exact: true })).toBeVisible();
  await expect(dialog.locator('[aria-current="location"]')).toBeFocused();
  expect(writes).toEqual([]);
  await dialog.getByRole('button', { name: '添加此文件夹' }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual(['PUT']);
});

test('source settings only submit directory, visibility and version fields', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/sources');
  const more = page.getByRole('button', { name: '「photos」的更多操作' });
  await more.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitemcheckbox')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  const request = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/content-sources'),
  );
  const enabled = page.getByRole('switch', { name: '启用源「photos」' });
  await enabled.click();
  await expect(enabled).not.toBeChecked();
  expect((await request).postDataJSON().sources[0]).toEqual({
    ...newSource('/photos'),
    ...version(1),
    enabled: false,
  });
});

test('manages content sources with bounded browsing, individual scans and removal to an empty list', async ({
  page,
}) => {
  await mockApi(page, 2, undefined, ['/photos/2025']);
  const deletions: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'DELETE') deletions.push(request.url());
  });
  await page.goto('/settings/sources');
  const add = page.getByRole('button', { name: '新增源', exact: true });
  const sources = page.getByRole('list', { name: '已配置的源', exact: true });
  await add.focus();
  await page.keyboard.press('Enter');
  const picker = page.getByRole('dialog', { name: '新增源', exact: true });
  await expect(picker.getByRole('button', { name: '添加此文件夹', exact: true })).toBeDisabled();
  await picker.getByRole('button', { name: 'photos', exact: true }).click();
  await picker.getByRole('button', { name: '2025', exact: true }).click();
  await expect(picker.getByRole('button', { name: '已添加', exact: true })).toBeDisabled();
  await picker.getByRole('button', { name: '返回上一级', exact: true }).click();
  await picker.getByRole('button', { name: 'school', exact: true }).click();
  await expect(picker.getByText('school', { exact: true })).toBeVisible();
  await picker.getByRole('navigation').getByRole('button', { name: 'photos', exact: true }).click();
  await expect(picker.getByText('photos', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: 'school', exact: true }).click();
  const saved = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/content-sources'),
  );
  await picker.getByRole('button', { name: '添加此文件夹', exact: true }).click();
  expect((await saved).postDataJSON()).toEqual({
    sourceVersions: [version(1)],
    sources: [{ ...newSource('/photos/2025'), ...version(1) }, newSource('/photos/school')],
  });
  await expect(picker).toHaveCount(0);
  await expect(add).toBeFocused();
  await page.reload();
  await expect(sources.getByText('school', { exact: true })).toBeVisible();
  const scan = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/photos/scan'),
  );
  const school = page.getByRole('button', { name: '扫描源「school」', exact: true });
  const all = page.getByRole('button', { name: '扫描全部', exact: true });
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
  await expect(page.getByRole('button', { name: '开始扫描', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '索引照片', exact: true }).click();
  await expect(page.getByRole('link', { name: /索引照片 · task0001 · 已完成/ })).toBeVisible();
  await page.getByRole('link', { name: '我的图库', exact: true }).click();
  await page.getByRole('link', { name: '管理源' }).click();
  const scanAll = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/photos/scan'),
  );
  await page.getByRole('button', { name: '扫描全部', exact: true }).click();
  expect((await scanAll).postData()).toBeNull();
  await sourceAction(page, '2025', '移除源');
  const confirm = page.getByRole('dialog', { name: '移除源', exact: true });
  await expect(confirm).toContainText('不会删除原始文件');
  await expect(confirm.locator('code')).toHaveText('/photos/2025');
  await confirm.getByRole('button', { name: '取消', exact: true }).click();
  await expect(sources.getByText('2025', { exact: true })).toBeVisible();
  for (const [path, remaining] of [
    ['/photos/2025', ['/photos/school']],
    ['/photos/school', []],
  ] as const) {
    await sourceAction(page, path.split('/').at(-1)!, '移除源');
    const saved = page.waitForRequest(
      (request) => request.method() === 'PUT' && request.url().endsWith('/content-sources'),
    );
    await confirm.getByRole('button', { name: '移除源', exact: true }).click();
    expect((await saved).postDataJSON()).toEqual({
      sourceVersions: remaining.length ? [version(1, 2), version(2)] : [version(2, 2)],
      sources: remaining.map((path) => ({ ...newSource(path), ...version(2) })),
    });
    await expect(confirm).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { name: '暂无源', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '扫描全部', exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('heading', { name: '暂无源', exact: true })).toBeVisible();
  expect(deletions).toEqual([]);
});

test('scan actions follow enabled sources across settings pages', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/libraries');
  const start = page.getByRole('button', { name: '开始扫描' });
  const deep = page.getByRole('button', { name: '深度校验' });
  const request = page.waitForRequest(
    (req) => req.method() === 'POST' && req.url().endsWith('/photos/scan'),
  );
  await start.click();
  expect((await request).postData()).toBeNull();
  await expect(page.getByRole('button', { name: '扫描中…' })).toBeDisabled();
  await expect(start).toBeEnabled({ timeout: 8000 });
  await page.getByRole('link', { name: '任务中心', exact: true }).click();
  await expect(start).toHaveCount(0);
  await page.getByRole('button', { name: '维护工具' }).click();
  await expect(deep).toBeEnabled();

  await page.getByRole('link', { name: '我的图库', exact: true }).click();
  await page.getByRole('link', { name: '管理源' }).click();
  const all = page.getByRole('button', { name: '扫描全部' });
  await expect(all).toBeEnabled();
  const toggle = page.getByRole('switch', { name: '启用源「photos」' });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(all).toBeDisabled();

  await page.getByRole('link', { name: '任务中心', exact: true }).click();
  await page.getByRole('button', { name: '维护工具' }).click();
  await expect(page.getByRole('button', { name: '重建预览图' })).toBeEnabled();
  await expect(deep).toBeDisabled();
  await page.getByRole('link', { name: '我的图库', exact: true }).click();
  await expect(start).toBeDisabled();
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
  await expect(page.getByText('尚未成功扫描')).toBeVisible();
  const toggle = page.getByRole('switch', { name: '启用源「photos」' });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole('button', { name: '扫描源「photos」' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '扫描全部', exact: true })).toBeDisabled();
  const ignored = page.getByText('school/trip', { exact: true });
  await expect(ignored).toHaveCount(0);
  await page.getByRole('button', { name: '「photos」的更多操作' }).click();
  const ignoreItem = page.getByRole('menuitem', { name: '忽略文件夹' });
  await expect(ignoreItem.locator('svg.lucide-folder-minus')).toBeVisible();
  await ignoreItem.click();
  const dialog = page.getByRole('dialog', { name: '忽略文件夹' });
  const ignore = dialog.getByRole('button', { name: '忽略此文件夹' });
  await expect(ignore).toBeDisabled();
  await expect(dialog.getByRole('button', { name: '返回上一级' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'school' }).click();
  await dialog.getByRole('button', { name: 'trip' }).click();
  await ignore.click();
  await expect(dialog).toHaveCount(0);
  const excluded = { path: '/photos', enabled: false, exclusions: ['school/trip'] };
  expect(writes[1]).toEqual({
    sourceVersions: [version(1, 2)],
    sources: [{ ...excluded, ...version(1, 2) }],
  });
  await sourceAction(page, 'photos', '忽略文件夹');
  await dialog.getByRole('button', { name: 'school' }).click();
  await expect(ignore).toBeDisabled();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(page.getByRole('button', { name: '「photos」的更多操作' })).toBeFocused();
  await expect(ignored).toHaveCSS('text-decoration-line', 'line-through');
  await ignored.hover();
  await page.getByRole('button', { name: '取消忽略「school/trip」' }).click();
  await expect(ignored).toHaveCount(0);
  await expect(page.getByRole('button', { name: '「photos」的更多操作' })).toBeVisible();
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
        writable: true,
        directories: path === root ? [{ name, path: `${root}/${name}` }] : [],
      },
    });
  });
  await page.setViewportSize({ width: 320, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/settings/sources');
  const dialog = page.getByRole('dialog');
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
            .filter(
              (el) =>
                !el.classList.contains('truncate') &&
                el.clientWidth &&
                el.scrollWidth > el.clientWidth + 1,
            )
            .map((el) => [el.tagName, el.className, el.clientWidth, el.scrollWidth]),
        ),
      )
      .toEqual([]);
  };
  await page.getByRole('button', { name: '新增源', exact: true }).click();
  await dialog.getByRole('button', { name: root.slice(1), exact: true }).click();
  await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(dialog.locator('[aria-current="location"]')).toHaveText(root.slice(1));
  await fits(dialog);
  await page.keyboard.press('Escape');
  await sourceAction(page, root.slice(1), '忽略文件夹');
  await dialog.getByRole('button', { name, exact: true }).click();
  await expect(dialog.locator('[aria-current="location"]')).toHaveText(name);
  const empty = dialog.getByText('没有子文件夹', { exact: true });
  await expect(empty).toBeVisible();
  expect((await empty.boundingBox())!.x).toBeCloseTo(
    (await dialog.getByRole('button', { name: '返回源' }).locator('svg').boundingBox())!.x,
    0,
  );
  await fits(dialog);
  await dialog.getByRole('button', { name: '忽略此文件夹' }).click();
  const sources = page.getByRole('list', { name: '已配置的源' });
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
  await page.getByRole('switch', { name: '启用源「photos」' }).click();
  await expect(page.getByText('other', { exact: true })).toBeVisible();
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
  await sourceAction(page, 'photos', '移除源');
  const dialog = page.getByRole('dialog', { name: '移除源', exact: true });
  await expect(dialog).toContainText('不会删除原始文件');
  await dialog.getByRole('button', { name: '移除源', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const warning = page.getByRole('alert').filter({ hasText: '资源未能回收' });
  await expect(warning).toBeVisible();
  await expect(warning).toHaveAttribute('data-variant', 'warning');
  await expect(page.getByRole('heading', { name: '暂无源', exact: true })).toBeVisible();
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
  await page.getByRole('button', { name: '新增源', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '新增源', exact: true });
  await picker.getByRole('button', { name: 'photos', exact: true }).click();
  await expect(picker.getByRole('button', { name: '已添加', exact: true })).toBeDisabled();
  await picker.getByRole('button', { name: 'school', exact: true }).click();
  const included = picker.getByRole('button', { name: '已包含', exact: true });
  const hint = picker.getByRole('status').filter({ hasText: '此文件夹已包含' });
  await expect(included).toBeDisabled();
  await expect(hint).toHaveText('此文件夹已包含在「photos」中，无需重复添加。');
  await picker.getByRole('button', { name: 'trip', exact: true }).click();
  await expect(picker.getByText('trip', { exact: true })).toBeVisible();
  await expect(included).toBeDisabled();
  await expect(hint).toContainText('「photos」');
  await picker.getByRole('button', { name: '更多上级文件夹' }).click();
  await page.getByRole('menuitem', { name: 'photos', exact: true }).click();
  await expect(picker.locator('[aria-current="location"]')).toHaveText('photos');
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
  const sources = page.getByRole('list', { name: '已配置的源', exact: true });
  await expect(sources.getByRole('listitem')).toHaveCount(100);
  await page.getByRole('button', { name: '新增源', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '新增源', exact: true });
  await picker.getByRole('button', { name: 'photos', exact: true }).click();
  await picker.getByRole('button', { name: '添加此文件夹', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: '替换已有源', exact: true });
  await expect(confirm.getByRole('button', { name: '替换已有源', exact: true })).toHaveAttribute(
    'data-variant',
    'destructive',
  );
  await expect(confirm).toHaveAccessibleDescription(
    /将添加「photos」，并移除以下源及其设置。没有其他来源的照片将从图库中移除，不会删除原始文件。/,
  );
  const childPaths = confirm
    .getByRole('list', { name: '将被替换的源', exact: true })
    .getByRole('listitem');
  await expect(childPaths.locator('code')).toHaveText(children);
  await expect(confirm.getByText('/photos', { exact: true })).toBeVisible();
  await expect(confirm.getByText('family & friends', { exact: true })).toHaveCount(0);
  await confirm.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(picker.getByRole('button', { name: '添加此文件夹', exact: true })).toBeFocused();
  expect(writes).toEqual([]);
  await picker.getByRole('button', { name: '添加此文件夹', exact: true }).click();
  await confirm.getByRole('button', { name: '替换已有源', exact: true }).click();
  await expect(confirm.getByRole('alert')).toContainText('服务暂时不可用');
  const replacement = {
    sourceVersions: Array.from({ length: 100 }, (_, index) => version(index + 1)),
    sources: [{ ...newSource('/family & friends'), ...version(100) }, newSource('/photos')],
  };
  expect(writes).toEqual([replacement]);
  await expect(
    page
      .getByRole('list', { name: '已配置的源', includeHidden: true })
      .getByRole('listitem', { includeHidden: true }),
  ).toHaveCount(100);
  await confirm.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(picker.getByRole('button', { name: '添加此文件夹', exact: true })).toBeFocused();
  await expect(picker.getByText('photos', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: '添加此文件夹', exact: true }).click();
  await expect(confirm.getByRole('alert')).toHaveCount(0);
  saveFails = false;
  await confirm.getByRole('button', { name: '替换已有源', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(picker).toHaveCount(0);
  await expect(page.locator('[data-slot="shell-bar"]')).toHaveAttribute('data-expanded', 'false');
  await expect(page.getByRole('button', { name: '新增源', exact: true })).toBeFocused();
  expect(writes).toEqual([replacement, replacement]);
  await expect(sources.getByRole('listitem')).toHaveCount(2);
  await expect(sources.getByText('photos', { exact: true })).toBeVisible();
  await expect(sources.getByText('family & friends', { exact: true })).toBeVisible();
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
  await page.getByRole('button', { name: '新增源', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '新增源', exact: true });
  await picker.getByRole('button', { name: 'family & friends', exact: true }).click();
  await expect(picker.getByRole('alert')).toContainText('此内容不存在或已被移除');
  await expect(picker.getByRole('button', { name: '添加此文件夹', exact: true })).toBeDisabled();
  directoryFails = false;
  await picker.getByRole('button', { name: '重试', exact: true }).click();
  await expect(picker.getByText('没有子文件夹', { exact: true })).toBeVisible();
  await picker.getByRole('button', { name: '添加此文件夹', exact: true }).click();
  await expect(picker.getByRole('alert')).toContainText('无法访问存储位置');
  expect(saves).toBe(1);
  await expect(
    page
      .getByRole('list', { name: '已配置的源', includeHidden: true })
      .getByRole('listitem', { includeHidden: true }),
  ).toHaveCount(1);
  saveFails = false;
  await picker.getByRole('button', { name: '添加此文件夹', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(
    page.getByRole('list', { name: '已配置的源' }).getByText('family & friends', { exact: true }),
  ).toBeVisible();
  expect(saves).toBe(2);
});

for (const [theme, material, width] of [
  ['浅色', '磨砂玻璃', 1280],
  ['深色', '纯色', 320],
] as const) {
  test(`content source picker is accessible at ${width}px with ${theme} ${material}`, async ({
    page,
  }) => {
    await mockApi(page, 2, undefined, ['/photos/2025', '/photos/school']);
    await page.setViewportSize({ width, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/settings/appearance');
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: theme, exact: true }).click();
    await page.getByRole('radio', { name: material, exact: true }).check();
    await page.goto('/settings/sources');
    const add = page.getByRole('button', { name: '新增源', exact: true });
    await add.click();
    const picker = page.getByRole('dialog', { name: '新增源', exact: true });
    await picker.getByRole('button', { name: 'photos', exact: true }).click();
    await expect(picker.getByRole('button', { name: '添加此文件夹', exact: true })).toBeEnabled();
    await picker.getByRole('button', { name: '添加此文件夹', exact: true }).click();
    const replacement = page.getByRole('dialog', { name: '替换已有源', exact: true });
    await expect(replacement.getByRole('listitem')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const box = await replacement.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(replacement).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '添加此文件夹', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(add).toBeFocused();
  });
}

test('adds a content source, polls a scan, and persists bilingual theme settings', async ({
  page,
}) => {
  await mockApi(page, 2, undefined, []);
  await page.goto('/settings');
  await page.getByRole('link', { name: '我的图库', exact: true }).click();
  await page.getByRole('link', { name: '管理源' }).click();
  await page.getByRole('button', { name: '新增源', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '新增源', exact: true });
  await picker.getByRole('button', { name: 'photos', exact: true }).click();
  await picker.getByRole('button', { name: 'school', exact: true }).click();
  const saved = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/content-sources'),
  );
  await picker.getByRole('button', { name: '添加此文件夹', exact: true }).click();
  expect((await saved).postDataJSON()).toEqual({
    sourceVersions: [],
    sources: [newSource('/photos/school')],
  });
  await expect(picker).toHaveCount(0);
  await page.getByRole('button', { name: '扫描全部', exact: true }).click();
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
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove from album', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Remove from album', exact: true })
    .click();
  await page.getByRole('link', { name: 'Albums', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Weekend 1 photo', exact: true })).toBeVisible();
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
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
});

for (const [width, theme, material, reducedMotion] of [
  [1280, 'light', 'glass', 'no-preference'],
  [320, 'dark', 'solid', 'reduce'],
] as const) {
  test(`morphs source dialogs from the shell at ${width}px with ${theme} ${material} ${reducedMotion}`, async ({
    page,
  }) => {
    await installMotionClock(page);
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
    await expect(page.getByRole('list', { name: '已配置的源' })).toBeVisible();
    const shell = page.locator('[data-slot="shell-bar"]');
    const content = page.locator('[data-slot="shell-content"]');
    const source = page.locator('[data-slot="shell-surface"]');
    const selectors = {
      surfaceSelector: '[data-slot="shell-surface"]',
      panelSelector: '[data-shell-panel]',
      contentSelector: '[data-slot="shell-content"]',
    };
    for (const [label, triggerLabel] of [
      ['新增源', '新增源'],
      ['移除源', '「2025」的更多操作'],
    ]) {
      const trigger = page.getByRole('button', { name: triggerLabel, exact: true });
      await expect(source).toHaveCSS('transform', 'none');
      const sourceBox = (await source.boundingBox())!;
      const shellBox = await shell.boundingBox();
      if (label === '移除源') await trigger.click();
      const opener = label === '移除源' ? page.getByRole('menuitem', { name: label }) : trigger;
      // The lazy picker and directory responses must mount before stepping its resize.
      const opening = await sampleSurfaceMorph(page, () => opener.click(), {
        ...selectors,
        realtimeOpening: true,
      });
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      const panel = dialog.locator('[data-shell-panel]');
      await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
      await expect(panel).toBeVisible();
      const panelBox = (await panel.boundingBox())!;
      const panelBottom = panelBox.y + panelBox.height;
      const settled = opening.at(-1)!;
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
            Math.abs(frame.headingInset - settled.headingInset) > 6 ||
            Math.abs(frame.closeInset - settled.closeInset) > 6 ||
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
      if (label === '新增源') {
        const originalPanel = await panel.elementHandle();
        await dialog.getByRole('button', { name: 'photos', exact: true }).click();
        await expect(panel).toHaveCSS('transform', 'none');
        const pickerHeight = (await panel.boundingBox())!.height;
        const changingStep = await sampleSurfaceMorph(
          page,
          () => dialog.getByRole('button', { name: '添加此文件夹', exact: true }).click(),
          selectors,
        );
        const confirmation = page.getByRole('dialog', { name: '替换已有源', exact: true });
        await expect(confirmation).toBeVisible();
        await expect(confirmation).toHaveAttribute('data-morph-origin', 'shell');
        await expect(
          confirmation.getByRole('heading', { name: '替换已有源', exact: true }),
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
        await expect(
          dialog.getByRole('button', { name: '添加此文件夹', exact: true }),
        ).toBeFocused();
        expect(await originalPanel!.evaluate((element) => element.isConnected)).toBe(true);
        await originalPanel!.dispose();
      }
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

test('anchors source removal to the shell after scrolling and restores the row trigger', async ({
  page,
}) => {
  await installMotionClock(page);
  await mockApi(
    page,
    2,
    undefined,
    Array.from({ length: 30 }, (_, index) => `/photos/source-${index}`),
  );
  await page.goto('/settings/sources');
  const trigger = page.getByRole('button', {
    name: '「source-29」的更多操作',
    exact: true,
  });
  await trigger.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  const dock = (await page.locator('[data-slot="shell-bar"]').boundingBox())!;
  await trigger.click();
  const frames = await sampleSurfaceMorph(
    page,
    () => page.getByRole('menuitem', { name: '移除源' }).click(),
    {
      surfaceSelector: '[data-slot="shell-surface"]',
      panelSelector: '[data-shell-panel]',
      contentSelector: '[data-slot="shell-content"]',
    },
  );
  expect(frames.length).toBeGreaterThan(5);
  expect(frames.filter((frame) => Math.abs(frame.panelBottom - dock.y - dock.height) > 2)).toEqual(
    [],
  );
  await page
    .getByRole('dialog', { name: '移除源', exact: true })
    .getByRole('button', { name: '取消', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
