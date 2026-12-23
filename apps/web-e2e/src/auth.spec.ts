import { expect, test } from '@playwright/test';

import { mockApi, smallAvif } from './support/mock-api';

test.use({ reducedMotion: 'reduce' });

test('demo search tip prefills an editable example once without taking focus', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: {
          demo: true,
          username: 'Guest',
          role: 'VIEWER',
          systemAdmin: false,
          userId: 7,
          libraryId: 1,
        },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.route('**/api/v1/semantic', (route) =>
    route.fulfill({
      json: { enabled: true, paused: false, total: 2, indexed: 2, failed: 0, error: null },
    }),
  );
  await page.goto('/photos');
  const center = page.getByRole('button', { name: 'DayR · AI 中心' });
  await center.focus();
  const tip = page.getByRole('dialog', { name: '试试 AI 智能搜索' });
  await expect(tip).toBeVisible();
  await expect(center).toBeFocused();
  await expect(tip.getByText('键盘快捷键')).toBeVisible();
  await tip.getByRole('button', { name: '试试看' }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('玩耍的小朋友');
  await expect(page).toHaveURL(/\/photos$/);
  await input.press('Enter');
  await expect(page).toHaveURL(/mode=hybrid/);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id] img').first()).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('dayr:demo:search-hint:v1')))
    .toBe('1');
  await expect(tip).toHaveCount(0);
});

test('demo guests enter without credentials, keep favorites and exit without admin controls', async ({
  page,
}) => {
  await mockApi(page);
  let active = false;
  const session = () =>
    active
      ? {
          setupRequired: false,
          user: {
            demo: true,
            username: 'Guest',
            role: 'VIEWER',
            systemAdmin: false,
            userId: 7,
            libraryId: 1,
          },
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        }
      : { setupRequired: false, demo: true, user: null, expiresAt: null };
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: session() }));
  await page.route('**/api/v1/auth/demo', (route) => {
    active = true;
    return route.fulfill({ json: session() });
  });
  await page.route('**/api/v1/auth/logout', (route) => {
    active = false;
    return route.fulfill({ status: 204 });
  });
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto('/photos');
  const enter = page.getByRole('button', { name: '体验 Demo' });
  await expect(page.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/CodecWang/day-r',
  );
  await expect(page.getByRole('link', { name: '用户文档' })).toHaveAttribute(
    'href',
    'https://dayr.codec.wang/',
  );
  await expect(page.getByText(/OpenStreetMap/)).toHaveCount(0);
  const source = () =>
    page.evaluate(
      () => JSON.parse(localStorage.getItem('day-r-preferences') ?? '{}').state?.mapSource,
    );
  await enter.click();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  expect(await source()).toMatchObject({ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' });
  await page.getByRole('button', { name: '添加到收藏' }).click();
  await expect(page.getByRole('button', { name: '取消收藏' })).toBeVisible();
  await expect(page.getByRole('button', { name: '下载原图' })).toHaveCount(0);
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '上传照片' })).toHaveCount(0);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (
      request.url().includes('/photos/upload') ||
      request.url().includes('/content-sources') ||
      request.url().includes('private.avif') ||
      request.postData()?.includes('private.avif')
    )
      requests.push(request.url());
  });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '模拟上传' }).click();
  const file = { name: 'private.avif', mimeType: 'image/avif', buffer: smallAvif };
  await (await chooser).setFiles([file, file]);
  const simulation = page.getByRole('dialog', { name: '模拟上传' });
  await expect(simulation.getByRole('alert')).toContainText('1 个重名文件');
  await expect(simulation.locator('canvas')).toHaveCount(2);
  await simulation.getByRole('button', { name: '模拟上传 2 张' }).click();
  await expect(simulation.getByText(/模拟完成/)).toBeVisible();
  await simulation.getByRole('button', { name: '关闭', exact: true }).last().click();
  expect(requests).toEqual([]);
  await page.route('**/api/v1/albums/album001', (route) =>
    route.fulfill({
      json: {
        albumId: 'album001',
        title: 'Weekend',
        temporary: true,
        coverId: null,
        pinned: false,
        featured: false,
        startDate: null,
        endDate: null,
      },
    }),
  );
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '添加照片', exact: true }).first().click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」' });
  await expect(picker.locator('[data-photo-id]').first()).toBeVisible();
  await expect(picker.getByRole('button', { name: /上传/ })).toHaveCount(0);
  await picker.getByRole('button', { name: '取消', exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/settings');
  for (const name of [
    '账户',
    '我的图库',
    '任务中心',
    'AI 模型',
    '标签管理',
    '关于',
    '地图',
    '仪表板',
  ]) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    if (name === '账户') await expect(page.getByRole('timer')).toContainText('体验剩余时间');
    if (name === '我的图库')
      await expect(page.getByRole('button', { name: '新建图库' })).toHaveCount(0);
    if (name === '任务中心')
      await expect(page.getByRole('button', { name: '维护工具' })).toHaveCount(0);
    if (name === 'AI 模型') {
      await page.getByRole('tab', { name: '语义理解' }).click();
      await expect(page.getByText('Chinese-CLIP RN50', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /启用语义搜索|停用语义搜索/ })).toHaveCount(0);
    }
  }
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(enter).toBeVisible();
  expect(await source()).toBe('offline');
  await enter.click();
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  expect(await source()).toMatchObject({ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' });
  await page.goto('/settings');
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(enter).toBeVisible();
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try the demo' })).toBeVisible();
});

