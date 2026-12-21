import { expect, test } from '@playwright/test';

import { albumDefaults, date, mockApi } from './support/mock-api';

test.use({ reducedMotion: 'reduce' });

test('closing previews consumes only the viewer entry and Forward reopens the last photo', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/albums');
  await page.getByRole('link', { name: '照片', exact: true }).click();
  const first = page.getByRole('button', { name: '照片 p0000001', exact: true });
  const viewer = page.getByRole('dialog', { name: '照片信息' });
  for (const action of ['Escape', 'b', 'button']) {
    await first.click();
    await expect(viewer).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000002/);
    if (action === 'button')
      await viewer.getByRole('button', { name: '返回', exact: true }).click();
    else await page.keyboard.press(action);
    await expect(viewer).toHaveCount(0);
    await expect(page).toHaveURL('/photos');
  }
  await page.goBack();
  await expect(page).toHaveURL('/albums');
  await page.goForward();
  await expect(page).toHaveURL('/photos');
  await page.goForward();
  await expect(page).toHaveURL(/photo=p0000002/);
  await expect(viewer).toBeVisible();
});

test('a direct photo link closes in place instead of traversing unrelated history', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/settings');
  await page.goto('/photos?photo=p0000001');
  await expect(page.getByRole('dialog')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/photos');
  await page.goBack();
  await expect(page).toHaveURL('/settings');
});

test('album return restores the scrolled card and does not push another list', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const albums = Array.from({ length: 36 }, (_, i) => ({
    ...albumDefaults,
    albumId: `album${String(i + 1).padStart(3, '0')}`,
    title: `A${i + 1}`,
    coverId: null,
    cover: null,
    createdAt: date,
    pinned: false,
    photosCount: 2,
  }));
  await page.route('**/api/v1/albums?**', (route) =>
    route.fulfill({
      json: new URL(route.request().url()).searchParams.has('scope')
        ? { skip: 0, take: 50, total: 0, groups: [] }
        : { skip: 0, take: 50, total: 36, groups: [{ title: '2026', albums }] },
    }),
  );
  await page.route('**/api/v1/albums/album030', (route) =>
    route.fulfill({
      json: { ...albumDefaults, albumId: 'album030', title: 'A30', coverId: null, pinned: false },
    }),
  );
  await page.goto('/photos');
  await page.getByRole('link', { name: '相册', exact: true }).click();
  const link = page.getByRole('link', { name: /^A30 / });
  await link.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(link).toBeInViewport();
  const top = (await link.boundingBox())!.y;
  await link.click();
  await expect(page).toHaveURL('/albums/album030');
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL('/albums');
  await expect(link).toBeFocused();
  await expect.poll(async () => (await link.boundingBox())!.y).toBeCloseTo(top, 0);
  await page.goBack();
  await expect(page).toHaveURL('/photos');
});

test('deleting an album leaves no stale album when revisiting its URL', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('link', { name: '相册', exact: true }).click();
  await page.getByRole('link', { name: /Weekend/ }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '删除', exact: true }).click();
  await page.getByRole('button', { name: '删除相册', exact: true }).click();
  await expect(page).toHaveURL('/albums');
  await expect(page.getByRole('link', { name: /Weekend/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '相册', exact: true })).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL('/photos');
  await page.goForward();
  await expect(page).toHaveURL('/albums');
  await page.goForward();
  await expect(page).toHaveURL('/albums/album001');
  await expect(page.getByText('此内容不存在或已被移除。')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Weekend' })).toHaveCount(0);
});

test('local album filters survive search exit but not a reload', async ({ page }) => {
  await mockApi(page, 8, [1.5, 0.5]);
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const panel = page.getByRole('complementary');
  await panel.getByRole('button', { name: '画面', exact: true }).click();
  await panel.getByRole('button', { name: '横图', exact: true }).click();
  await panel.getByRole('button', { name: '关闭', exact: true }).click();
  const tiles = page.locator('[data-photo-id]');
  await expect(tiles).toHaveCount(4);
  await page.getByRole('button', { name: 'DayR · AI 中心', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('img_1');
  await input.press('Enter');
  await page.getByRole('button', { name: '退出搜索', exact: true }).click();
  await expect(page).toHaveURL('/albums/album001');
  await expect(tiles).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'DayR · AI 中心', exact: true })).toBeFocused();
  await page.reload();
  await expect(tiles).toHaveCount(8);
});

test('people search and the exact person card survive B', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并启用' }).click();
  await expect(page.getByRole('button', { name: '停用人脸识别' })).toBeVisible();
  await page.goto('/explore');
  await page.getByRole('button', { name: '查看全部' }).click();
  const field = page.getByRole('searchbox', { name: '搜索姓名' });
  await field.fill('林');
  const person = page.locator('a[href="/people/person02"]');
  await person.click();
  await expect(page.getByRole('link', { name: '返回', exact: true })).toBeVisible();
  await page.keyboard.press('b');
  await expect(field).toHaveValue('林');
  await expect(person).toBeFocused();
});

test('return from trash and mobile settings does not loop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto('/albums');
  await page.getByRole('link', { name: '照片', exact: true }).click();
  const more = page.getByRole('button', { name: '更多操作', exact: true });
  const back = page.getByRole('link', { name: '返回', exact: true });
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await more.click();
  await page.getByRole('menuitem', { name: /回收站/ }).click();
  await back.click();
  await expect(more).toBeFocused();
  await page.getByRole('link', { name: '设置', exact: true }).click();
  const account = page.getByRole('link', { name: '账户', exact: true });
  await account.click();
  await expect(page).toHaveURL('/settings/account');
  await back.click();
  await expect(account).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL('/photos');
  await page.goBack();
  await expect(page).toHaveURL('/albums');
});
