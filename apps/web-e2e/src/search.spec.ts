import { expect, test } from '@playwright/test';

import { touchTest } from './support/fixtures';
import { installMotionClock, sampleMotion } from './support/helpers';
import { mockApi, photo } from './support/mock-api';

test('semantic search: enable, submit a place and description, restore relevance and disable', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.goto('/settings/people');
  await page.getByRole('tab', { name: '语义理解' }).click();
  const install = page.waitForRequest(
    (request) => request.method() === 'PATCH' && request.url().endsWith('/semantic'),
  );
  await page.getByRole('button', { name: '下载并启用' }).click();
  expect((await install).postDataJSON()).toEqual({ action: 'download' });
  await expect(page.getByText('正在安装模型 · 49%')).toBeVisible();
  await page.getByRole('button', { name: '暂停索引' }).click();
  await expect(page.getByRole('button', { name: '继续索引' })).toBeVisible();
  await page.goto('/photos');
  await page.getByRole('button', { name: 'DayR · AI 中心', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('去年在合肥拍的狗狗照片');
  const request = page.waitForRequest(
    (req) =>
      new URL(req.url()).pathname === '/api/v1/photos' &&
      new URL(req.url()).searchParams.get('mode') === 'hybrid',
  );
  await input.press('Enter');
  const params = new URL((await request).url()).searchParams;
  expect(params.get('q')).toBe('狗狗');
  expect(params.get('place')).toBe('合肥');
  expect(params.get('timelineFrom')).toBe('2025-01-01');
  expect(params.get('timelineTo')).toBe('2025-12-31');
  const results = page.getByRole('button', { name: /^照片 p/ });
  await expect(results.first()).toHaveAccessibleName('照片 p0000003');
  await expect(input).toHaveValue('去年在合肥拍的狗狗照片');
  await expect(page.getByRole('heading', { name: '「狗狗」的搜索结果' })).toBeVisible();
  await expect(page.locator('[data-slot="shell-bar"] :focus')).toHaveCount(0);
  const link = page.url();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.reload();
  await expect(results.first()).toHaveAccessibleName('照片 p0000003');
  await expect(input).toHaveValue('去年在合肥拍的狗狗照片');
  await input.fill('去年在合肥的照片');
  await input.press('Enter');
  await expect(results.first()).toHaveAccessibleName('照片 p0000001');
  expect(new URL(page.url()).searchParams.has('q')).toBe(false);
  await expect(input).toHaveValue('去年在合肥的照片');
  await page.goBack();
  await expect(input).toHaveValue('去年在合肥拍的狗狗照片');
  await page.goForward();
  await expect(input).toHaveValue('去年在合肥的照片');
  await page.getByRole('button', { name: '清空搜索词' }).click();
  const recent = page.getByRole('search').locator('[data-search-option]');
  await expect(recent).toHaveText(['去年在合肥的照片', '去年在合肥拍的狗狗照片']);
  await input.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: '移除筛选：2025-01-01 – 2025-12-31' }).click();
  await expect(page).not.toHaveURL(/timelineFrom/);
  await page.getByRole('button', { name: '移除筛选：地点：合肥' }).click();
  await expect(page).toHaveURL(/\/search$/);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/settings/people');
  await page.getByRole('tab', { name: '语义理解' }).click();
  await page.getByRole('button', { name: '停用语义搜索' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '停用语义搜索' }).click();
  await expect(page.getByRole('button', { name: '启用语义搜索' })).toBeVisible();
  await page.getByRole('button', { name: '重置搜索索引' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/3 条索引记录/)).toBeVisible();
  const confirm = dialog.getByRole('button', { name: '重置搜索索引' });
  await dialog.getByRole('textbox').fill('DELETE ');
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('textbox').fill('DELETE');
  await confirm.click();
  await expect(dialog).not.toBeVisible();
  await page.goto(link);
  await expect(page.getByText(/画面搜索暂不可用/)).toBeVisible();
  await expect(input).toHaveValue('狗狗');
});

