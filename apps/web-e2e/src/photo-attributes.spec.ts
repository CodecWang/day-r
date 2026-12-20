import { expect, test } from '@playwright/test';

import { mockApi } from './support/mock-api';

test('photo attributes: edits details, preserves the viewer after filtering out, and isolates keyboard navigation', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.evaluate(async () => {
    await fetch('/api/v1/photos/attributes', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photoIds: ['p0000001', 'p0000002'], rating: 1 }),
    });
  });
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await filters.getByRole('button', { name: '星级大于等于（点击切换）', exact: true }).click();
  await filters.getByRole('radio', { name: '1 星', exact: true }).click();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
  const details = viewer.locator('[data-slot="photo-attributes"]');
  await details.locator('[aria-label="4 星"]').click();
  await expect(details.locator('[aria-label="4 星"]')).toHaveAttribute('aria-checked', 'true');
  await expect(viewer).toBeVisible();
  await expect(page).toHaveURL(/photo=p0000001/);
  await details.locator('[aria-label="4 星"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000001/);
  await expect(details.getByRole('button', { name: '应用', exact: true })).toHaveCount(0);
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toHaveCount(0);
  await expect(details.getByRole('button', { name: '旅行', exact: true })).toHaveCount(0);
  await expect(details.getByRole('button', { name: '风景', exact: true })).toHaveCount(0);
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  await expect(details.getByPlaceholder('搜索标签')).toBeFocused();
  await expect(details.getByText('搜索标签', { exact: true })).toHaveCount(0);
  await expect(available.getByRole('option', { name: '风景', exact: true })).toBeVisible();
  await details.getByPlaceholder('搜索标签').press('ArrowDown');
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toBeFocused();
  await expect(available.locator('[role="option"][data-highlighted]')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('tag-dropdown.png'), animations: 'disabled' });
  await available.getByRole('option', { name: '旅行', exact: true }).click();
  await page.mouse.move(0, 0);
  const selectedTravel = details.locator('[data-slot="badge"]').filter({ hasText: '旅行' });
  const removeTravel = details.getByRole('button', { name: '移除标签 旅行' });
  const travelActions = selectedTravel.locator('[data-tag-actions]');
  await expect(selectedTravel).toHaveAttribute('data-variant', 'secondary');
  await expect(selectedTravel.getByText('旅行', { exact: true })).toHaveCSS('font-size', '12px');
  await expect(removeTravel).toHaveCount(1);
  await expect(travelActions).toHaveCSS('opacity', '0');
  await selectedTravel.hover();
  await expect(removeTravel).toBeVisible();
  await expect(travelActions).toHaveCSS('opacity', '1');
  expect((await removeTravel.boundingBox())!.width).toBe(24);
  await details.getByRole('combobox', { name: '搜索标签' }).fill('纪念');
  await available.getByRole('option', { name: /创建并选择.*纪念/ }).click();
  await page.mouse.move(0, 0);
  await expect(details.getByRole('button', { name: '移除标签 纪念' })).toHaveCount(1);
  await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(1);
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toHaveValue('');
  await expect(details.getByRole('button', { name: '风景', exact: true })).toHaveCount(0);
  await expect(details.getByRole('button', { name: '移除标签 纪念' })).toHaveCount(1);
  const chip = await selectedTravel.boundingBox();
  const input = await details.getByRole('combobox', { name: '搜索标签' }).boundingBox();
  expect(chip!.y + chip!.height).toBeLessThanOrEqual(input!.y);
  await details.getByRole('combobox', { name: '搜索标签' }).fill('不存在');
  await expect(available.getByText('没有找到标签', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(available).toHaveCount(0);
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toBeFocused();
  await expect(viewer).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('photo-attributes-details.png'),
    animations: 'disabled',
  });
  await selectedTravel.hover();
  await removeTravel.click();
  await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(0);
  await expect(details.getByRole('button', { name: '移除标签 纪念' })).toHaveCount(1);
  await expect(page).toHaveURL(/photo=p0000001/);
  await page.keyboard.press('Escape');
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toBeVisible();
});

