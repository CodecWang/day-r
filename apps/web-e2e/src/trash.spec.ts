import { expect, test, type Page } from '@playwright/test';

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
  await page.goto('/settings/trash');
  await expect(page.getByRole('navigation', { name: '设置分类' })).toBeVisible();
  await expect(page.getByRole('link', { name: '回收站' })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('editors can restore available photos but cannot purge', async ({ page }) => {
  await role(page, 'EDITOR');
  let restored = false;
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
  await page.goto('/settings/trash');
  const restore = page.getByRole('button', { name: '恢复' });
  await expect(restore.last()).toBeDisabled();
  await expect(page.getByRole('button', { name: '彻底删除照片' })).toHaveCount(0);
  await restore.first().click();
  await expect(page.getByText('回收站为空')).toBeVisible();
});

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
    await page.goto('/settings/trash');
    await page.getByRole('button', { name: '彻底删除照片' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(file.path);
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
  await page.goto('/settings/trash');
  await page.getByRole('button', { name: '彻底删除照片' }).click();
  const dialog = page.getByRole('dialog');
  const choice = dialog.getByRole('checkbox').first();
  await expect(choice).not.toBeChecked();
  await expect(dialog.getByRole('checkbox').last()).toBeDisabled();
  await choice.press('Space');
  await expect(choice).toBeChecked();
  await dialog.getByRole('button', { name: '彻底删除照片及所选文件' }).click();
  await expect(page.getByText('回收站为空')).toBeVisible();
  await expect(page.getByText('等待删除')).toBeVisible();
  await page.getByRole('button', { name: '重试删除' }).click();
  await expect(dialog).toContainText(file.path);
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
  await choices.first().click();
  await choices.last().click();
  const submit = dialog.getByRole('button', { name: '删除所选文件' });
  await expect(submit).toBeDisabled();
  await choices.last().click();
  await submit.click();
  await expect(dialog.getByText('已从磁盘删除')).toBeVisible();
});