test('settings switch libraries in place with fresh permissions and source data', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 375, height: 720 });
  let libraryId = 1;
  const libraries = [
    { id: 1, name: 'Default', role: 'OWNER' },
    { id: 2, name: 'Travel', role: 'EDITOR' },
    { id: 3, name: 'Family', role: 'VIEWER' },
  ];
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: {
          username: 'owner',
          systemAdmin: true,
          role: libraries[libraryId - 1].role,
          libraryId,
          userId: 1,
        },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.route('**/api/v1/libraries', (route) =>
    route.fulfill({ json: { currentId: libraryId, libraries } }),
  );
  let failSwitch = true;
  await page.route('**/api/v1/libraries/switch', (route) => {
    if (failSwitch) {
      failSwitch = false;
      return route.fulfill({ status: 503, json: { error: { message: 'Unavailable' } } });
    }
    libraryId = route.request().postDataJSON().libraryId;
    return route.fulfill({ json: { libraryId } });
  });
  await page.route('**/api/v1/content-sources', (route) => {
    const id = Number(route.request().headers()['x-dayr-library']);
    return route.fulfill({
      json: {
        sources: [
          {
            id,
            revision: 1,
            path: `/photos/source-${id}`,
            enabled: true,
            exclusions: [],
            lastScannedAt: null,
          },
        ],
      },
    });
  });
  await page.goto('/settings/sources');
  await expect(page.getByText('source-1', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '扫描全部' })).toBeEnabled();
  const navigations: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations.push(frame.url());
  });
  await page.getByRole('button', { name: /切换图库.*主图库/ }).click();
  await expect(page.getByRole('menuitemradio', { name: /Family/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.getByRole('menuitemradio', { name: /Travel/ }).click();
  const sources = page.getByRole('region', { name: '源', exact: true });
  await expect(sources.getByRole('alert')).toBeVisible();
  await expect(page.getByText('source-1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /切换图库.*主图库/ }).click();
  await page.getByRole('menuitemradio', { name: /Travel/ }).click();
  await expect(page.getByText('source-2', { exact: true })).toBeVisible();
  await expect(page.getByText('source-1', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '扫描全部' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /切换图库.*Travel/ })).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/sources$/);
  expect(navigations).toEqual([]);
});

test('member actions share a role menu and destructive changes require confirmation', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route('**/api/v1/libraries/members', (route) =>
    route.fulfill({
      json: {
        userId: 1,
        members: [
          { userId: 1, username: 'owner', role: 'OWNER' },
          { userId: 2, username: 'family.member', role: 'VIEWER' },
        ],
        invitations: [],
      },
    }),
  );
  await page.goto('/settings/libraries');
  await page.getByRole('button', { name: '成员与邀请' }).click();
  const role = page.getByRole('button', { name: /family\.member.*查看者/ });
  await expect(page.getByRole('button', { name: '移除', exact: true })).toHaveCount(0);
  await role.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: '查看者' })).toBeChecked();
  await page.getByRole('menuitem', { name: '移除', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '移除' });
  await expect(dialog).toContainText('family.member');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(role).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('library controls protect the bootstrap library and show the active storage scope', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/settings/libraries');
  const more = page.locator('[data-slot="card"]').getByRole('button', { name: '更多操作' });
  await more.press('Enter');
  await expect(page.getByRole('menuitem', { name: '删除图库' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: '重命名图库' }).click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(page.getByText('photos', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('1 位成员')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const location = page.getByRole('region', { name: '新图库默认存储位置' });
  await expect(location.getByText('默认', { exact: true })).toBeVisible();
  await expect(location.getByRole('button', { name: /设为默认/ })).toHaveCount(0);
  await page.getByRole('link', { name: '管理源' }).click();
  await expect(page).toHaveURL(/\/settings\/sources$/);
  await expect(page.getByText('主图库').first()).toBeVisible();
});

test('library cards show round member initials, overflow and current actions at both widths', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/libraries', (route) =>
    route.fulfill({
      json: {
        currentId: 1,
        libraries: [
          {
            id: 1,
            name: 'Default',
            role: 'OWNER',
            memberCount: 6,
            memberInitials: ['AL', 'BO', 'CA', 'DA'],
            sources: [{ label: 'photos', managed: true, enabled: true }],
          },
          {
            id: 2,
            name: 'Family',
            role: 'VIEWER',
            memberCount: 1,
            memberInitials: ['AL'],
            sources: [],
          },
        ],
      },
    }),
  );
  await page.goto('/settings/libraries');
  const cards = page.locator('[data-slot="card"]');
  await expect(cards).toHaveCount(2);
  const first = cards.first();
  await expect(first.locator('[data-slot="member-avatar"]')).toHaveText(['AL', 'BO', 'CA', 'DA']);
  await expect(first.getByText('+2', { exact: true })).toBeVisible();
  await expect(first.getByText('默认源', { exact: true })).toBeVisible();
  await expect(first.getByRole('heading', { name: /主图库/ }).getByText('当前图库')).toBeVisible();
  await expect(first.getByRole('button', { name: '成员与邀请' })).toBeVisible();
  await expect(cards.last().getByRole('button', { name: '成员与邀请' })).toHaveCount(0);
  await expect(cards.last().getByRole('button', { name: '切换到「Family」' })).toBeVisible();
  await expect(first.getByRole('button', { name: '开始扫描' })).toBeEnabled();
  await expect(first.getByRole('button', { name: '开始扫描' })).toHaveAttribute(
    'data-variant',
    'outline',
  );
  await expect(page.getByRole('button', { name: '新建图库' })).toHaveAttribute(
    'data-variant',
    'default',
  );
  await expect(cards.last().getByRole('button', { name: '开始扫描' })).toHaveCount(0);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(first.getByRole('link', { name: '管理源' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    expect(
      await first
        .locator('[data-slot="member-avatar"]')
        .first()
        .evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return (
            rect.width === rect.height &&
            parseFloat(getComputedStyle(el).borderRadius) >= rect.width / 2
          );
        }),
    ).toBe(true);
  }
});