for (const path of ['/photos', '/albums/album001']) {
  for (const width of [390, 1280]) {
    test(`photo attributes: bulk editing through More in ${path} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({
        colorScheme: width === 390 ? 'dark' : 'light',
        reducedMotion: 'reduce',
      });
      await mockApi(page);
      await page.goto(path);
      const batchSaves: unknown[] = [];
      page.on('request', (request) => {
        if (request.method() === 'PATCH' && request.url().endsWith('/photos/attributes')) {
          batchSaves.push(request.postDataJSON());
        }
      });
      const select = async () => {
        for (const id of ['p0000001', 'p0000002']) {
          await page.getByRole('button', { name: `照片 ${id}`, exact: true }).focus();
          await page.keyboard.press('Space');
        }
        await page.getByRole('button', { name: '更多操作', exact: true }).click();
      };
      await select();
      await page.getByRole('menuitem', { name: '设置星级', exact: true }).click();
      const rating = page.getByRole('dialog', { name: '设置星级', exact: true });
      await expect(rating).toHaveAccessibleDescription(/所选 2 张照片.*星级.*应用.*生效/);
      await expect(rating.getByRole('button', { name: '应用' })).toBeDisabled();
      await expect(rating.getByRole('button', { name: /清除星级|未评分/ })).toHaveCount(0);
      await rating.getByRole('radio', { name: '3 星', exact: true }).click();
      await rating.getByRole('radio', { name: '2 星', exact: true }).click();
      await expect(rating.getByRole('radio', { name: '2 星', exact: true })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await rating.getByRole('radio', { name: '2 星', exact: true }).click();
      await expect(rating.locator('[aria-checked="true"]')).toHaveCount(0);
      await expect(rating.getByRole('button', { name: '应用' })).toBeEnabled();
      expect(batchSaves).toHaveLength(0);
      const clearRequest = page.waitForRequest(
        (request) => request.url().endsWith('/photos/attributes') && request.method() === 'PATCH',
      );
      await rating.getByRole('button', { name: '应用' }).click();
      expect((await clearRequest).postDataJSON()).toEqual({
        photoIds: ['p0000001', 'p0000002'],
        rating: null,
      });
      await expect(rating).toHaveCount(0);
      await select();
      await page.getByRole('menuitem', { name: '设置星级', exact: true }).click();
      await rating.locator('[aria-label="5 星"]').click();
      await rating.getByRole('button', { name: '应用' }).click();
      await expect(rating).toHaveCount(0);
      await expect(page.getByText('已选择：2', { exact: true })).toHaveCount(0);
      await select();
      await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
      const tags = page.getByRole('dialog', { name: '编辑标签', exact: true });
      await expect(tags).toHaveAccessibleDescription('编辑所选 2 张照片的标签。');
      if (width === 390) {
        const clear = tags.getByRole('radio', { name: '清空标签', exact: true });
        await expect(clear).toHaveCSS('border-left-width', '0px');
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '20px';
        });
        await expect(clear).toHaveCSS('border-left-width', '1px');
        await expect(clear).not.toHaveCSS('border-top-left-radius', '0px');
        const first = tags.getByRole('radio', { name: '添加标签', exact: true });
        const firstBox = (await first.boundingBox())!;
        expect((await clear.boundingBox())!.y).toBeGreaterThan(firstBox.y + firstBox.height);
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('font-size');
        });
      }
      const available = page.getByRole('listbox', { name: '可用标签', exact: true });
      const search = tags.getByPlaceholder('搜索标签');
      await expect(tags.getByRole('button', { name: '旅行', exact: true })).toHaveCount(0);
      await search.click();
      await expect(available.getByRole('option', { name: '风景', exact: true })).toBeVisible();
      await search.fill('旅');
      await available.getByRole('option', { name: '旅行', exact: true }).click();
      await page.mouse.move(0, 0);
      const selectedTravel = tags.locator('[data-slot="badge"]').filter({ hasText: '旅行' });
      await expect(selectedTravel).toHaveAttribute('data-variant', 'secondary');
      await expect(selectedTravel.getByRole('link')).toHaveCount(0);
      await expect(selectedTravel.getByText('旅行', { exact: true })).toHaveCSS(
        'font-size',
        '12px',
      );
      const removeTravel = tags.getByRole('button', { name: '移除标签 旅行' });
      const travelActions = selectedTravel.locator('[data-tag-actions]');
      await expect(removeTravel).toHaveCount(1);
      await expect(travelActions).toHaveCSS('opacity', width < 640 ? '1' : '0');
      if (width < 640) {
        expect((await removeTravel.boundingBox())!.width).toBe(36);
      } else {
        await expect(travelActions).toHaveCSS('width', '0px');
        await selectedTravel.hover();
        await expect(removeTravel).toBeVisible();
        await expect(travelActions).toHaveCSS('opacity', '1');
        expect((await removeTravel.boundingBox())!.width).toBe(24);
      }
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('风');
      await available.getByRole('option', { name: '风景', exact: true }).click();
      await tags.locator('[data-slot="badge"]').filter({ hasText: '风景' }).hover();
      await tags.getByRole('button', { name: '移除标签 风景' }).click();
      await expect(tags.getByRole('button', { name: '移除标签 风景' })).toHaveCount(0);
      await tags.getByPlaceholder('搜索标签').focus();
      await available.getByRole('option', { name: '风景', exact: true }).click();
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('');
      await expect(tags.getByRole('button', { name: '风景', exact: true })).toHaveCount(0);
      await expect(tags.getByRole('button', { name: '移除标签 风景' })).toHaveCount(1);
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('不存在');
      await expect(available.getByText('没有找到标签', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(available).toHaveCount(0);
      await expect(tags.getByRole('combobox', { name: '搜索标签' })).toBeFocused();
      expect(batchSaves).toHaveLength(2);
      await tags.getByRole('button', { name: '应用', exact: true }).click();
      await expect(tags).toHaveCount(0);
      await select();
      await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
      await tags.getByRole('radio', { name: '覆盖标签', exact: true }).click();
      await expect(tags.getByRole('alert')).toContainText('其他标签会被移除');
      await expect(tags.getByRole('button', { name: '确认覆盖标签' })).toBeDisabled();
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('风');
      await available.getByRole('option', { name: '风景', exact: true }).click();
      await tags.getByRole('combobox', { name: '搜索标签' }).fill('不存在');
      await expect(available.getByText('没有找到标签', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(available).toHaveCount(0);
      await expect(tags).toBeVisible();
      await tags.getByRole('button', { name: '确认覆盖标签', exact: true }).click();
      await expect(tags).toHaveCount(0);
      await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
      const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
      await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
      const details = page.locator('[data-slot="photo-attributes"]');
      await expect(details.locator('[aria-label="5 星"]')).toHaveAttribute('aria-checked', 'true');
      await expect(details.getByRole('button', { name: '移除标签 风景' })).toHaveCount(1);
      await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(0);
      await expect(details.getByRole('button', { name: '旅行', exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(details).toHaveCount(0);
      await expect(viewer.getByRole('button', { name: '照片信息', exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(viewer).toHaveCount(0);
      await select();
      await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
      await tags.getByRole('radio', { name: '清空标签', exact: true }).click();
      await expect(tags.getByRole('alert')).toHaveText(
        '将移除所选 2 张照片的全部标签。图库中的标签仍会保留。此操作无法撤销。',
      );
      const rect = await tags.getByRole('button', { name: '确认清空标签' }).boundingBox();
      expect(rect!.x).toBeGreaterThanOrEqual(0);
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
      await tags.getByRole('button', { name: '确认清空标签' }).click();
      await expect(tags).toHaveCount(0);
    });
  }
}

test('photo attributes: combines rating and any/all tag filters and resets one group', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.evaluate(async () => {
    for (const [photoId, rating, tagIds] of [
      ['p0000001', 4, ['tag00001', 'tag00002']],
      ['p0000002', 5, ['tag00001']],
    ] as const) {
      await fetch(`/api/v1/photos/${photoId}/attributes`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, tags: { operation: 'add', tagIds } }),
      });
    }
  });
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await expect(filters.getByRole('combobox', { name: '搜索标签' })).toHaveCount(0);
  await expect(filters.getByRole('button', { name: '旅行', exact: true })).toHaveCSS(
    'font-size',
    '14px',
  );
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveCount(0);
  await filters.getByRole('button', { name: '旅行', exact: true }).click();
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveCount(0);
  await filters.getByRole('button', { name: '风景', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveCSS('font-size', '14px');
  await filters.getByRole('radio', { name: '匹配全部' }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await filters.getByRole('button', { name: '风景', exact: true }).click();
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await filters.getByRole('button', { name: '风景', exact: true }).click();
  await expect(filters.getByRole('radio', { name: '匹配全部' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await page.screenshot({
    path: testInfo.outputPath('photo-attributes-filters.png'),
    animations: 'disabled',
  });
  await filters.getByRole('radio', { name: '5 星', exact: true }).click();
  await expect(page.getByText('没有匹配的照片', { exact: true })).toBeVisible();
  await filters.getByRole('button', { name: '重置整理分组' }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await filters.getByRole('radio', { name: '无标签', exact: true }).click();
  await expect(page.getByText('没有匹配的照片', { exact: true })).toBeVisible();
  await filters.getByRole('button', { name: '旅行', exact: true }).click();
  await page.clock.setFixedTime(new Date(Date.now() + 31_000));
  await page.evaluate(async () => {
    await fetch('/api/v1/tags/tag00001', { method: 'DELETE' });
    window.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(filters.getByText('已从筛选条件中移除被删除的标签。')).toBeVisible();
  await expect(filters.getByRole('button', { name: '旅行', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
});

for (const path of ['/photos', '/albums/album001']) {
  for (const width of [390, 1280]) {
    test(`photo attributes: keeps filter tags visible and ordered after reverse selection in ${path} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await mockApi(page);
      const selectedTagLookups: string[][] = [];
      await page.route('**/api/v1/tags?*', async (route) => {
        const ids = new URL(route.request().url()).searchParams.getAll('tagIds');
        if (ids.length) selectedTagLookups.push(ids);
        return route.fallback();
      });
      await page.goto(path);
      await page.getByRole('button', { name: '筛选照片', exact: true }).click();
      const filters = page.getByRole(width < 1024 ? 'dialog' : 'complementary', {
        name: '筛选照片',
        exact: true,
      });
      const choices = filters.getByRole('toolbar', { name: '标签', exact: true });
      const expectChoices = async () => {
        await expect(filters.getByText('加载中…', { exact: true })).toHaveCount(0);
        await expect(choices.getByRole('button')).toHaveText(['旅行', '风景']);
        await expect(choices.getByRole('button', { name: '旅行', exact: true })).toBeVisible();
        await expect(choices.getByRole('button', { name: '风景', exact: true })).toBeVisible();
      };
      await expectChoices();
      await choices.getByRole('button', { name: '风景', exact: true }).click();
      await expectChoices();
      expect(selectedTagLookups).toEqual([]);
      await expect(choices.getByRole('button', { name: '风景', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await choices.getByRole('button', { name: '旅行', exact: true }).click();
      await expectChoices();
      await expect(choices.locator('[aria-pressed="true"]')).toHaveCount(2);
      await filters.getByRole('radio', { name: '匹配全部' }).click();
      await expectChoices();
      await choices.getByRole('button', { name: '风景', exact: true }).click();
      await expectChoices();
      await filters.getByRole('button', { name: '重置全部筛选' }).click();
      await expectChoices();
      await expect(choices.locator('[aria-pressed="true"]')).toHaveCount(0);
      expect(selectedTagLookups).toEqual([]);
      await choices.getByRole('button', { name: '风景', exact: true }).click();
      await filters.getByRole('button', { name: '重置整理分组' }).click();
      await expectChoices();
      await expect(choices.locator('[aria-pressed="true"]')).toHaveCount(0);
    });
  }
}

test('photo attributes: failed inline saves are retryable and phone tag input isolates keyboard navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await mockApi(page);
  let failed = false;
  let tagFailed = false;
  await page.route('**/api/v1/photos/p0000001/attributes', async (route) => {
    if (!failed) {
      failed = true;
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Try saving again' } },
      });
    }
    if (route.request().postDataJSON().tags && !tagFailed) {
      tagFailed = true;
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Try tagging again' } },
      });
    }
    return route.fallback();
  });
  await page.goto('/photos');
  const openPhoto = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await openPhoto.click();
  const viewer = page
    .locator('[role="dialog"]')
    .filter({ has: page.locator('[data-viewer-backdrop]') });
  await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
  const details = page.locator('[data-slot="photo-attributes"]');
  await details.locator('[aria-label="3 星"]').click();
  await expect(details.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(details.locator('[aria-label="3 星"]')).toHaveAttribute('aria-checked', 'false');
  await details.getByRole('button', { name: '重试', exact: true }).click();
  await expect(details.locator('[aria-label="3 星"]')).toHaveAttribute('aria-checked', 'true');
  await expect(details.getByRole('button', { name: /清除星级|未评分/ })).toHaveCount(0);
  await details.getByRole('radio', { name: '2 星', exact: true }).click();
  await expect(details.getByRole('radio', { name: '2 星', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await details.getByRole('radio', { name: '2 星', exact: true }).click();
  await expect(details.locator('[aria-checked="true"]')).toHaveCount(0);
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  await details.getByRole('combobox', { name: '搜索标签' }).fill('   ');
  await expect(available.getByRole('alert')).toHaveText('标签名称需为 1-64 个字符，不能只有空白。');
  await expect(available.getByRole('option', { name: /创建并选择/ })).toHaveCount(0);
  await details.getByRole('combobox', { name: '搜索标签' }).fill('旅');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000001/);
  await available.getByRole('option', { name: '旅行', exact: true }).click();
  await expect(details.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(details.getByRole('combobox', { name: '搜索标签' })).toHaveValue('');
  await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(0);
  await details.getByRole('button', { name: '重试', exact: true }).click();
  await expect(details.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(1);
  await details.getByPlaceholder('搜索标签').click();
  await expect(available).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(available).toHaveCount(0);
  await expect(details).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(viewer).toBeVisible();
});

for (const width of [390, 1280]) {
  test(`photo attributes: single rating saves immediately with rollback and retry at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/photos');
    await page.evaluate(async () => {
      await fetch('/api/v1/photos/p0000001/attributes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating: 2,
          tags: { operation: 'add', tagIds: ['tag00001'] },
        }),
      });
    });
    const saves: unknown[] = [];
    let rejectNext = false;
    let releaseSave = () => {};
    const saveGate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    await page.route('**/api/v1/photos/p0000001/attributes', async (route) => {
      saves.push(route.request().postDataJSON());
      if (saves.length === 1) await saveGate;
      if (rejectNext) {
        rejectNext = false;
        return route.fulfill({
          status: 503,
          json: { error: { code: 'UNAVAILABLE', message: 'Try rating again' } },
        });
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).focus();
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: '更多操作', exact: true }).click();
    await page.getByRole('menuitem', { name: '设置星级', exact: true }).click();
    const editor = page.getByRole('dialog', { name: '设置星级', exact: true });
    const done = editor.getByRole('button', { name: '完成', exact: true });
    await expect(editor).toHaveAccessibleDescription('选择 1-5 星，为照片评分。');
    await expect(editor.getByRole('radio', { name: '2 星', exact: true })).toBeChecked();
    await expect(editor.getByRole('button', { name: /应用|取消|添加标签/ })).toHaveCount(0);
    await editor.getByRole('radio', { name: '4 星', exact: true }).click();
    try {
      await expect(editor.getByRole('radio', { name: '4 星', exact: true })).toBeChecked();
      await expect(done).toBeDisabled();
      await expect(editor.getByRole('radio', { name: '5 星', exact: true })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(editor).toBeVisible();
    } finally {
      releaseSave();
    }
    await expect(done).toBeEnabled();
    rejectNext = true;
    await editor.getByRole('radio', { name: '5 星', exact: true }).click();
    await expect(editor.getByRole('alert')).toContainText('服务暂时不可用');
    await expect(editor.getByRole('radio', { name: '4 星', exact: true })).toBeChecked();
    await editor.getByRole('button', { name: '重试', exact: true }).click();
    await expect(editor.getByRole('radio', { name: '5 星', exact: true })).toBeChecked();
    await expect(done).toBeEnabled();
    await editor.getByRole('radio', { name: '5 星', exact: true }).click();
    await expect(editor.locator('[aria-checked="true"]')).toHaveCount(0);
    await expect(done).toBeEnabled();
    await done.click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByText('已选择：1', { exact: true })).toHaveCount(0);
    expect(saves).toEqual([{ rating: 4 }, { rating: 5 }, { rating: 5 }, { rating: null }]);
    const saved = await page.evaluate(async () => {
      const response = await fetch('/api/v1/photos/p0000001');
      return response.json();
    });
    expect(saved).toMatchObject({
      rating: null,
      tags: [{ tagId: 'tag00001', name: '旅行' }],
    });
  });

  test(`photo attributes: single selection edits existing tags immediately at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/photos');
    await page.evaluate(async () => {
      await fetch('/api/v1/photos/p0000001/attributes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: { operation: 'add', tagIds: ['tag00001'] } }),
      });
    });
    let failed = true;
    await page.route('**/api/v1/photos/p0000001', (route) => {
      if (failed) {
        return route.fulfill({
          status: 503,
          json: { error: { code: 'UNAVAILABLE', message: 'Try loading again' } },
        });
      }
      return route.fallback();
    });
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).focus();
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: '更多操作', exact: true }).click();
    await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
    const editor = page.getByRole('dialog', { name: '编辑标签', exact: true });
    await expect(editor).toHaveAccessibleDescription('修改照片的标签。');
    await expect(editor.getByRole('alert')).toContainText('服务暂时不可用');
    failed = false;
    await editor.getByRole('button', { name: '重试' }).click();
    await expect(editor.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(1);
    await expect(editor.getByRole('radio')).toHaveCount(0);
    await expect(editor.getByRole('button', { name: '应用' })).toHaveCount(0);
    await expect(editor.getByPlaceholder('搜索标签')).toHaveCount(0);
    await editor.getByRole('button', { name: '添加标签', exact: true }).click();
    const available = page.getByRole('listbox', { name: '可用标签' });
    await expect(available).toBeVisible();
    const bounds = await available.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: testInfo.outputPath('single-photo-tags.png'),
      animations: 'disabled',
    });
    await available.getByRole('option', { name: '风景', exact: true }).click();
    await expect(editor.getByRole('button', { name: '移除标签 风景' })).toHaveCount(1);
    let releaseCreation = () => {};
    const creationGate = new Promise<void>((resolve) => {
      releaseCreation = resolve;
    });
    await page.route('**/api/v1/tags', async (route) => {
      if (route.request().method() === 'POST') await creationGate;
      return route.fallback();
    });
    await editor.getByPlaceholder('搜索标签').fill('家庭');
    await available.getByRole('option', { name: '创建并选择「家庭」' }).click();
    try {
      await expect(
        editor.getByRole('button', { name: '完成', exact: true, includeHidden: true }),
      ).toBeDisabled();
    } finally {
      releaseCreation();
    }
    await expect(editor.getByRole('button', { name: '移除标签 家庭' })).toHaveCount(1);
    await editor.locator('[data-slot="badge"]').filter({ hasText: '家庭' }).hover();
    await editor.getByRole('button', { name: '移除标签 家庭' }).click();
    await expect(editor.getByRole('button', { name: '移除标签 家庭' })).toHaveCount(0);
    await editor.locator('[data-slot="badge"]').filter({ hasText: '旅行' }).hover();
    await editor.getByRole('button', { name: '移除标签 旅行' }).click();
    await expect(editor.getByRole('button', { name: '移除标签 旅行' })).toHaveCount(0);
    await editor.getByRole('button', { name: '完成', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByText('已选择：1', { exact: true })).toHaveCount(0);
    const tags = await page.evaluate(async () =>
      Promise.all(
        ['p0000001', 'p0000002'].map(
          async (id) => (await (await fetch(`/api/v1/photos/${id}`)).json()).tags,
        ),
      ),
    );
    expect(tags).toEqual([[{ tagId: 'tag00002', name: '风景' }], []]);
  });
}

