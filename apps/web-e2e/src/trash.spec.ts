import { expect, test, type Locator, type Page } from '@playwright/test';

import { date, mockApi, photo } from './support/mock-api';

test.use({ reducedMotion: 'reduce' });

const photoId = 'p0000001';
const item = { photoId, fileName: 'one.jpg', trashedAt: date, available: true, photo: photo(1) };
const second = { ...item, photoId: 'p0000002', fileName: 'two.jpg', photo: photo(2) };
const missing = {
  ...second,
  available: false,
  photo: { ...photo(2), thumbnails: [], blurHash: '' },
};
const file = { photoId, id: 1, sourceId: 2, revision: 4, path: '/photos/one.jpg', reason: null };
const taskId = 'a538864a-babb-4dda-baf4-4dd696d42511';
const retryId = '30979661-e93a-405d-84e4-69c18440bd29';
const snapshot = 'a'.repeat(64);
const longName = `IMG_${'0123456789'.repeat(12)}.jpg`;
const longFolder = 'vacation'.repeat(8);

async function expectAlignedCopy(row: Locator, name: string) {
  const copy = row.getByRole('button', { name: '复制文件路径', exact: true });
  await expect(copy).toBeInViewport({ ratio: 1 });
  const controls = [
    row.getByRole('checkbox'),
    row.getByRole('button', { name: /查看完整路径/ }),
    row.getByText(name, { exact: true }),
    copy,
  ];
  const centers = await Promise.all(
    controls.map((control) =>
      control.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return rect.top + rect.height / 2;
      }),
    ),
  );
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
  expect(
    await row.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(1);
}

async function completedTask(page: Page) {
  await page.route(`**/api/v1/deletions/${taskId}`, (route) =>
    route.fulfill({ json: { pending: 0, failed: 0 } }),
  );
}
const expected = {
  photoIds: [photoId],
  deleteFileIds: [1],
  sourceVersions: [{ id: 2, revision: 4 }],
};

async function role(page: Page, role: string) {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'member', role, systemAdmin: false },
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      },
    }),
  );
}

test('viewers cannot see or request trash even by direct link', async ({ page }) => {
  await role(page, 'VIEWER');
  const requests: string[] = [];
  page.on('request', (request) => {
    if (/\/api\/v1\/(trash|deletions)/.test(request.url())) requests.push(request.url());
  });
  await page.goto('/photos');
  await expect(page.getByRole('heading', { name: '照片', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '更多操作' }).click();
  await expect(page.getByRole('menuitem', { name: '我的收藏' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /回收站/ })).toHaveCount(0);
  await page.goto('/trash');
  await expect(page.getByRole('alert').filter({ hasText: '没有访问权限' })).toBeVisible();
  expect(requests).toEqual([]);
});

test('an owner without storage rights cannot open duplicate file paths', async ({ page }) => {
  await role(page, 'OWNER');
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/storage/')) requests.push(request.url());
  });
  await page.goto('/settings/overview');
  await expect(page.getByRole('heading', { name: '仪表板' })).toBeVisible();
  await expect(page.getByRole('link', { name: '管理重复文件' })).toHaveCount(0);
  await page.goto('/settings/overview/duplicates');
  await expect(page.getByRole('alert').filter({ hasText: '没有访问权限' })).toBeVisible();
  expect(requests).toEqual([]);
});

test('desktop duplicate management returns to the dashboard with B', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/overview/duplicates');
  await expect(
    page.getByRole('region', { name: '管理重复文件' }).getByRole('link', { name: '仪表板' }),
  ).toHaveAttribute('aria-keyshortcuts', 'b');
  await page.keyboard.press('b');
  await expect(page).toHaveURL(/\/settings\/overview$/);
});