test('new library morphs to folder selection and back in one dialog without losing the draft', async ({
  page,
}) => {
  await mockApi(page, 2, undefined, []);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
  await page.goto('/settings/libraries');
  const trigger = page.getByRole('button', { name: '新建图库' });
  await expect(page.getByRole('textbox', { name: '新图库名称' })).toHaveCount(0);
  await trigger.click();
  const create = page.getByRole('dialog', { name: '新建图库' });
  const name = create.getByRole('textbox', { name: '新图库名称' });
  await name.fill('Travel');
  await expect(create.getByRole('radio', { name: '默认源' })).toBeChecked();
  await create.getByRole('radio', { name: '选择源' }).click();
  const add = create.getByRole('button', { name: '新增源' });
  const original = await create.elementHandle();
  await add.click();
  const picker = page.getByRole('dialog', { name: '新增源' });
  await expect(picker).toBeVisible();
  await expect(page.locator('[role="dialog"]')).toHaveCount(1);
  expect(await picker.evaluate((element, prior) => element === prior, original)).toBe(true);
  await expect(picker.getByRole('heading', { name: '新增源' })).toBeFocused();
  await picker.getByRole('button', { name: 'photos', exact: true }).click();
  await picker.getByRole('button', { name: '新建文件夹' }).click();
  await expect(page.getByRole('textbox', { name: '文件夹名称' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(picker.getByRole('button', { name: '新建文件夹' })).toBeFocused();
  await picker.getByRole('button', { name: '2025', exact: true }).click();
  await picker.getByRole('button', { name: '添加此文件夹' }).click();
  await expect(add).toBeFocused();
  expect(await create.evaluate((element, prior) => element === prior, original)).toBe(true);
  await add.click();
  await expect(picker.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await expect(create.getByText('2025', { exact: true })).toBeVisible();
  await expect(name).toHaveValue('Travel');
  await expect(create.getByRole('button', { name: '创建并切换' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('the current library card opens members and invitations without losing focus', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/settings/libraries');
  const members = page.getByRole('button', { name: '成员与邀请' });
  await members.press('Enter');
  await expect(members).toHaveAttribute('aria-expanded', 'true');
  const card = page.locator('[data-slot="card"]').filter({ has: members });
  const folder = await card.getByText('photos', { exact: true }).boundingBox();
  expect(folder!.y + folder!.height).toBeLessThanOrEqual((await members.boundingBox())!.y);
  const invite = card.getByRole('button', { name: '创建链接' });
  await expect(invite).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await invite.click();
  await expect(page.getByRole('dialog', { name: '创建链接' }).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(invite).toBeFocused();
  await members.press('Enter');
  await expect(members).toHaveAttribute('aria-expanded', 'false');
  await expect(invite).toHaveCount(0);
  await expect(members).toBeFocused();
});

test('multiple locations use a single default setting under Libraries', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/storage/locations', (route) =>
    route.fulfill({
      json: {
        defaultRoot: '/photos',
        roots: [
          {
            path: '/photos',
            displayPath: '/photos',
            writable: true,
            available: true,
            freeBytes: 123456789,
          },
          {
            path: '/other',
            displayPath: '/other',
            writable: true,
            available: true,
            freeBytes: 45678,
          },
        ],
      },
    }),
  );
  await page.goto('/settings/storage');
  await expect(page).toHaveURL(/\/settings\/libraries#default-location$/);
  const section = page.getByRole('region', { name: '新图库默认存储位置' });
  await expect(section.getByText('默认', { exact: true })).toBeVisible();
  await expect(section.getByRole('button', { name: /设为默认/ })).toHaveCount(1);
});

test('managed owner confirms the irreversible move to disk trash', async ({ page }) => {
  await mockApi(page);
  const name = '小明的旅行图库';
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: {
          username: 'owner',
          role: 'OWNER',
          systemAdmin: false,
          userId: 2,
          libraryId: 2,
          managed: true,
        },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.route('**/api/v1/libraries', (route) =>
    route.fulfill({
      json: {
        currentId: 2,
        libraries: [
          {
            id: 2,
            name,
            role: 'OWNER',
            memberCount: 1,
            sources: [{ label: 'Travel', managed: true, enabled: true }],
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/libraries/deletion-preview', (route) =>
    route.fulfill({ json: { name, photos: 4, albums: 2, members: 1, managed: true, busy: false } }),
  );
  await page.route('**/api/v1/libraries/current', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto('/settings/libraries');
  await expect(page.getByRole('heading', { name: '新图库默认存储位置' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '管理源' })).toHaveCount(0);
  await page.locator('[data-slot="card"]').getByRole('button', { name: '更多操作' }).click();
  await page.getByRole('menuitem', { name: '删除图库' }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: '删除图库' });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('textbox').fill(name);
  await expect(dialog).toContainText('无法撤销');
  await expect(dialog).toContainText('.dayr-trash');
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  const deletion = page.waitForRequest(
    (request) => request.method() === 'DELETE' && request.url().endsWith('/libraries/current'),
  );
  await confirm.click();
  expect((await deletion).postDataJSON()).toEqual({ name });
  await expect(page).toHaveURL(/\/photos$/);
});

test('existing accounts confirm invitations before joining and switching libraries', async ({
  page,
}) => {
  await mockApi(page);
  const token = 'c'.repeat(64);
  let joined = false;
  await page.route('**/api/v1/auth/invitation', (route) =>
    route.fulfill({ json: { name: 'Travel', role: 'EDITOR' } }),
  );
  await page.route('**/api/v1/auth/join', (route) => {
    expect(route.request().postDataJSON()).toEqual({ token });
    joined = true;
    return route.fulfill({ json: { libraryId: 2 } });
  });
  await page.goto(`/invite#${token}`);
  await expect(page.getByText('使用账户「owner」加入')).toBeVisible();
  expect(joined).toBe(false);
  await page.getByRole('button', { name: '确认加入' }).click();
  await expect(page).toHaveURL(/\/photos$/);
  expect(joined).toBe(true);
});

test('anonymous shares load without mounting the private shell', async ({ page }) => {
  const token = 's'.repeat(43);
  const paths: string[] = [];
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    paths.push(new URL(request.url()).pathname);
    return route.fulfill({ json: { title: 'Trip', photos: [] } });
  });
  await page.goto(`/shared#${token}`);
  await expect(page.getByRole('heading', { name: 'Trip' })).toBeVisible();
  await expect(page.locator('[data-slot="shell-bar"]')).toHaveCount(0);
  expect(new Set(paths)).toEqual(new Set(['/api/v1/public/shared']));
});

test('an invitation supports registration without exposing a private library first', async ({
  page,
}) => {
  await mockApi(page);
  const token = 'a'.repeat(64);
  let joined = false;
  const session = () => ({
    setupRequired: false,
    user: joined
      ? { username: 'guest', role: 'VIEWER', systemAdmin: false, userId: 2, libraryId: 1 }
      : null,
    expiresAt: joined ? new Date(Date.now() + 3600000).toISOString() : null,
  });
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: session() }));
  await page.route('**/api/v1/auth/invitation', (route) =>
    route.fulfill({ json: { name: 'Family', role: 'VIEWER' } }),
  );
  await page.route('**/api/v1/auth/join', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      token,
      registration: { username: 'guest', password: 'testing user registration' },
    });
    joined = true;
    return route.fulfill({ json: session() });
  });
  await page.goto(`/invite#${token}`);
  await expect(page.getByText(/受邀加入「Family」/)).toBeVisible();
  await expect(page.locator('[data-slot="shell-bar"]')).toHaveCount(0);
  await page.getByLabel('用户名', { exact: true }).fill('guest');
  await page.getByLabel('密码', { exact: true }).fill('testing user registration');
  await page.getByRole('button', { name: '注册并加入' }).click();
  await expect(page).toHaveURL(/\/photos$/);
  await expect(page.getByRole('button', { name: '上传照片' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '照片 p0000001' })).toBeVisible();
});

test('favorites can be added and removed by a viewer without editing the library', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false, userId: 2, libraryId: 1 },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto('/photos');
  const photo = page.getByRole('button', { name: '照片 p0000001', exact: true });
  const tileHearts = page.locator('[data-photo-id]').getByRole('button', { name: /收藏/ });
  await expect(photo).toBeVisible();
  await expect(tileHearts).toHaveCount(0);
  await photo.click();
  const add = page.getByRole('button', { name: '添加到收藏', exact: true });
  await add.click();
  const remove = page.getByRole('button', { name: '取消收藏', exact: true });
  await expect(remove).toHaveAttribute('aria-pressed', 'true');
  await expect(remove).toBeEnabled();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/favorites');
  await expect(page.locator('[data-photo-id]')).toHaveCount(1);
  await photo.hover();
  await expect(tileHearts).toHaveCount(0);
  await photo.click();
  await remove.click();
  await expect(add).toBeEnabled();
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await expect(page.getByRole('heading', { name: '还没有收藏的照片' })).toBeVisible();
});

test('browser preferences survive account switches without crossing accounts', async ({ page }) => {
  await mockApi(page);
  let userId = 2;
  let libraryId = 1;
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: {
          username: `guest${userId}`,
          role: 'VIEWER',
          systemAdmin: false,
          userId,
          libraryId,
        },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.goto('/settings/appearance');
  await page.getByRole('radio', { name: '纯色' }).click();
  await expect(page.getByRole('button', { name: /切换图库/ })).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-material', 'solid');
  libraryId = 2;
  await page.goto('/settings');
  await expect(page.getByRole('radio', { name: '纯色' })).toBeChecked();
  await expect(page.getByText('当前图库', { exact: true })).toHaveCount(0);
  await page.goto('/settings/overview');
  await expect(page.getByText('主图库', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /切换图库/ })).toHaveCount(0);
  userId = 3;
  await page.goto('/settings/appearance');
  await expect(page.getByRole('radio', { name: '纯色' })).not.toBeChecked();
  userId = 2;
  await page.reload();
  await expect(page.getByRole('radio', { name: '纯色' })).toBeChecked();
});

test('username changes validate, retain edits on conflict and update the signed-in account', async ({
  page,
}) => {
  await mockApi(page);
  const currentPassword = 'old test password';
  await page.route('**/api/v1/auth/change-username', (route) => {
    const body = route.request().postDataJSON();
    if (body.newUsername === 'taken')
      return route.fulfill({ status: 409, json: { error: { code: 'CONFLICT' } } });
    expect(body).toEqual({ currentPassword, newUsername: 'DayR.Test' });
    return route.fulfill({
      json: {
        setupRequired: false,
        user: { username: body.newUsername, role: 'OWNER', systemAdmin: true },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    });
  });
  await page.goto('/settings/account');
  const account = page.getByRole('region', { name: '账户' });
  await expect(account.locator('input')).toHaveCount(0);
  const edit = account.getByRole('button', { name: '修改用户名' });
  await edit.click();
  const dialog = page.getByRole('dialog', { name: '修改用户名' });
  const name = dialog.getByLabel('新用户名');
  const save = dialog.getByRole('button', { name: '保存' });
  await expect(name).toHaveValue('owner');
  const current = dialog.getByLabel('当前密码');
  await save.click();
  await expect(current).toBeFocused();
  await expect(current).toHaveAccessibleDescription('请填写「当前密码」。');
  await current.fill(currentPassword);
  for (const value of ['owner', 'bad name', 'taken']) {
    await name.fill(value);
    await save.click();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
  }
  await expect(name).toHaveAccessibleDescription(/已被使用/);
  await current.fill('another test password');
  await expect(name).toHaveAccessibleDescription(/已被使用/);
  await current.fill(currentPassword);
  await name.fill('DayR.Test');
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(account.locator('dd').first()).toHaveText('DayR.Test');
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(dialog.getByLabel('当前密码')).toHaveValue('');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toHaveCount(0);
});

test('account validates password changes, handles errors and clears private state on success', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: {
          language: 'en',
          material: 'solid',
          sessionOwner: 'owner',
          recentPhotoSearches: ['private search'],
        },
        version: 0,
      }),
    );
  });
  const currentPassword = 'old test password';
  const newPassword = 'new password';
  const responses = [
    { status: 400, json: { error: { code: 'INVALID_CURRENT_PASSWORD' } } },
    { status: 400, json: { error: { code: 'VALIDATION_ERROR' } } },
    { status: 429, json: { error: { code: 'RATE_LIMITED' } } },
    { status: 204 },
  ];
  await page.route('**/api/v1/auth/change-password', (route) => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(request.headers()['x-dayr-request']).toBe('1');
    expect(request.postDataJSON()).toEqual({ currentPassword, newPassword });
    return route.fulfill(responses.shift()!);
  });
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Account' }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  const account = page.getByRole('region', { name: 'Account' });
  await expect(account.locator('dd')).toHaveText(['owner', 'Owner', 'Yes']);
  await expect(account.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await account.getByRole('button', { name: 'Change password' }).click();
  const dialog = page.getByRole('dialog', { name: 'Change password' });
  await expect(dialog.getByText(/all devices/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  const submit = dialog.getByRole('button', { name: 'Save' });
  const next = dialog.getByLabel('New password', { exact: true });
  const confirm = dialog.getByLabel('Confirm new password');
  await dialog.getByLabel('Current password').fill(currentPassword);
  for (const value of ['a'.repeat(11), 'a'.repeat(129), currentPassword]) {
    await next.fill(value);
    await confirm.fill(value);
    await submit.click();
    await expect(next).toBeFocused();
    await expect(next).toHaveAttribute('aria-invalid', 'true');
  }
  await next.fill(newPassword);
  await submit.click();
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveAccessibleDescription("The new passwords don't match.");
  await next.fill('another test password');
  await expect(confirm).toHaveAttribute('aria-invalid', 'false');
  await next.fill(newPassword);
  await confirm.fill(newPassword);
  for (const message of [/Incorrect current password/, /Invalid request/, /Too many requests/]) {
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText(message);
  }
  await submit.click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(/Password changed/)).toBeVisible();
  await expect(page).toHaveURL(/\/photos$/);
  expect(await page.evaluate(() => localStorage.getItem('day-r-preferences'))).not.toContain(
    'private search',
  );
});