for (const path of ['/photos', '/albums/album001']) {
  for (const width of [390, 1280]) {
    test(`photo attributes: star comparisons in ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.emulateMedia({
        colorScheme: width === 390 ? 'dark' : 'light',
        reducedMotion: 'reduce',
      });
      await mockApi(page, 6);
      await page.goto(path);
      await page.evaluate(async () => {
        for (let rating = 1; rating <= 5; rating++) {
          await fetch(`/api/v1/photos/p000000${rating + 1}/attributes`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rating }),
          });
        }
      });
      await page.getByRole('button', { name: '筛选照片', exact: true }).click();
      const filters = page.getByRole(width < 1024 ? 'dialog' : 'complementary', {
        name: '筛选照片',
        exact: true,
      });
      const photos = page.getByRole('button', { name: /^照片 p/, includeHidden: true });
      await expect(filters.getByRole('button', { name: '未评分', exact: true })).toHaveCount(0);
      await filters.getByRole('radio', { name: '3 星', exact: true }).click();
      await expect(photos).toHaveCount(3);
      await expect(
        page.getByRole('button', { name: '照片 p0000001', exact: true, includeHidden: true }),
      ).toHaveCount(0);
      await filters.getByRole('button', { name: '星级大于等于（点击切换）', exact: true }).click();
      await expect(photos).toHaveCount(1);
      await expect(
        page.getByRole('button', { name: '照片 p0000004', exact: true, includeHidden: true }),
      ).toHaveCount(1);
      await filters.getByRole('button', { name: '星级等于（点击切换）', exact: true }).click();
      await expect(photos).toHaveCount(3);
      await expect(
        page.getByRole('button', { name: '照片 p0000002', exact: true, includeHidden: true }),
      ).toHaveCount(1);
      await expect(
        page.getByRole('button', { name: '照片 p0000006', exact: true, includeHidden: true }),
      ).toHaveCount(0);
      await filters.getByRole('button', { name: '星级小于等于（点击切换）', exact: true }).click();
      await expect(photos).toHaveCount(3);
      await expect(
        page.getByRole('button', { name: '照片 p0000006', exact: true, includeHidden: true }),
      ).toHaveCount(1);
      await filters.getByRole('radio', { name: '3 星', exact: true }).click();
      await expect(photos).toHaveCount(6);
      await filters.getByRole('radio', { name: '5 星', exact: true }).click();
      const lastStar = await filters
        .getByRole('radio', { name: '5 星', exact: true })
        .boundingBox();
      expect(lastStar!.x + lastStar!.width).toBeLessThanOrEqual(width);
      await expect(photos).toHaveCount(1);
      await filters.getByRole('button', { name: '重置整理分组' }).click();
      await expect(photos).toHaveCount(6);
      await expect(filters.locator('[aria-checked="true"]')).toHaveCount(0);
      await expect(
        filters.getByRole('button', { name: '星级大于等于（点击切换）', exact: true }),
      ).toBeVisible();
    });
  }
}