test('hybrid search: groups results, offers explicit alternatives and skips inference for filenames', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.route('**/api/v1/semantic', (route) =>
    route.fulfill({
      json: { enabled: true, paused: false, total: 3, indexed: 3, failed: 0, error: null },
    }),
  );
  const parsed: string[] = [];
  await page.route('**/api/v1/semantic/parse?**', (route) => {
    parsed.push(new URL(route.request().url()).searchParams.get('q') ?? '');
    return route.fallback();
  });
  await page.route('**/api/v1/photos?**', (route) => {
    if (new URL(route.request().url()).searchParams.get('mode') !== 'hybrid')
      return route.fallback();
    return route.fulfill({
      json: {
        groups: [
          { title: 'metadata', photos: [photo(1)] },
          { title: 'visual', photos: [photo(3)] },
        ],
        total: 2,
        skip: 0,
        take: 100,
      },
    });
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: 'DayR · AI 中心', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('旅行');
  await expect(page.getByRole('button', { name: '旅行 标签' })).toBeVisible();
  await expect(page.getByRole('button', { name: '智能搜索「旅行」' })).toBeVisible();
  expect(parsed).toEqual([]);
  await input.press('Enter');
  await expect(page.getByRole('heading', { name: '关键词匹配' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '画面相关' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toHaveAccessibleName(
    '照片 p0000001',
  );
  await input.click();
  await page.getByRole('button', { name: '仅查关键词「旅行」' }).click();
  await expect(page).toHaveURL(/\/search\?q=[^&]+$/);
  await input.fill('海边');
  await page.getByRole('button', { name: '仅搜画面「海边」' }).click();
  await expect(page).toHaveURL(/mode=semantic/);
  await expect(page.getByRole('heading', { name: '「海边」的搜索结果' })).toBeVisible();
  await input.fill('IMG_1.jpg');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=IMG_1.jpg$/);
  expect(parsed).toEqual(['旅行']);
  await page.getByRole('button', { name: '清空搜索词' }).click();
  const recent = page.getByRole('search').locator('[data-search-option]');
  await expect(recent).toHaveText(['IMG_1.jpg', '海边', '旅行']);
  await recent.nth(1).click();
  await expect(page).toHaveURL(/mode=hybrid/);
  expect(parsed).toEqual(['旅行', '海边']);
});

test('semantic search: weak candidates are opt-in, reversible and keep the same constraints', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.route('**/api/v1/semantic', (route) =>
    route.fulfill({
      json: { enabled: true, paused: false, total: 3, indexed: 3, failed: 0, error: null },
    }),
  );
  await page.route('**/api/v1/photos?**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('mode') !== 'semantic') return route.fallback();
    expect(params.get('place')).toBe('合肥');
    expect(params.get('timelineFrom')).toBe('2025-01-01');
    expect(params.get('q')).toBe('天际线');
    if (params.get('broader') === 'true') return route.fallback();
    return route.fulfill({ json: { groups: [], total: 0, broaderTotal: 3, skip: 0, take: 100 } });
  });
  await page.goto('/search?mode=semantic&q=天际线&place=合肥&timelineFrom=2025-01-01');
  const more = page.getByRole('button', { name: '另看 3 张可能相关的照片' });
  const results = page.getByRole('button', { name: /^照片 p/ });
  await expect(more).toBeVisible();
  await expect(results).toHaveCount(0);
  await more.click();
  await expect(results).toHaveCount(3);
  await expect(page).toHaveURL(/broader=true/);
  await page.reload();
  await expect(results).toHaveCount(3);
  await page.getByRole('button', { name: '仅看高相关结果' }).click();
  await expect(more).toBeVisible();
  await expect(results).toHaveCount(0);
});

test('photo search: submits from Shell, shares filters and restores results from the URL', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fixtures = await mockApi(page, 3);
  fixtures.setPhotoTags('p0000002', ['tag00001']);
  await page.goto('/photos');
  const open = page.getByRole('button', { name: 'DayR · AI 中心', exact: true });
  const search = page.getByRole('search', { name: '搜索照片' });
  const input = search.getByRole('textbox');
  const bar = page.locator('[data-slot="shell-bar"]');
  const rest = (await bar.boundingBox())!;
  const button = (await open.boundingBox())!;
  expect(Math.abs(button.x + button.width / 2 - (rest.x + rest.width / 2))).toBeLessThan(2);
  await open.click();
  await expect(input).toBeFocused();
  await expect
    .poll(async () => {
      const bounds = (await bar.boundingBox())!;
      const leading = (await search.getByRole('button', { name: '提交照片搜索' }).boundingBox())!;
      return leading.x - bounds.x;
    })
    .toBeLessThan(12);
  await input.fill('img_1');
  await expect(page.getByRole('button', { name: '搜索「img_1」' })).toBeVisible();
  await expect(page).toHaveURL(/\/photos$/);
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/photos$/);
  await input.dispatchEvent('compositionend');
  await input.press('Enter');
  await expect(page.getByRole('heading', { name: '「img_1」的搜索结果' })).toBeVisible();
  await expect(bar.locator(':focus')).toHaveCount(0);
  const matchingPhoto = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await expect(matchingPhoto).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toHaveCount(0);
  await expect(page.locator('[data-slot="photo-search-suggestions"]')).toHaveCount(0);
  await search.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await filters.getByRole('radio', { name: '5 星', exact: true }).click();
  await expect(page).toHaveURL(/rating=5/);
  await expect(page.getByRole('heading', { name: '没有找到匹配的照片' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '没有找到匹配的照片' })).toBeVisible();
  await expect(page.getByRole('button', { name: '退出搜索', exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: '重置筛选', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await matchingPhoto.click();
  await expect(page).toHaveURL(/q=img_1&photo=p0000001/);
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(matchingPhoto).toBeFocused();
  await expect(page).toHaveURL(/\/search\?q=img_1$/);

  await expect(input).toBeVisible();
  await input.fill('旅');
  await expect(page.getByRole('button', { name: '旅行 标签' })).toBeVisible();
  await input.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/tags/tag00001');
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toBeVisible();
  await expect(matchingPhoto).toHaveCount(0);
  await page.goBack();
  await expect(matchingPhoto).toBeVisible();
  await search.getByRole('button', { name: '清空搜索词' }).click();
  await search.getByRole('button', { name: '旅行 标签', exact: true }).click();
  await expect(page).toHaveURL('/tags/tag00001');
});

test('photo search: keeps a tag distinct from the same text across reloads', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  const open = page.getByRole('button', { name: 'DayR · AI 中心', exact: true });
  const search = page.getByRole('search');
  const input = search.getByRole('textbox');
  await open.click();
  await input.fill('旅行');
  await input.press('Enter');
  await expect(page.getByRole('heading', { name: '「旅行」的搜索结果' })).toBeVisible();
  await input.fill('旅');
  const tag = search.getByRole('button', { name: '旅行 标签', exact: true });
  await tag.click();
  await expect(page).toHaveURL('/tags/tag00001');
  await page.reload();
  await open.click();
  await expect(tag).toBeVisible();
  await search.getByRole('button', { name: '从历史中移除「旅行 标签」' }).click();
  await expect(tag).toHaveCount(0);
  await search.getByRole('button', { name: '旅行', exact: true }).click();
  await expect(page.getByRole('heading', { name: '「旅行」的搜索结果' })).toBeVisible();
});

test('photo search: favorite status survives reload and clears independently', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 2);
  await page.goto('/search?q=img');
  await page.evaluate(() =>
    fetch('/api/v1/photos/p0000001/attributes', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ favorite: true }),
    }),
  );
  await page.getByRole('search').getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await filters.getByRole('radio', { name: '已收藏' }).click();
  await expect(page).toHaveURL(/favorite=true/);
  await expect(page.locator('[data-photo-id]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  await filters.getByRole('radio', { name: '未收藏' }).click();
  await expect(page).toHaveURL(/favorite=false/);
  await page.reload();
  await expect(page.locator('[data-photo-id]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '移除筛选：未收藏' }).click();
  await expect(page).toHaveURL(/\/search\?q=img$/);
  await expect(page.locator('[data-photo-id]')).toHaveCount(2);

  await page.goto('/favorites');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  await filters.getByRole('radio', { name: '5 星', exact: true }).click();
  await expect(filters.getByRole('radio', { name: '未收藏' })).toHaveCount(0);
  await filters.getByRole('button', { name: '重置全部筛选' }).click();
  await expect(page.locator('[data-photo-id]')).toHaveCount(1);
});

test('photo search: shares tag URL filters across suggestions, edits and reloads', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fixtures = await mockApi(page, 3);
  fixtures.setPhotoTags('p0000001', ['tag00001']);
  fixtures.setPhotoTags('p0000002', ['tag00002']);
  fixtures.setPhotoTags('p0000003', ['tag00001', 'tag00002']);
  await page.goto(`/search?${new URLSearchParams({ tags: '旅行' })}`);
  const first = page.getByRole('button', { name: '照片 p0000001', exact: true });
  const second = page.getByRole('button', { name: '照片 p0000002', exact: true });
  const third = page.getByRole('button', { name: '照片 p0000003', exact: true });
  await expect(first).toBeVisible();
  await expect(second).toHaveCount(0);
  await page.getByRole('button', { name: '筛选照片（1 组条件）', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await expect(filters.getByRole('button', { name: '旅行', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await filters.getByRole('button', { name: '风景', exact: true }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('tags')).toBe('旅行,风景');
  await expect(second).toBeVisible();
  await filters.getByRole('radio', { name: '匹配全部', exact: true }).click();
  await expect(page).toHaveURL(/tagMatch=all/);
  await expect(first).toHaveCount(0);
  await expect(second).toHaveCount(0);
  await expect(third).toBeVisible();
  await page.reload();
  await expect(third).toBeVisible();
  await expect(first).toHaveCount(0);

  const search = page.getByRole('search');
  await expect(search).toBeVisible();
  await search.getByRole('textbox').fill('img_3');
  await search.getByRole('textbox').press('Enter');
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('img_3');
  expect(new URL(page.url()).searchParams.get('tags')).toBe('旅行,风景');
  await search.getByRole('button', { name: '筛选照片', exact: true }).click();
  await filters.getByRole('button', { name: '重置全部筛选', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=img_3$/);
  await expect(third).toBeVisible();
});

test('photo search: resolves escaped tag names and never broadens invalid tag links', async ({
  page,
}) => {
  const fixtures = await mockApi(page, 2);
  fixtures.addTag('tag00003', 'Travel, Places \\ 2026');
  fixtures.setPhotoTags('p0000001', ['tag00003']);
  await page.goto('/photos');
  await page.getByRole('button', { name: 'DayR · AI 中心', exact: true }).click();
  await page.getByRole('search').getByRole('textbox').fill('Travel');
  await page.getByRole('button', { name: 'Travel, Places \\ 2026 标签', exact: true }).click();
  await expect(page).toHaveURL('/tags/tag00003');
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos).toHaveCount(1);
  await page.reload();
  await expect(photos).toHaveCount(1);
  await page.goto('/search?tags=Renamed');
  await expect(page.getByText('搜索使用的标签已不存在。')).toBeVisible();
  await expect(photos).toHaveCount(0);
  await page.goto(`/search?${new URLSearchParams({ tags: 'Travel\\invalid' })}`);
  await expect(page.getByText('此照片搜索链接无效。')).toBeVisible();
  await expect(page.locator('[data-illustration="broken-link"]')).toBeVisible();
  await expect(photos).toHaveCount(0);
});

test('photo search: slash opens or refocuses search without intercepting typing', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  const input = page.getByRole('search').getByRole('textbox');
  await expect(page.getByRole('button', { name: 'DayR · AI 中心', exact: true })).toBeVisible();
  await page.keyboard.press('Control+/');
  await expect(input).toHaveCount(0);
  await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await input.press('/');
  await expect(input).toHaveValue('/');
  await input.fill('img_1');
  await input.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await page.getByRole('heading', { name: '「img_1」的搜索结果' }).click();
  await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('img_1');
  await input.fill('draft');
  await page.getByRole('heading', { name: '「img_1」的搜索结果' }).click();
  await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('draft');
  await expect(page.locator('[data-slot="photo-search-suggestions"]')).toBeVisible();
});

test('photo search: cancels outside the Shell only away from search results', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 100);
  const open = page.getByRole('button', { name: 'DayR · AI 中心', exact: true });
  const search = page.getByRole('search');
  const input = search.getByRole('textbox');
  const panel = page.locator('[data-slot="photo-search-suggestions"]');
  for (const draft of ['', 'not-submitted']) {
    await page.goto('/photos');
    const photo = page.getByRole('button', { name: '照片 p0000001', exact: true });
    await expect(photo).toBeVisible();
    const box = (await photo.boundingBox())!;
    const clickPhoto = () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await open.click();
    await expect(page.getByRole('dialog').getByRole('search')).toBeVisible();
    await input.fill(draft);
    await input.press('Shift+Tab');
    await expect(search.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(input).toBeFocused();
    await page.mouse.move(10, 10);
    await page.mouse.wheel(0, 500);
    await clickPhoto();
    await expect(search).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page).toHaveURL(/\/photos$/);
    await open.click();
    await expect(input).toHaveValue('');
    await expect(page.getByText('最近搜索', { exact: true })).toHaveCount(0);
    await input.press('Escape');
    await expect(panel).toHaveCount(0);
    await input.press('Escape');
    await expect(open).toBeFocused();
    await expect(page).toHaveURL(/\/photos$/);
    await photo.click();
    await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
    await page.keyboard.press('/');
    await expect(search).toHaveCount(0);
  }
  await page.goto('/photos');
  await open.click();
  await input.fill('img_1');
  await input.press('Enter');
  const heading = page.getByRole('heading', { name: '「img_1」的搜索结果' });
  await expect(heading).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await input.fill('draft');
  await heading.click();
  await expect(panel).toHaveCount(0);
  await expect(input).toHaveValue('draft');
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await input.click();
  await expect(panel).toBeVisible();
  await search.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '筛选照片' })).toBeVisible();
  await expect(search).toBeVisible();
  await page.goto('/photos');
  await open.click();
  await search.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page).toHaveURL(/\/search$/);
  await expect(page.getByRole('complementary', { name: '筛选照片' })).toBeVisible();
  await expect(search).toBeVisible();
});