test('viewers can open account settings and an expired password change returns to sign-in', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    }),
  );
  await page.route('**/api/v1/auth/change-password', (route) => route.fulfill({ status: 401 }));
  await page.goto('/settings/account');
  await expect(page.getByRole('link', { name: '账户' })).toHaveAttribute('aria-current', 'page');
  const account = page.getByRole('region', { name: '账户' });
  await expect(account.locator('dd')).toHaveText(['guest', '查看者', '否']);
  await account.getByRole('button', { name: '修改密码' }).click();
  const dialog = page.getByRole('dialog', { name: '修改密码' });
  await dialog.getByLabel('当前密码').fill('old test password');
  await dialog.getByLabel('新密码', { exact: true }).fill('new test password');
  await dialog.getByLabel('确认新密码').fill('new test password');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  await expect(account).toHaveCount(0);
  await expect(page.getByText(/密码已修改/)).toHaveCount(0);
});

test('returns to sign-in at the session deadline without waiting for a private request', async ({
  page,
}) => {
  const now = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: now });
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false },
        expiresAt: new Date(now.getTime() + 60_000).toISOString(),
      },
    }),
  );
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: '照片 p0000001' })).toBeVisible();
  await expect(page.getByRole('button', { name: '上传照片' })).toHaveCount(0);
  await page.clock.fastForward(61_000);
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000001' })).toHaveCount(0);
});

