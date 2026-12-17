import { expect, test, type Page } from '@playwright/test';

import { expectGlassControlContrast } from './support/helpers';
import { date, mockApi, photo } from './support/mock-api';

const photoId = 'p0000001';
const item = { photoId, fileName: 'one.jpg', trashedAt: date, available: true };
const file = { photoId, id: 1, sourceId: 2, revision: 4, path: '/photos/one.jpg', reason: null };
const taskId = 'a538864a-babb-4dda-baf4-4dd696d42511';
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
  await expect(page.getByRole('button', { name: '更多操作' })).toHaveCount(0);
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

test('dashboard filters duplicate groups and confirms only chosen copies across photos', async ({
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
        path: `/mnt/camera/photos/2026/${index}.jpg`,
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
  let deleted = false;
  await page.route('**/api/v1/storage/duplicates?**', (route) =>
    route.fulfill({
      json: { items: deleted ? [] : items, hasMore: false },
    }),
  );
  await page.route('**/api/v1/photos/delete-copies', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      photoIds: items.map((item) => item.photo.photoId),
      deleteFileIds: [1, 2],
      sourceVersions: [{ id: 1, revision: 4 }],
    });
    deleted = true;
    return route.fulfill({ json: { count: 2, taskId } });
  });
  await page.route('**/api/v1/deletions', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            taskId,
            files: items.map(({ files }) => ({
              id: files[0].id,
              path: files[0].path,
              status: 'deleted',
              error: null,
            })),
          },
        ],
      },
    }),
  );
  await page.goto('/settings/overview');
  await page.getByRole('link', { name: '管理重复文件' }).click();
  await expect(page.getByRole('link', { name: '返回', exact: true })).toHaveAttribute(
    'href',
    '/settings/overview',
  );
  await page.getByRole('combobox', { name: '内容源' }).click();
  const filtered = page.waitForRequest(
    (request) =>
      request.url().includes('/storage/duplicates?') &&
      new URL(request.url()).searchParams.get('sourceId') === '1',
  );
  await page.getByRole('option', { name: 'camera › photos', exact: true }).click();
  await filtered;
  const choices = page.getByRole('checkbox');
  await expect(choices).toHaveCount(4);
  await expect(choices.first()).toHaveAccessibleName('camera › photos › 2026 › 1.jpg');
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
  await expect(page.getByText(/预计可释放 3 MB/)).toBeVisible();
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
  await expect(dialog).toContainText('已选择 2 个文件，预计可释放 3 MB');
  await expect(dialog).toContainText('无法撤销');
  await expect(dialog).not.toContainText('/mnt/');
  await expect(dialog).not.toContainText('phone › photos');
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await dialog
    .getByRole('button', { name: '查看完整路径: camera › photos › 2026' })
    .first()
    .click();
  await expect(dialog.locator('code')).toHaveText(items[0].files[0].path);
  expect(deleted).toBe(false);
  await dialog.getByRole('button', { name: '删除所选文件' }).click();
  await expect(page.getByText('已从磁盘删除')).toHaveCount(2);
  await expect(page.locator('main')).not.toContainText('/mnt/');
  await expect(page.getByText('camera › photos › 2026', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: '刷新并返回重复文件列表' }).click();
  await expect(page.getByText('没有重复文件')).toBeVisible();
});