touchTest(
  'photo search: keeps a lightweight panel on phones and opens album suggestions',
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await mockApi(page);
    await page.goto('/photos');
    const open = page.getByRole('button', { name: 'DayR · AI 中心', exact: true });
    const input = page.getByRole('search').getByRole('textbox');
    await open.tap();
    await expect(input).toBeFocused();
    await page.touchscreen.tap(50, 120);
    await expect(open).toBeFocused();
    await expect(page).toHaveURL(/\/photos$/);
    await open.tap();
    await input.fill('img_1');
    await input.press('Enter');
    await expect(page.getByRole('heading', { name: '「img_1」的搜索结果' })).toBeVisible();
    await page.getByRole('button', { name: '清空搜索词' }).tap();
    await expect(page.getByText('最近搜索')).toBeVisible();
    await page.getByRole('button', { name: '从历史中移除「img_1」' }).tap();
    await expect(page.getByText('最近搜索')).toHaveCount(0);
    await input.fill('Week');
    const album = page.getByRole('button', { name: 'Weekend 相册' });
    await expect(album).toBeVisible();
    const panel = page.locator('[data-slot="photo-search-suggestions"]');
    const bounds = await panel.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375);
    await input.press('Escape');
    await expect(panel).toHaveCount(0);
    await input.press('Escape');
    await expect(open).toBeFocused();
    await expect(page).toHaveURL(/\/search\?q=img_1$/);
    await open.tap();
    await input.fill('Week');
    await album.tap();
    await expect(page).toHaveURL(/\/albums\/album001$/);
    await expect(input).toHaveCount(0);
    await page.getByRole('link', { name: '返回', exact: true }).tap();
    await expect(page).toHaveURL(/\/search\?q=img_1$/);
    await expect(input).toHaveValue('img_1');
    await page.getByRole('button', { name: '清空搜索词' }).tap();
    await panel.getByRole('button', { name: 'Weekend 相册', exact: true }).tap();
    await expect(page).toHaveURL(/\/albums\/album001$/);
  },
);