test('dashboard groups duplicates across sources and confirms only chosen copies', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await mockApi(page, 2, undefined, ['/mnt/camera/photos', '/mnt/phone/photos']);
  const items = [1, 2].map((index) => ({
    photo: photo(index),
    bytes: index * 1000000,
    files: [
      {
        ...file,
        photoId: photo(index).photoId,
        sourceId: 1,
        id: index,
        path:
          index === 1
            ? '/mnt/camera/photos/2026/1.jpg'
            : `/mnt/camera/photos/${longFolder}/${longName}`,
      },
      {
        ...file,
        photoId: photo(index).photoId,
        id: index + 2,
        path: `/mnt/phone/photos/${index}.jpg`,
        reason: index === 1 ? 'Read only' : null,
      },
    ],
  }));
  let moved = false;
  await page.route('**/api/v1/storage/duplicates?**', (route) =>
    route.fulfill({
      json: { items: moved ? [] : items, hasMore: false },
    }),
  );
  await page.route('**/api/v1/photos/delete-copies', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      photoIds: items.map((item) => item.photo.photoId),
      deleteFileIds: [1, 2],
      sourceVersions: [{ id: 1, revision: 4 }],
    });
    moved = true;
    return route.fulfill({ json: { count: 2, taskId } });
  });
  let polls = 0;
  await page.route(`**/api/v1/deletions/${taskId}`, (route) =>
    route.fulfill({ json: { pending: polls++ ? 0 : 2, failed: 0 } }),
  );
  await page.goto('/settings/overview');
  await page.getByRole('button', { name: '图库健康度' }).click();
  await expect(page.getByText('可删除的重复文件大小')).toBeVisible();
  await expect(page.locator('main')).not.toContainText('.dayr-trash');
  await page.getByRole('link', { name: '管理重复文件' }).click();
  await expect(page.getByRole('link', { name: '返回', exact: true })).toHaveAttribute(
    'href',
    '/settings/overview',
  );
  await expect(page.getByRole('combobox', { name: '源' })).toHaveCount(0);
  const choices = page.getByRole('checkbox');
  await expect(choices).toHaveCount(4);
  await expect(choices.first()).toHaveAccessibleName('camera › photos › 2026 › 1.jpg');
  const longRow = page.locator('[data-slot="field"]').filter({ hasText: longName });
  await expectAlignedCopy(longRow, longName);
  await expect(page.locator('main')).not.toContainText('/mnt/');
  const location = page.getByText('camera › photos › 2026', { exact: true }).first();
  const fileName = page.getByText('1.jpg', { exact: true }).first();
  expect((await fileName.boundingBox())!.y).toBeCloseTo((await location.boundingBox())!.y, 0);
  await location.click();
  await expect(page.getByText('/mnt/camera/photos/2026/1.jpg', { exact: true })).toBeVisible();
  await expect(choices.first()).not.toBeChecked();
  await location.click();
  await expect(choices.nth(1)).toBeDisabled();
  await choices.nth(0).press('Space');
  await choices.nth(2).click();
  const submit = page.getByRole('button', { name: '删除所选文件', exact: true });
  await expect(page.getByText(/共 3 MB/)).toBeVisible();
  await expect(choices.nth(3)).toBeDisabled();
  await expect(choices.nth(0)).toBeChecked();
  await expect(choices.nth(2)).toBeChecked();
  await choices.nth(2).click();
  await expect(choices.nth(3)).toBeEnabled();
  await expect(choices.nth(1)).toBeDisabled();
  await choices.nth(2).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await submit.click();
  const dialog = page.getByRole('dialog', { name: '删除所选文件' });
  await expect(dialog).toContainText('已选择：2 个文件，共 3 MB');
  await expect(dialog).not.toContainText(/移动|dayr-trash/);
  await expect(dialog).not.toContainText('/mnt/');
  await expect(dialog).not.toContainText('phone › photos');
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  const first = dialog.getByRole('listitem').first();
  const folder = (await first.getByText('camera › photos › 2026', { exact: true }).boundingBox())!;
  const filename = (await first.getByText('1.jpg', { exact: true }).boundingBox())!;
  expect(folder.x).toBeLessThan(filename.x);
  expect(folder.y).toBeCloseTo(filename.y, 0);
  await expect(dialog.getByRole('button', { name: '复制文件路径' }).last()).toBeInViewport({
    ratio: 1,
  });
  await dialog
    .getByRole('button', { name: '查看完整路径: camera › photos › 2026' })
    .first()
    .click();
  await expect(dialog.locator('code')).toHaveText(items[0].files[0].path);
  expect(moved).toBe(false);
  const confirm = dialog.getByRole('button', { name: '删除所选文件' });
  await confirm.click();
  await expect(confirm).toHaveAttribute('aria-busy', 'true');
  await expect(confirm).toBeDisabled();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('文件操作记录')).toHaveCount(0);
  await expect(page.getByText('没有重复文件')).toBeVisible();
});