test('editors can restore available photos but cannot purge', async ({ page }) => {
  await role(page, 'EDITOR');
  let restored = false;
  await page.route('**/api/v1/trash/photos/count', (route) =>
    route.fulfill({ json: { count: restored ? 0 : 2 } }),
  );
  await page.route('**/api/v1/trash/photos', (route) =>
    route.fulfill({
      json: { items: restored ? [] : [item, { ...item, photoId: 'p0000002', available: false }] },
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
  await expect(restore.last()).toBeDisabled();
  await expect(page.getByRole('button', { name: '清空回收站' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '彻底删除照片' })).toHaveCount(0);
  await restore.first().click();
  await expect(page.getByText('回收站为空')).toBeVisible();
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/photos$/);
  await more.click();
  await expect(link).toHaveText('回收站');
});

for (const mode of ['owner', 'keep', 'delete'] as const) {
  test(`empty trash confirms scope and resets disk consent: ${mode}`, async ({ page }) => {
    if (mode === 'owner') await role(page, 'OWNER');
    else await mockApi(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({
      colorScheme: mode === 'keep' ? 'light' : 'dark',
      reducedMotion: 'reduce',
    });
    let emptied = false;
    const items = [item, { ...item, photoId: 'p0000002', available: false }];
    await page.route('**/api/v1/trash/photos', (route) =>
      route.fulfill({ json: { items: emptied ? [] : items } }),
    );
    await page.route('**/api/v1/deletions', (route) => route.fulfill({ json: { items: [] } }));
    await page.route('**/api/v1/trash/photos/empty-preview', (route) => {
      const { deleteFiles } = route.request().postDataJSON();
      if (mode === 'owner') expect(deleteFiles).toBe(false);
      return route.fulfill({
        json: {
          count: 2,
          deleteFiles,
          snapshot: (deleteFiles ? 'a' : 'b').repeat(64),
          eligible: deleteFiles ? 1 : 0,
          skipped: deleteFiles ? 1 : 0,
        },
      });
    });
    await page.route('**/api/v1/trash/photos/empty', (route) => {
      expect(route.request().postDataJSON()).toEqual({
        deleteFiles: mode === 'delete',
        snapshot: (mode === 'delete' ? 'a' : 'b').repeat(64),
      });
      emptied = true;
      return route.fulfill({ json: { count: 2, taskId: mode === 'delete' ? taskId : null } });
    });
    await page.goto('/trash');
    const trigger = page.getByRole('button', { name: '清空回收站', exact: true });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: '清空回收站' });
    const disk = dialog.getByRole('checkbox');
    await expect(dialog).toContainText('全部 2 张照片');
    if (mode === 'owner') await expect(disk).toHaveCount(0);
    else {
      await expect(disk).not.toBeChecked();
      if (mode === 'keep') await expectGlassControlContrast(disk);
      await disk.check();
      await expect(dialog).toContainText('可删除 1 个文件，跳过 1 个');
      await dialog.getByRole('button', { name: '取消' }).click();
      await expect(dialog).toHaveCount(0);
      expect(emptied).toBe(false);
      await trigger.click();
      await expect(disk).not.toBeChecked();
      if (mode === 'delete') await disk.check();
    }
    await dialog
      .getByRole('button', { name: mode === 'delete' ? '清空并删除磁盘文件' : '清空回收站' })
      .click();
    await expect(page.getByText('回收站为空')).toBeVisible();
    await expect(trigger).toHaveCount(0);
  });
}

test('non-admin owner can purge without requesting disk details', async ({ page }) => {
  await role(page, 'OWNER');
  const requests: string[] = [];
  page.on('request', (request) => {
    if (/\/deletions|\/deletion-preview/.test(request.url())) requests.push(request.url());
  });
  let purged = false;
  await page.route('**/api/v1/trash/photos', (route) =>
    route.fulfill({ json: { items: purged ? [] : [item] } }),
  );
  await page.route('**/api/v1/trash/photos/purge', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      photoIds: [photoId],
      deleteFileIds: [],
      sourceVersions: [],
    });
    purged = true;
    return route.fulfill({ json: { count: 1, taskId: null } });
  });
  await page.goto('/settings/trash');
  await expect(page).toHaveURL('/trash');
  await page.getByRole('button', { name: '彻底删除照片' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '彻底删除照片' }).click();
  await expect(page.getByText('回收站为空')).toBeVisible();
  expect(requests).toEqual([]);
});