test('photo search: album back skips viewer entries and preserves the search origin', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: 'DayR · AI 中心', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('img_1');
  await input.press('Enter');
  await expect(page.getByRole('heading', { name: '「img_1」的搜索结果' })).toBeVisible();
  await input.fill('Week');
  await page.getByRole('button', { name: 'Weekend 相册' }).click();
  await expect(page).toHaveURL(/\/albums\/album001$/);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('b');
  await expect(page).toHaveURL(/\/albums\/album001$/);
  await page.reload();
  const back = page.getByRole('link', { name: '返回', exact: true });
  await back.press('b');
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await expect(input).toHaveValue('img_1');
  await input.fill('');
  await input.press('b');
  await expect(input).toHaveValue('b');
  await page.getByRole('heading', { name: '「img_1」的搜索结果' }).click();
  await page.keyboard.press('Shift+b');
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await page.keyboard.press('b');
  await expect(page).toHaveURL(/\/photos$/);
  await expect(page.getByRole('heading', { name: '照片', exact: true })).toBeVisible();
  await page.goto('/albums/album001');
  await back.click();
  await expect(page).toHaveURL(/\/albums$/);
});

test('photo search: desktop filters sit above the dock without covering its controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await mockApi(page);
  await page.goto('/search?q=img');
  const trigger = page.getByRole('search').getByRole('button', { name: '筛选照片' });
  await trigger.click();
  const panel = page.getByRole('complementary', { name: '筛选照片' });
  await expect(panel).toBeVisible();
  await expect(panel.locator('..')).toHaveCSS('width', '320px');
  const dock = page.locator('[data-slot="shell-dock"]');
  await expect
    .poll(async () => {
      const bounds = (await dock.boundingBox())!;
      return bounds.x + bounds.width;
    })
    .toBeLessThanOrEqual((await panel.boundingBox())!.x);
  const shellLayer = await dock.evaluate((node) =>
    Number(getComputedStyle(node.parentElement!).zIndex),
  );
  const panelLayer = await panel.evaluate((node) =>
    Number(getComputedStyle(node.parentElement!).zIndex),
  );
  expect(panelLayer).toBeGreaterThan(shellLayer);
  await trigger.click();
  await expect(panel).toHaveCount(0);
});

