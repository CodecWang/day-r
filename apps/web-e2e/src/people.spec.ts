import { expect, test } from '@playwright/test';

import { expectCenteredIllustration } from './support/helpers';
import { mockApi } from './support/mock-api';

test('Buffalo_M requires an explicit reset even after disabling recognition', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApi(page, 3);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '校验离线文件并开启' }).click();
  await page.getByRole('button', { name: '关闭识别' }).click();
  const profiles = page.getByRole('tabpanel', { name: '人脸识别' }).getByRole('radio');
  await expect(profiles).toHaveText(['高精度', '标准', '轻量']);
  await profiles.first().click();
  await expect(page.getByText(/InsightFace.*Buffalo_M/)).toBeVisible();
  await expect(page.getByText(/仅限非商业研究/)).toBeVisible();
  await expect(page.getByText(/请先手动清空人物数据/)).toBeVisible();
  const download = page.getByRole('button', { name: '下载并开启' });
  await expect(download).toBeDisabled();
  await expect(page.getByRole('button', { name: '校验离线文件并开启' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole('button', { name: '清空人物数据' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '清空人物数据' }).click();
  await download.click();
  await expect(page.getByText(/当前模型：高精度/)).toBeVisible();
  await page.getByRole('radio', { name: '标准' }).click();
  await expect(download).toBeDisabled();
});

test('people: offline activation, person details, suggestion links, viewer names and disable', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.goto('/settings');
  await page.getByRole('link', { name: 'AI模型' }).click();
  const models = page.getByRole('region', { name: 'AI模型' });
  const recognition = models.getByRole('tabpanel', { name: '人脸识别' });
  const light = recognition.getByRole('radio', { name: '轻量' });
  await light.click();
  const semantic = models.getByRole('tab', { name: '语义理解' });
  await semantic.click();
  await expect(recognition).toBeHidden();
  await expect(models.getByRole('tabpanel', { name: '语义理解' })).toBeEmpty();
  await semantic.press('ArrowLeft');
  await expect(light).toBeChecked();
  const install = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/people/settings'),
  );
  await page.getByRole('button', { name: '校验离线文件并开启' }).click();
  expect((await install).postDataJSON()).toEqual({
    action: 'enable',
    model: 'light',
    download: false,
  });
  await expect(page.getByText(/当前模型：轻量/)).toBeVisible();
  await page.goto('/explore');
  await page.getByRole('link', { name: /林/ }).first().click();
  await expect(page).toHaveURL(/\/people\/person01$/);
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos).toHaveCount(2);
  await expect(page.getByRole('button', { name: '照片 p0000002' })).toBeVisible();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '合并人物' }).click();
  await expect(page.locator('[data-toolbar-panel]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '搜索照片', exact: true }).click();
  const search = page.getByRole('search', { name: '搜索照片' });
  await search.getByRole('textbox').fill('林');
  const suggestions = search.getByRole('button', { name: '林 人物' });
  await expect(suggestions).toHaveCount(2);
  await suggestions.last().click();
  await expect(page).toHaveURL(/\/people\/person02$/);
  await expect(photos).toHaveCount(2);
  await expect(page.getByRole('button', { name: '照片 p0000003' })).toBeVisible();
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/people\/person01$/);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect(page.getByRole('link', { name: '林', exact: true })).toHaveCount(2);
  await page.getByRole('link', { name: '林', exact: true }).last().click();
  await expect(page).toHaveURL(/\/people\/person02$/);
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/people\/person01\?photo=p0000001$/);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '关闭识别' }).click();
  await expect(page.getByRole('button', { name: '卸载模型' })).toBeVisible();
  const clearPeople = page.getByRole('button', { name: '清空人物数据' });
  await clearPeople.click();
  const confirmation = page.getByRole('dialog', { name: '清空人物数据' });
  await expect(confirmation.locator('[data-shell-panel]')).toBeVisible();
  await confirmation.getByRole('button', { name: '取消' }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(clearPeople).toBeFocused();
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: '探索' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '尚未开启人脸识别' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '人物' })).toHaveCount(0);
  await page.getByRole('link', { name: '前往设置' }).click();
  await expect(page).toHaveURL(/\/settings\/people$/);
});

