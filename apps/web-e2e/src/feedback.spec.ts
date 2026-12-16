import { expect, test } from '@playwright/test';

import { mockApi } from './support/mock-api';

test('unmatched URLs return a localized 404 with a working library exit', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en' }, version: 0 }),
    );
  });
  const response = await page.goto('/missing/dayr-page');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: '404 · Page not found' })).toBeVisible();
  const art = page.locator('[data-illustration="not-found"]');
  await expect(art).toBeVisible();
  expect(await art.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
  const exit = page.getByRole('link', { name: 'Back to library' });
  await expect(exit).toBeInViewport({ ratio: 1 });
  await exit.click();
  await expect(page).toHaveURL('/photos');
});

test('task card playground is only available during development', async ({ page }) => {
  if (process.env.CI) await mockApi(page);
  const response = await page.goto('/dev/tasks');
  if (process.env.CI) {
    expect(response?.status()).toBe(404);
    return;
  }
  await expect(page.getByRole('heading', { level: 1, name: /扫描卡片预览/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /索引照片 [A-I] ·/ })).toHaveCount(9);
});

test('feedback playground is only available during development', async ({ page }) => {
  if (process.env.CI) await mockApi(page);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url());
  });
  const response = await page.goto('/dev/feedback');
  const title = page.getByRole('heading', { name: 'Feedback Playground' });
  if (process.env.CI) {
    await expect(title).toHaveCount(0);
    expect(response?.status()).toBe(404);
    return;
  }

  await expect(title).toBeVisible();
  await expect(page.locator('#scan-preview')).toHaveCount(0);
  const loading = page.getByRole('region', { name: '加载与进度' });
  await loading.getByRole('combobox', { name: '模拟请求时长' }).click();
  await page.getByRole('option', { name: '2000 ms' }).click();
  const save = loading.getByRole('button', { name: '保存' });
  const upload = loading.getByRole('button', { name: '上传照片' });
  const width = (await save.boundingBox())!.width;
  await save.click();
  await expect(save.locator('[data-slot="spinner"]')).toBeVisible();
  await expect(loading.locator('[data-slot="viewer-loading"]')).toBeVisible();
  expect((await save.boundingBox())!.width).toBe(width);
  await expect(upload).toBeDisabled();
  await expect(upload.locator('[data-slot="spinner"]')).toHaveCount(0);
  await expect(loading.getByText('模拟请求完成')).toBeVisible();
  await loading.getByRole('button', { name: '重置' }).click();
  await expect(page.locator('[data-illustration]')).toHaveCount(7);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const skeleton = loading.locator('[data-slot="loading-skeleton"]');
  await expect(skeleton).toBeVisible();
  await expect(skeleton).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: '重播插画' }).click();
  expect(
    await page
      .locator('[data-illustration]')
      .first()
      .evaluate((element) => element.getAnimations({ subtree: true }).length),
  ).toBe(0);
  await page.getByRole('button', { name: '重复警告 3 次' }).click();
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(1);
  await page.getByRole('button', { name: '全部关闭' }).click();
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await page.getByRole('button', { name: '模拟重名' }).click();
  const input = page.getByRole('textbox', { name: '标签名称' });
  await expect(input).toHaveAccessibleDescription('该标签名称已存在，请换一个名称。');
  await input.fill('Travel');
  await expect(input).toHaveAttribute('aria-invalid', 'false');
  await page.getByRole('button', { name: '重试' }).first().click();
  await expect(page.getByText('重试成功')).toBeVisible();
  await page.getByRole('combobox', { name: '主题' }).click();
  await page.getByRole('option', { name: '深色' }).click();
  await page.getByRole('combobox', { name: '材质' }).click();
  await page.getByRole('option', { name: '纯色' }).click();
  await page.getByRole('combobox', { name: '语言' }).click();
  await page.getByRole('option', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Inline alerts' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-material', 'solid');
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(requests).toEqual([]);
});