test('trash fits three square previews across a phone without captions', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 650 });
  await role(page, 'EDITOR');
  const items = Array.from({ length: 12 }, (_, index) => {
    const image = photo(index + 1);
    return { ...item, photoId: image.photoId, photo: image, fileName: `photo-${index}.jpg` };
  });
  await page.route('**/api/v1/trash/photos', (route) => route.fulfill({ json: { items } }));
  await page.goto('/trash');
  const tiles = page.locator('[data-photo-id]');
  await expect(tiles).toHaveCount(12);
  const tile = tiles.first();
  await expect(tile.locator('img')).toHaveCSS('object-fit', 'cover');
  const bounds = (await tile.boundingBox())!;
  expect(bounds.width).toBeCloseTo(bounds.height, 0);
  expect((await tiles.nth(2).boundingBox())!.y).toBeCloseTo(bounds.y, 0);
  await expect(page.getByText('photo-11.jpg')).toHaveCount(0);
  await expect(page.locator('figcaption')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '取消选择' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '选择已加载照片' })).toBeEnabled();
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.locator('[data-photo-action][aria-pressed="true"]')).toHaveCount(12);
  await page.keyboard.press('Delete');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('trash viewer skips unavailable photos and only loads trash media', async ({ page }) => {
  await role(page, 'EDITOR');
  const requests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/v1/photos/p')) requests.push(path);
  });
  await page.route('**/api/v1/trash/photos', (route) =>
    route.fulfill({
      json: { items: [item, missing, { ...item, photoId: 'p0000003', photo: photo(3) }] },
    }),
  );
  await page.goto('/trash');
  const trigger = page.getByRole('button', { name: '预览照片 p0000001' });
  await trigger.click();
  const viewer = page.getByRole('dialog', { name: '照片信息' });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toBeVisible();
  await expect(viewer.getByText('已选择：0', { exact: true })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(viewer.getByText('已选择：1', { exact: true })).toBeVisible();
  await page.keyboard.press('i');
  await expect(viewer.getByRole('complementary')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(viewer.locator('[data-viewer-image="p0000003"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '预览照片 p0000003' })).toBeFocused();
  expect([...new Set(requests)].sort()).toEqual([
    '/api/v1/photos/p0000001/thumbnails/trash',
    '/api/v1/photos/p0000003/thumbnails/trash',
  ]);
});

test('editors can restore available photos but cannot purge', async ({ page }) => {
  await role(page, 'EDITOR');
  let restored = false;
  await page.route('**/api/v1/trash/photos/count', (route) =>
    route.fulfill({ json: { count: restored ? 0 : 2 } }),
  );
  await page.route('**/api/v1/trash/photos', (route) =>
    route.fulfill({
      json: { items: restored ? [] : [item, missing] },
    }),
  );
  await page.route('**/api/v1/trash/photos/restore', (route) => {
    expect(route.request().postDataJSON()).toEqual({ photoIds: [photoId] });
    restored = true;
    return route.fulfill({ json: { count: 1 } });
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/photos');
  const more = page.getByRole('button', { name: '更多操作' });
  await more.click();
  const link = page.getByRole('menuitem', { name: /回收站/ });
  await expect(link).toContainText('2');
  await link.click();
  await expect(page).toHaveURL(/\/trash$/);
  await expect(page.getByRole('link', { name: '照片', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const restore = page.getByRole('button', { name: '恢复' });
  const trash = page.getByRole('region', { name: '回收站' });
  await expect(page.getByText('2 张照片', { exact: true })).toBeVisible();
  const preview = trash.getByRole('img', { name: '照片 p0000001' });
  await expect(preview).toHaveAttribute(
    'src',
    new RegExp(`/api/v1/photos/${photoId}/thumbnails/trash\\?type=`),
  );
  await expect
    .poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(restore).toHaveCount(0);
  await expect(trash.getByRole('button', { name: '预览照片 p0000002' })).toHaveCount(0);
  const view = trash.getByRole('button', { name: '预览照片 p0000001' });
  await view.press('Enter');
  const viewer = page.getByRole('dialog', { name: '照片信息' });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toBeVisible();
  await expect(viewer.getByRole('button', { name: /删除|照片信息|下一张/ })).toHaveCount(0);
  await viewer.getByRole('button', { name: '选择', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(view).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(trash.getByText('one.jpg')).toHaveCount(0);
  const unavailable = trash.getByRole('button', { name: '照片 p0000002', exact: true });
  await unavailable.click();
  await expect(trash.locator('p').filter({ hasText: /原始?文件不可用/ })).toHaveCount(0);
  await expect(unavailable).toHaveAccessibleDescription('原始文件不可用，无法恢复。');
  await expect(restore).toBeDisabled();
  await unavailable.click();
  await expect(page.getByRole('button', { name: '清空回收站' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '删除原始文件' })).toHaveCount(0);
  await restore.click();
  await expect(page.getByText('回收站为空')).toBeVisible();
  await expect(page.getByText('已恢复 1 张照片')).toBeVisible();
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/photos$/);
  await more.click();
  await expect(link).toHaveText('回收站');
});

for (const action of ['restore', 'purge'] as const) {
  test(`trash selection supports batch ${action}`, async ({ page }) => {
    await mockApi(page);
    await completedTask(page);
    await page.route('**/api/v1/deletions', (route) => route.fulfill({ json: { items: [] } }));
    await page.route('**/api/v1/trash/photos/purge-preview', (route) => {
      expect(route.request().postDataJSON()).toEqual({ photoIds: [photoId, second.photoId] });
      return route.fulfill({ json: { count: 2, eligible: 2, skipped: 0, orphaned: 0, snapshot } });
    });
    await page.setViewportSize({ width: 320, height: 640 });
    let done = false;
    await page.route('**/api/v1/trash/photos', (route) =>
      route.fulfill({ json: { items: done ? [] : [item, second] } }),
    );
    await page.route(`**/api/v1/trash/photos/${action}`, (route) => {
      const photoIds = [photoId, second.photoId];
      expect(route.request().postDataJSON()).toEqual(
        action === 'restore' ? { photoIds } : { photoIds, snapshot },
      );
      done = true;
      return route.fulfill({
        json: action === 'restore' ? { count: 2 } : { count: 2, taskId },
      });
    });
    await page.goto('/trash');
    const all = page.getByRole('button', { name: '选择已加载照片' });
    const more = page.getByRole('button', { name: '更多操作', exact: true });
    const selectAll = page.getByRole('menuitem', { name: '选择已加载照片' });
    const clear = page.getByRole('button', { name: '取消选择' });
    await expect(clear).toBeHidden();
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    await expect(clear).toBeEnabled();
    await expect(all).toBeHidden();
    await more.click();
    await selectAll.click();
    await expect(more).toBeFocused();
    await more.click();
    await expect(selectAll).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '清空回收站' })).toHaveCount(0);
    await expect(page.getByText('已选择：2').filter({ visible: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    await page.getByRole('button', { name: '取消选择' }).click();
    await all.click();
    if (action === 'restore') await page.getByRole('button', { name: '恢复' }).click();
    else {
      await more.press('Enter');
      const purge = page.getByRole('menuitem', { name: '删除原始文件' });
      await purge.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toHaveAccessibleDescription(
        '将删除所选 2 张照片的全部原始文件。已删除照片的星级、标签和相册关联将无法恢复。',
      );
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(more).toBeFocused();
      expect(done).toBe(false);
      await more.click();
      await purge.click();
      await dialog.getByRole('button', { name: '删除原始文件' }).click();
    }
    await expect(page.getByText('回收站为空')).toBeVisible();
  });
}

test('single original uses a short confirmation and history opens on demand even in empty trash', async ({
  page,
}) => {
  await mockApi(page);
  let empty = false;
  let historyRequests = 0;
  await completedTask(page);
  await page.route('**/api/v1/trash/photos', (route) =>
    route.fulfill({ json: { items: empty ? [] : [item] } }),
  );
  await page.route('**/api/v1/trash/photos/purge-preview', (route) =>
    route.fulfill({
      json: { count: 1, eligible: 1, skipped: 0, orphaned: 0, snapshot },
    }),
  );
  await page.route('**/api/v1/trash/photos/purge', (route) => {
    empty = true;
    return route.fulfill({ json: { count: 1, taskId } });
  });
  await page.route('**/api/v1/deletions', (route) => {
    historyRequests++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto('/trash');
  const hint = page.getByText(
    '回收站不会自动清空。清空回收站或删除其中的照片时，将一并删除原始文件。',
  );
  await expect(hint.locator('sup')).toHaveText('*');
  const note = page.getByText(/\.dayr-trash/);
  await expect(note).toBeVisible();
  const tile = page.locator('[data-photo-id]').first();
  await expect(tile).toBeVisible();
  expect((await note.boundingBox())!.y).toBeGreaterThan((await tile.boundingBox())!.y);
  await page.getByRole('button', { name: '选择已加载照片' }).click();
  await page.getByRole('button', { name: '删除原始文件' }).click();
  const dialog = page.getByRole('dialog', { name: '删除原始文件' });
  await expect(dialog).toContainText(
    '将删除这张照片的原始文件。删除后，照片的星级、标签和相册关联将无法恢复。',
  );
  await expect(dialog).not.toContainText(/副本|跳过|移动|dayr-trash/);
  await dialog.getByRole('button', { name: '删除原始文件' }).click();
  await expect(page.getByText('回收站为空')).toBeVisible();
  expect(historyRequests).toBe(0);
  const more = page.getByRole('button', { name: '更多操作' });
  await more.press('Enter');
  await page.getByRole('menuitem', { name: '文件操作记录' }).press('Enter');
  await expect(page.getByRole('dialog', { name: '文件操作记录' })).toContainText(
    '还没有文件操作记录',
  );
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
});

test('compact history shows older entries on demand and keeps copy controls reachable', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.route('**/api/v1/trash/photos', (route) => route.fulfill({ json: { items: [] } }));
  const files = Array.from({ length: 31 }, (_, id) => ({
    id: id + 1,
    path: `/photos/${id}.jpg`,
    status: 'moved',
    error: null,
  }));
  await page.route('**/api/v1/deletions', (route) =>
    route.fulfill({ json: { items: [{ taskId, files }] } }),
  );
  await page.goto('/trash');
  await page.getByRole('button', { name: '更多操作' }).click();
  await page.getByRole('menuitem', { name: '文件操作记录' }).click();
  const dialog = page.getByRole('dialog', { name: '文件操作记录' });
  const copies = dialog.getByRole('button', { name: '复制文件路径' });
  await expect(copies).toHaveCount(30);
  await expect(dialog.getByText('30.jpg', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: '显示更多记录' }).click();
  await expect(copies).toHaveCount(31);
  await expect(copies.last()).toBeInViewport();
  await expect(dialog.getByText('30.jpg', { exact: true })).toBeVisible();
  expect(
    await dialog.getByRole('list').evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBe(0);
});

test('missing originals allow record cleanup without file movement warnings', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/trash/photos', (route) => route.fulfill({ json: { items: [item] } }));
  await page.route('**/api/v1/deletions', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/v1/trash/photos/purge-preview', (route) =>
    route.fulfill({
      json: { count: 1, eligible: 0, skipped: 0, orphaned: 1, snapshot },
    }),
  );
  await page.goto('/trash');
  await page.getByRole('button', { name: '选择已加载照片' }).click();
  await page.getByRole('button', { name: '删除原始文件' }).click();
  const dialog = page.getByRole('dialog', { name: '删除图库记录' });
  await expect(dialog).toHaveAccessibleDescription(
    /未找到.*原始文件.*删除图库记录及相关信息.*无法撤销/,
  );
  await expect(dialog).not.toContainText(/只读|移动文件|跳过/);
  await expect(dialog.getByRole('button', { name: '删除图库记录' })).toBeEnabled();
});

test('purge rejects stale confirmations and disables all-skipped plans', async ({ page }) => {
  await mockApi(page);
  let stale = false;
  const photoIds = [item.photoId, missing.photoId];
  await page.route('**/api/v1/trash/photos', (route) =>
    route.fulfill({ json: { items: [item, missing] } }),
  );
  await page.route('**/api/v1/deletions', (route) => route.fulfill({ json: { items: [] } }));
  await page.route('**/api/v1/trash/photos/purge-preview', (route) => {
    expect(route.request().postDataJSON()).toEqual({ photoIds });
    return route.fulfill({
      json: { count: 2, eligible: stale ? 0 : 1, skipped: stale ? 2 : 1, orphaned: 0, snapshot },
    });
  });
  await page.route('**/api/v1/trash/photos/purge', (route) => {
    expect(route.request().postDataJSON()).toEqual({ photoIds, snapshot });
    stale = true;
    return route.fulfill({ status: 409, json: {} });
  });
  await page.goto('/trash');
  await page.getByRole('button', { name: '选择已加载照片' }).click();
  await page.getByRole('button', { name: '删除原始文件' }).click();
  const dialog = page.getByRole('dialog');
  const submit = dialog.getByRole('button', { name: '删除原始文件' });
  await submit.click();
  await expect(dialog).toContainText('请关闭对话框并重新确认');
  await expect(submit).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '删除原始文件' }).click();
  await expect(dialog).toContainText('暂时无法删除原始文件');
  await expect(submit).toBeDisabled();
});

for (const mode of ['orphan', 'move'] as const) {
  test(`empty trash requires DELETE and retains skipped photos: ${mode}`, async ({ page }) => {
    await mockApi(page);
    await completedTask(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({
      colorScheme: mode === 'orphan' ? 'light' : 'dark',
      reducedMotion: 'reduce',
    });
    let emptied = false;
    const items = [item, missing];
    await page.route('**/api/v1/trash/photos', (route) =>
      route.fulfill({ json: { items: emptied ? [mode === 'move' ? missing : item] : items } }),
    );
    await page.route('**/api/v1/deletions', (route) => route.fulfill({ json: { items: [] } }));
    await page.route('**/api/v1/trash/photos/empty-preview', (route) => {
      expect(route.request().postDataJSON()).toEqual({});
      return route.fulfill({
        json: {
          count: 2,
          snapshot,
          eligible: mode === 'move' ? 1 : 0,
          orphaned: mode === 'orphan' ? 1 : 0,
          skipped: 1,
        },
      });
    });
    await page.route('**/api/v1/trash/photos/empty', (route) => {
      expect(route.request().postDataJSON()).toEqual({ snapshot });
      emptied = true;
      return route.fulfill({ json: { count: 1, taskId: mode === 'move' ? taskId : null } });
    });
    await page.goto('/trash');
    const trigger = page.getByRole('button', { name: '清空回收站', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: '清空回收站' });
    await expect(dialog).toContainText('共有 2 张照片');
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await expect(dialog).toContainText('1 张照片的原始文件无法删除');
    if (mode === 'orphan') await expect(dialog).toContainText('1 张照片已无原始文件');
    await expect(dialog).not.toContainText('.dayr-trash');
    const input = dialog.getByRole('textbox', { name: /DELETE/ });
    const submit = dialog.getByRole('button', { name: '清空回收站' });
    await expect(submit).toBeDisabled();
    await input.fill('DELETE');
    await expect(submit).toBeEnabled();
    await dialog.getByRole('button', { name: '取消' }).click();
    await expect(dialog).toHaveCount(0);
    expect(emptied).toBe(false);
    await trigger.click();
    await expect(input).toHaveValue('');
    await expect(submit).toBeDisabled();
    await input.fill('DELETE');
    await submit.click();
    await expect(page.getByText('1 张照片', { exact: true })).toBeVisible();
  });
}

test('non-admin owner can only restore', async ({ page }) => {
  await role(page, 'OWNER');
  const requests: string[] = [];
  page.on('request', (request) => {
    if (/\/deletions|\/deletion-preview/.test(request.url())) requests.push(request.url());
  });
  await page.route('**/api/v1/trash/photos', (route) => route.fulfill({ json: { items: [item] } }));
  await page.goto('/settings/trash');
  await expect(page).toHaveURL('/trash');
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '清空回收站' })).toHaveCount(0);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page.getByRole('button', { name: '恢复' })).toBeEnabled();
  await expect(page.getByRole('button', { name: '删除原始文件' })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('pending purges block restore, purge and empty until list polling finishes', async ({
  page,
}) => {
  await mockApi(page);
  let pending = true;
  await page.route('**/api/v1/trash/photos', (route) =>
    route.fulfill({ json: { items: [{ ...item, pending }] } }),
  );
  await page.route('**/api/v1/deletions', (route) => route.fulfill({ json: { items: [] } }));
  await page.goto('/trash');
  await expect(page.getByRole('button', { name: '清空回收站' })).toBeDisabled();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const purge = page.getByRole('button', { name: '删除原始文件' });
  const restore = page.getByRole('button', { name: '恢复' });
  await expect(restore).toBeDisabled();
  await expect(purge).toBeDisabled();
  pending = false;
  await expect(purge).toBeEnabled();
  await expect(restore).toBeEnabled();
});

test('purge shows worker failures inline and retries only from history', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await mockApi(page);
  let purged = false;
  let retried = false;
  let polls = 0;
  await page.route('**/api/v1/trash/photos', (route) => route.fulfill({ json: { items: [item] } }));
  await page.route(`**/api/v1/deletions/${taskId}`, (route) =>
    route.fulfill({
      json: polls++ ? { pending: 0, failed: 1 } : { pending: 1, failed: 0 },
    }),
  );
  await page.route(`**/api/v1/deletions/${retryId}`, (route) =>
    route.fulfill({ json: { pending: 0, failed: 0 } }),
  );
  await page.route('**/api/v1/trash/photos/purge-preview', (route) => {
    expect(route.request().postDataJSON()).toEqual({ photoIds: [photoId] });
    return route.fulfill({ json: { count: 1, eligible: 1, skipped: 1, orphaned: 0, snapshot } });
  });
  await page.route('**/api/v1/trash/photos/purge', (route) => {
    expect(route.request().postDataJSON()).toEqual({ photoIds: [photoId], snapshot });
    purged = true;
    return route.fulfill({ json: { count: 1, taskId } });
  });
  await page.route('**/api/v1/deletions', (route) => {
    if (!purged) return route.fulfill({ json: { items: [] } });
    const files = [{ id: 7, path: file.path, status: 'failed', error: null }];
    const items = [
      { taskId, files },
      {
        taskId: '018d47a9-fdcb-4f2d-b3e4-fbd915099bce',
        files: [{ id: 6, path: '/archive/old.jpg', status: 'deleted', error: null }],
      },
    ];
    if (retried)
      items.unshift({
        taskId: retryId,
        files: [{ id: 8, path: file.path, status: 'moved', error: null }],
      });
    return route.fulfill({ json: { items } });
  });
  await page.route('**/api/v1/deletions/retry', (route) => {
    expect(route.request().postDataJSON()).toEqual({ taskId, fileIds: [7] });
    retried = true;
    return route.fulfill({ json: { count: 1, taskId: retryId } });
  });
  await page.goto('/trash');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '删除原始文件' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('涉及 2 份原始文件');
  await expect(dialog).toContainText('其中 1 份副本无法删除');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog).not.toContainText(file.path);
  await expect(dialog).not.toContainText('.dayr-trash');
  await dialog.getByRole('button', { name: '删除原始文件' }).click();
  await expect(dialog.getByRole('alert')).toContainText('1 个文件删除失败');
  await expect(dialog.getByRole('button', { name: '删除原始文件' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '文件操作记录' }).click();
  await expect(dialog).not.toContainText('.dayr-trash');
  await page.getByRole('button', { name: '重试删除' }).click();
  const retry = page.getByRole('dialog', { name: '重试删除' });
  await expect(retry).not.toContainText(file.path);
  await retry.getByRole('button', { name: '查看完整路径: photos' }).click();
  await expect(retry.locator('code')).toHaveText(file.path);
  expect(retried).toBe(false);
  await retry.getByRole('button', { name: '重试删除' }).click();
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole('button', { name: '重试删除' })).toBeFocused();
  await expect(page.getByText('已删除', { exact: true })).toBeVisible();
  await expect(page.getByText('已从磁盘删除')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: '清空回收站' })).toBeEnabled();
});

test('viewer deletes copies separately and keeps at least one file', async ({ page }) => {
  await mockApi(page);
  const files = [file, { ...file, id: 2, path: `/photos/${longFolder}/${longName}` }];
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => sessionStorage.setItem('copied', text) },
    });
  });
  await page.route('**/api/v1/photos/p0000001', (route) =>
    route.fulfill({
      json: {
        ...photo(1),
        rating: null,
        tags: [],
        fileSize: null,
        width: null,
        height: null,
        modifiedTime: date,
        timelineLocal: date.slice(0, 19),
        exif: null,
        files: files.map(({ path }) => ({
          name: path.split('/').at(-1),
          directory: path === file.path ? '/' : `/${longFolder}`,
          sourceNumber: null,
          sourceLabel: 'photos',
          fullPath: path,
        })),
      },
    }),
  );
  await page.route('**/api/v1/trash/photos/deletion-preview', (route) =>
    route.fulfill({ json: { files } }),
  );
  await page.route('**/api/v1/photos/delete-copies', (route) => {
    expect(route.request().postDataJSON()).toEqual(expected);
    return route.fulfill({ json: { count: 1, taskId } });
  });
  await completedTask(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await page.getByRole('button', { name: '删除重复文件' }).click();
  const dialog = page.getByRole('dialog', { name: '删除重复文件' });
  const choices = dialog.getByRole('checkbox');
  await expect(choices.first()).toHaveAccessibleName('photos › one.jpg');
  const longRow = dialog.locator('[data-slot="field"]').filter({ hasText: longName });
  await expectAlignedCopy(longRow, longName);
  await longRow.getByRole('button', { name: '复制文件路径' }).click();
  expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe(files[1].path);
  await expect(choices.last()).not.toBeChecked();
  const name = dialog.getByText('one.jpg', { exact: true });
  const path = dialog.getByRole('button', { name: '查看完整路径: photos › one.jpg' });
  await expect(name).toBeVisible();
  await expect(path).toBeVisible();
  const [nameBox, pathBox] = await Promise.all([name.boundingBox(), path.boundingBox()]);
  expect(nameBox!.y).toBeCloseTo(pathBox!.y, 0);
  await expect(dialog).not.toContainText(file.path);
  await path.click();
  await expect(dialog.locator('code')).toHaveText(file.path);
  await expect(choices.first()).not.toBeChecked();
  await name.click();
  await expect(choices.last()).toBeDisabled();
  await choices.first().click();
  await expect(choices.last()).toBeEnabled();
  await choices.first().click();
  await expect(dialog).not.toContainText(/移动|dayr-trash/);
  const submit = dialog.getByRole('button', { name: '删除所选文件' });
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('文件操作记录')).toHaveCount(0);
});