test.describe('English browser', () => {
  test.use({ locale: 'en-US' });

  test('setup follows the browser until a language is saved', async ({ page }) => {
    await page.route('**/api/v1/auth/session', (route) =>
      route.fulfill({ json: { setupRequired: true, user: null, expiresAt: null } }),
    );
    await page.goto('/');
    await expect(page.getByLabel('Setup code')).toBeVisible();
    await page.getByRole('button', { name: '简体中文' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
    await page.reload();
    await expect(page.getByRole('button', { name: 'English' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  });
});

test('claims once, restores the session, signs out and signs in without exposing private data', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await mockApi(page);
  let setupRequired = true;
  let signedIn = false;
  const privateRequests: string[] = [];
  const credentials = { username: 'library.owner', password: 'password for mock only' };
  const code = '0123456789abcdef0123456789abcdef';
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/v1/') && !path.startsWith('/api/v1/auth/'))
      privateRequests.push(path);
  });
  await page.route('**/api/v1/auth/*', async (route) => {
    const request = route.request();
    const action = new URL(request.url()).pathname.split('/').at(-1);
    if (action !== 'session') {
      expect(request.method()).toBe('POST');
      expect(request.headers()['x-dayr-request']).toBe('1');
      if (action === 'logout') {
        signedIn = false;
        return route.fulfill({ status: 204 });
      }
      expect(action).toBe(setupRequired ? 'setup' : 'login');
      expect(request.postDataJSON()).toEqual(
        setupRequired ? { ...credentials, code } : credentials,
      );
      setupRequired = false;
      signedIn = true;
    }
    return route.fulfill({
      json: {
        setupRequired,
        user: signedIn
          ? { username: credentials.username, role: 'OWNER', systemAdmin: true }
          : null,
        expiresAt: signedIn ? new Date(Date.now() + 3600_000).toISOString() : null,
      },
    });
  });

  await page.goto('/settings');
  await page.getByRole('button', { name: 'English' }).click();
  const help = page.getByRole('button', { name: 'Missing or expired setup code?' });
  await expect(help).toHaveAttribute('aria-expanded', 'false');
  await help.click();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => sessionStorage.setItem('copied', text) },
    });
  });
  for (const [label, command] of [
    ['Docker', 'docker compose exec api node apps/api/dist/setup.js'],
    ['Source', 'pnpm auth:setup'],
  ]) {
    await page.getByRole('button', { name: `Copy command: ${label}` }).click();
    expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe(command);
  }
  await expect(page.getByLabel('Setup code')).toHaveAttribute('aria-invalid', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await help.click();
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await expect(page.getByLabel('Setup code')).toBeFocused();
  await expect(page.getByLabel('Setup code')).toHaveAccessibleDescription(
    'Enter a value for “Setup code”.',
  );
  await page.getByLabel('Setup code').fill('bad');
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await expect(page.getByLabel('Setup code')).toHaveAccessibleDescription(
    /32-character hexadecimal code/,
  );
  await page.getByLabel('Setup code').fill(code);
  await page.getByLabel('Username').fill(credentials.username);
  await page.getByLabel('Password').fill(credentials.password);
  expect(privateRequests).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Create administrator' }).click();
  const logout = page.getByRole('button', { name: 'Sign out' });
  await expect(logout).toBeVisible();
  await page.reload();
  await logout.click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Setup code')).toHaveCount(0);
  await expect(help).toHaveCount(0);
  await expect(page.locator('[data-slot="shell-bar"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Username')).toHaveAccessibleDescription(
    'Enter a value for “Username”.',
  );
  await page.getByLabel('Username').fill(credentials.username);
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Password')).toHaveAccessibleDescription('Use 12-128 characters.');
  await page.getByLabel('Password').fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('[data-slot="shell-bar"]')).toBeVisible();
});

test('viewer cannot open sources, and an expired session removes private state', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    }),
  );
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { sessionOwner: 'guest', recentPhotoSearches: ['private search'] },
        version: 0,
      }),
    );
  });
  await page.goto('/settings/sources');
  await expect(page.getByRole('alert').filter({ hasText: /权限/ })).toBeVisible();
  await expect(page.getByRole('link', { name: '源' })).toHaveCount(0);
  await page.route('**/api/v1/photos?*', (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: 'UNAUTHORIZED', message: 'Expired' } },
    }),
  );
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('day-r-preferences'))).not.toContain(
    'private search',
  );
});