test('people: preview selected faces before moving or merging', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并开启' }).click();
  await expect(page.getByRole('button', { name: '关闭识别' })).toBeVisible();
  await page.goto('/explore');
  const manage = page.getByRole('button', { name: '管理人物：林' }).first();
  const card = page.getByRole('link', { name: /林/ }).first();
  await expect(card.locator('img')).toHaveCount(1);
  await expect(card.locator('[aria-hidden="true"]').first()).toHaveCSS('width', '96px');
  await expect(manage.locator('..')).toHaveCSS('opacity', '0');
  await card.hover();
  await expect(manage.locator('..')).toHaveCSS('opacity', '1');
  await manage.click();
  await page.getByRole('menuitem', { name: /移动人脸/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-shell-panel]')).toBeVisible();
  await dialog.getByRole('button', { name: '人脸 1' }).click();
  await dialog.getByRole('button', { name: '人脸 2' }).click();
  await dialog.getByRole('button', { name: '选择人物' }).click();
  await expect(dialog.getByText('已选择 2 张人脸')).toBeVisible();
  await dialog.getByRole('button', { name: '新人物' }).click();
  const save = () =>
    page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/people/person01'),
    );
  const move = save();
  await dialog.getByRole('button', { name: /移动人脸/ }).click();
  expect((await move).postDataJSON()).toEqual({
    action: 'move',
    faceIds: ['face0001', 'face0003'],
  });
  await expect(manage).toBeFocused();
  await manage.click();
  await page.getByRole('menuitem', { name: '合并人物' }).click();
  await dialog.getByRole('button', { name: /林/ }).click();
  await expect(dialog.getByText('保留此头像和姓名：林')).toBeVisible();
  const merge = save();
  await dialog.getByRole('button', { name: '合并人物' }).click();
  expect((await merge).postDataJSON()).toEqual({ action: 'merge', targetId: 'person02' });
});

test('people: mobile rename, hide and restore with keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并开启' }).click();
  await expect(page.getByRole('button', { name: '关闭识别' })).toBeVisible();
  await page.goto('/explore');
  const manage = page.getByRole('button', { name: '管理人物：林' }).first();
  await expect(manage.locator('..')).toHaveCSS('opacity', '1');
  await manage.press('Enter');
  await page.getByRole('menuitem', { name: '设置姓名' }).press('Enter');
  await expect(page.locator('[data-shell-panel]')).toBeVisible();
  const input = page.getByRole('textbox', { name: '姓名' });
  await input.fill('阿林');
  await input.press('Enter');
  await page.getByRole('button', { name: '管理人物：阿林' }).click();
  await page.getByRole('menuitem', { name: '隐藏' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '隐藏' }).click();
  await page.getByRole('button', { name: '查看全部' }).click();
  await page.getByRole('radio', { name: '已隐藏' }).click();
  await page.getByRole('button', { name: '管理人物：阿林' }).click();
  await page.getByRole('menuitem', { name: '恢复显示' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '恢复显示' }).click();
  const cat = page.locator('[data-illustration="cat"]');
  await expect(cat).toBeVisible();
  await expectCenteredIllustration(page, page.getByRole('searchbox'));
  expect(await cat.evaluate((art) => art.getAnimations({ subtree: true }).length)).toBe(0);
  await page.getByRole('searchbox').fill('林');
  await expect(page.locator('[data-illustration="search"]')).toBeVisible();
  await page.getByRole('searchbox').clear();
  await expect(cat).toBeVisible();
  await page.getByRole('radio', { name: '人物' }).click();
  await expect(page.getByRole('link', { name: /阿林/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