for (const action of ['仅从图库删除', '同时删除磁盘文件', '只读文件']) {
  test(`single path has no file picker: ${action}`, async ({ page }) => {
    await mockApi(page);
    const blocked = action === '只读文件';
    let purged = false;
    await page.route('**/api/v1/trash/photos', (route) =>
      route.fulfill({ json: { items: purged ? [] : [item] } }),
    );
    await page.route('**/api/v1/deletions', (route) => route.fulfill({ json: { items: [] } }));
    await page.route('**/api/v1/trash/photos/deletion-preview', (route) =>
      route.fulfill({ json: { files: [{ ...file, reason: blocked ? 'Read only' : null }] } }),
    );
    await page.route('**/api/v1/trash/photos/purge', (route) => {
      expect(route.request().postDataJSON()).toEqual(
        action === '同时删除磁盘文件'
          ? expected
          : { photoIds: [photoId], deleteFileIds: [], sourceVersions: [] },
      );
      purged = true;
      return route.fulfill({ json: { count: 1, taskId: null } });
    });
    await page.goto('/trash');
    await page.getByRole('button', { name: '彻底删除照片' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).not.toContainText(file.path);
    await expect(dialog.getByText('one.jpg', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '查看完整路径: photos' }).click();
    await expect(dialog.locator('code')).toHaveText(file.path);
    await expect(dialog).not.toContainText('逐个选择');
    await expect(dialog.getByRole('switch').or(dialog.getByRole('checkbox'))).toHaveCount(0);
    if (blocked)
      await expect(dialog.getByRole('button', { name: '同时删除磁盘文件' })).toHaveCount(0);
    await dialog.getByRole('button', { name: blocked ? '彻底删除照片' : action }).click();
    await expect(page.getByText('回收站为空')).toBeVisible();
  });
}

test('purge defaults to keeping files, polls selected files and reconfirms retries', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await mockApi(page);
  let purged = false;
  let retried = false;
  let polls = 0;
  await page.route('**/api/v1/trash/photos', (route) =>
    route.fulfill({ json: { items: purged ? [] : [item] } }),
  );
  await page.route('**/api/v1/trash/photos/deletion-preview', (route) =>
    route.fulfill({
      json: { files: [file, { ...file, id: 2, path: '/archive/one.jpg', reason: 'Read only' }] },
    }),
  );
  await page.route('**/api/v1/trash/photos/purge', (route) => {
    expect(route.request().postDataJSON()).toEqual(expected);
    purged = true;
    return route.fulfill({ json: { count: 1, taskId } });
  });
  await page.route('**/api/v1/deletions', (route) => {
    if (!purged) return route.fulfill({ json: { items: [] } });
    const status = polls++ ? 'failed' : 'pending';
    const files = [{ id: 7, path: file.path, status, error: null }];
    const items = [{ taskId, files }];
    if (retried)
      items.unshift({
        taskId: '30979661-e93a-405d-84e4-69c18440bd29',
        files: [{ id: 8, path: file.path, status: 'deleted', error: null }],
      });
    return route.fulfill({ json: { items } });
  });
  await page.route('**/api/v1/deletions/retry', (route) => {
    expect(route.request().postDataJSON()).toEqual({ taskId, fileIds: [7] });
    retried = true;
    return route.fulfill({ json: { count: 1 } });
  });
  await page.goto('/trash');
  await page.getByRole('button', { name: '彻底删除照片' }).click();
  const dialog = page.getByRole('dialog');
  const choice = dialog.getByRole('checkbox').first();
  await expect(dialog).not.toContainText(file.path);
  await expect(dialog.getByRole('button', { name: '查看完整路径: archive' })).toBeEnabled();
  await expect(choice).not.toBeChecked();
  await expect(dialog.getByRole('checkbox').last()).toBeDisabled();
  await choice.press('Space');
  await expect(choice).toBeChecked();
  await dialog.getByRole('button', { name: '彻底删除照片及所选文件' }).click();
  await expect(page.getByText('回收站为空')).toBeVisible();
  await expect(page.getByText('等待删除')).toBeVisible();
  await page.getByRole('button', { name: '重试删除' }).click();
  await expect(dialog).not.toContainText(file.path);
  await dialog.getByRole('button', { name: '查看完整路径: photos' }).click();
  await expect(dialog.locator('code')).toHaveText(file.path);
  expect(retried).toBe(false);
  await dialog.getByRole('button', { name: '重试删除' }).click();
  await expect(page.getByText('已从磁盘删除')).toBeVisible();
});

test('viewer deletes copies separately and keeps at least one file', async ({ page }) => {
  await mockApi(page);
  const files = [file, { ...file, id: 2, path: '/photos/two.jpg' }];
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
          name: path.slice(8),
          directory: '/',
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
  await page.route('**/api/v1/deletions', (route) =>
    route.fulfill({
      json: {
        items: [{ taskId, files: [{ id: 7, path: file.path, status: 'deleted', error: null }] }],
      },
    }),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await page.getByRole('button', { name: '删除重复文件' }).click();
  const dialog = page.getByRole('dialog', { name: '删除重复文件' });
  const choices = dialog.getByRole('checkbox');
  await expect(choices.first()).toHaveAccessibleName('photos › one.jpg');
  const name = dialog.getByText('one.jpg', { exact: true });
  const path = dialog.getByRole('button', { name: '查看完整路径: photos › one.jpg' });
  expect((await name.boundingBox())!.y).toBeCloseTo((await path.boundingBox())!.y, 0);
  await expect(dialog).not.toContainText(file.path);
  await path.click();
  await expect(dialog.locator('code')).toHaveText(file.path);
  await expect(choices.first()).not.toBeChecked();
  await name.click();
  await expect(choices.last()).toBeDisabled();
  await choices.first().click();
  await expect(choices.last()).toBeEnabled();
  await choices.first().click();
  const submit = dialog.getByRole('button', { name: '删除所选文件' });
  await submit.click();
  await expect(dialog.getByText('已从磁盘删除')).toBeVisible();
});