test('photo search: exits the entire search session back to the original album', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 25);
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await filters.getByRole('button', { name: '旅行', exact: true }).click();
  await filters.getByRole('button', { name: '关闭', exact: true }).click();
  const origin = page.url();
  await page.getByRole('button', { name: 'DayR · AI 中心', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('img_1');
  await input.press('Enter');
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(input).toBeVisible();
  await input.fill('does-not-exist');
  await input.press('Enter');
  await expect(page.getByRole('heading', { name: '没有找到匹配的照片' })).toBeVisible();
  await expect(page.getByText('试试其他关键词。')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '退出搜索', exact: true }).click();
  await expect(page).toHaveURL(origin);
  await expect(page.getByRole('heading', { name: 'Weekend' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'DayR · AI 中心', exact: true })).toBeVisible();
  await expect(page.getByRole('search')).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
  await page.getByRole('button', { name: '退出搜索', exact: true }).click();
  await expect(page).toHaveURL(origin);

  await page.goto('/search?q=does-not-exist');
  await page.getByRole('button', { name: '退出搜索', exact: true }).click();
  await expect(page).toHaveURL(/\/photos$/);
});

for (const width of [1280, 375]) {
  test(`photo search: activates input on direct entry, reload and Back at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockApi(page);
    await page.goto('/search?q=img_1');
    const search = page.getByRole('search');
    const input = search.getByRole('textbox');
    const panel = page.locator('[data-slot="photo-search-suggestions"]');
    await expect(input).toHaveValue('img_1');
    await expect(input).not.toBeFocused();
    await expect(panel).toHaveCount(0);
    await page.reload();
    await expect(input).toHaveValue('img_1');
    await expect(input).not.toBeFocused();
    await search.getByRole('button', { name: '收起搜索' }).click();
    const open = page.getByRole('button', { name: 'DayR · AI 中心', exact: true });
    await expect(open).toBeFocused();
    await page.getByRole('link', { name: '照片', exact: true }).click();
    await expect(page).toHaveURL(/\/photos$/);
    await page.goBack();
    await expect(input).toHaveValue('img_1');
    await expect(input).not.toBeFocused();
    await expect(panel).toHaveCount(0);
    await input.click();
    await expect(panel).toBeVisible();
    await search.getByRole('button', { name: '收起搜索' }).click();
    await open.click();
    await expect(input).toBeFocused();
  });
}

for (const appearance of [
  { width: 1280, theme: 'light', material: 'glass', reducedMotion: 'no-preference' },
  { width: 375, theme: 'dark', material: 'solid', reducedMotion: 'reduce' },
] as const) {
  test(`photo search: morphs one integrated surface at ${appearance.width}px`, async ({ page }) => {
    await installMotionClock(page);
    await page.setViewportSize({ width: appearance.width, height: 800 });
    await page.emulateMedia({ reducedMotion: appearance.reducedMotion });
    await page.addInitScript(({ theme, material }) => {
      localStorage.setItem('theme', theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { material }, version: 0 }),
      );
    }, appearance);
    await mockApi(page);
    await page.goto('/photos');
    const bar = page.locator('[data-slot="shell-bar"]');
    const surface = bar.locator('[data-slot="shell-surface"]');
    const open = page.getByRole('button', { name: 'DayR · AI 中心', exact: true });
    await expect(open).toBeVisible();
    const rest = (await bar.boundingBox())!;
    const restSurface = (await surface.boundingBox())!;
    expect(rest.height).toBe(46);
    await page.getByRole('link', { name: '探索', exact: true }).click();
    await expect(page).toHaveURL(/\/explore$/);
    await expect(page.getByRole('heading', { name: '探索', exact: true })).toBeVisible();
    await page.getByRole('link', { name: '照片', exact: true }).click();
    await expect(page.getByRole('heading', { name: '照片', exact: true })).toBeVisible();
    const sampleBar = () =>
      page.evaluate(async () => {
        const element = document.querySelector<HTMLElement>('[data-slot="shell-bar"]')!;
        const frames: { height: number; bottom: number; inputHeight: number }[] = [];
        for (let index = 0; index < 35; index++) {
          await new Promise(requestAnimationFrame);
          const bounds = element.getBoundingClientRect();
          frames.push({
            height: bounds.height,
            bottom: bounds.bottom,
            inputHeight: element.querySelector('input')?.getBoundingClientRect().height ?? 0,
          });
        }
        return frames;
      });
    // Queue the first measurement after Motion's frame callback, before advancing time.
    const sample = (action: () => Promise<void>) =>
      sampleMotion(page, sampleBar, action, 'after-action');
    const frames = await sample(() => open.click());
    const input = page.getByRole('search').getByRole('textbox');
    await expect(input).toBeFocused();
    const panel = page.locator('[data-slot="photo-search-suggestions"]');
    await expect(panel).toBeVisible();
    await expect(surface).toHaveCSS('transform', 'none');
    const expanded = (await surface.boundingBox())!;
    const suggestions = (await panel.boundingBox())!;
    const field = (await input.boundingBox())!;
    expect(expanded.height).toBeGreaterThan(rest.height);
    expect(suggestions.y).toBeGreaterThanOrEqual(expanded.y);
    expect(suggestions.y + suggestions.height).toBeLessThanOrEqual(field.y + 2);
    expect(expanded.y + expanded.height).toBeCloseTo(restSurface.y + restSurface.height, 0);
    await expect(panel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(panel).toHaveCSS('box-shadow', 'none');
    await expect(surface).toHaveCSS('box-shadow', /0px 0px 0px 2px/);
    expect(frames.every((frame) => Math.abs(frame.bottom - rest.y - rest.height) < 2)).toBe(true);
    const finalInputHeight = field.height;
    expect(
      frames
        .filter((frame) => frame.inputHeight > 0)
        .every((frame) => Math.abs(frame.inputHeight - finalInputHeight) < 2),
    ).toBe(true);
    if (appearance.reducedMotion === 'no-preference') {
      expect(
        frames.some(
          (frame) => frame.height > rest.height + 2 && frame.height < expanded.height - 2,
        ),
      ).toBe(true);
    }
    const blurFrames = await sample(() => input.blur());
    await expect(panel).toHaveCount(0);
    await expect(surface).toHaveCSS('transform', 'none');
    expect((await bar.boundingBox())!.height).toBe(rest.height);
    const refocusFrames = await sample(() =>
      input.evaluate((element) => element.focus({ preventScroll: true })),
    );
    for (const [phase, frames] of [
      ['blur', blurFrames],
      ['refocus', refocusFrames],
    ] as const) {
      expect(
        Math.max(...frames.map((frame) => Math.abs(frame.bottom - rest.y - rest.height))),
        `${phase} bottom position`,
      ).toBeLessThan(2);
      expect(frames.every((frame) => Math.abs(frame.inputHeight - finalInputHeight) < 2)).toBe(
        true,
      );
      if (appearance.reducedMotion === 'no-preference') {
        expect(
          frames.filter(
            (frame) => frame.height > rest.height + 2 && frame.height < expanded.height - 2,
          ).length,
        ).toBeGreaterThan(2);
      }
    }
    await input.fill('旅');
    await expect(page.getByRole('button', { name: '旅行 标签' })).toBeVisible();
    await page.getByRole('button', { name: '收起搜索' }).click();
    await expect(open).toBeFocused();
    await expect(surface).toHaveCSS('transform', 'none');
    expect((await bar.boundingBox())!.height).toBe(rest.height);
  });
}

test('photo search: keeps the dock anchored when submitting from a scrolled gallery', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, 100);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id="p0000011"]')).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, 500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await page.getByRole('button', { name: 'DayR · AI 中心', exact: true }).click();
  const input = page.getByRole('search').getByRole('textbox');
  await input.fill('does-not-exist');
  const surface = page.locator('[data-slot="shell-surface"]');
  await expect(surface).toHaveCSS('transform', 'none');
  const frames = await input.evaluate(async (element) => {
    const bar = element.closest('[data-slot="shell-bar"]')!;
    const bottom = bar.getBoundingClientRect().bottom;
    element.closest('form')!.requestSubmit();
    const frames: { bottom: number; connected: boolean; inputHeight: number }[] = [];
    for (let index = 0; index < 90; index++) {
      await new Promise(requestAnimationFrame);
      frames.push({
        bottom: bar.getBoundingClientRect().bottom,
        connected: bar.isConnected,
        inputHeight: element.getBoundingClientRect().height,
      });
    }
    return { bottom, frames };
  });
  await expect(page.getByRole('heading', { name: '没有找到匹配的照片' })).toBeVisible();
  expect(frames.frames.every((frame) => frame.connected)).toBe(true);
  expect(
    Math.max(...frames.frames.map((frame) => Math.abs(frame.bottom - frames.bottom))),
  ).toBeLessThan(2);
  expect(frames.frames.every((frame) => Math.abs(frame.inputHeight - 36) < 2)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
