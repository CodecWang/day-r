import { expect, test } from '@playwright/test';

import { tabKey } from './support/helpers';
import { mockApi } from './support/mock-api';

test('photo attributes: searches and creates tags in the settings dropdown, then manages their names', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mockApi(page);
  let createFailed = false;
  await page.route('**/api/v1/tags', (route) => {
    if (route.request().method() === 'POST' && !createFailed) {
      createFailed = true;
      return route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Try creating again' } },
      });
    }
    return route.fallback();
  });
  await page.goto('/settings');
  await page.getByRole('link', { name: '标签管理', exact: true }).click();
  await expect(page.getByRole('button', { name: '新建标签', exact: true })).toHaveCount(0);
  const settings = page.getByRole('region', { name: '标签管理' });
  const search = settings.getByPlaceholder('搜索标签');
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  await expect(settings.getByText('搜索标签', { exact: true })).toHaveCount(0);
  await expect(search).toHaveAccessibleName('搜索标签');
  await expect(available).toHaveCount(0);
  await search.focus();
  await expect(search).toHaveValue('');
  await expect(available.getByRole('option', { name: '风景', exact: true })).toBeVisible();
  const popup = page.locator('[data-slot="combobox-content"]');
  await expect(popup).toHaveCSS('border-width', '1px');
  await expect(popup).toHaveCSS('border-color', 'rgba(0, 0, 0, 0.08)');
  await search.press('ArrowDown');
  await expect(search).toBeFocused();
  await expect(available.getByRole('option', { name: '旅行', exact: true })).toHaveAttribute(
    'data-highlighted',
    '',
  );
  await page.keyboard.press('Escape');
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await search.fill('   ');
  await expect(available.getByRole('alert')).toHaveText('标签名称需为 1-64 个字符，不能只有空白。');
  await expect(search).toHaveAttribute('aria-invalid', 'true');
  await expect(available.getByRole('option', { name: /创建标签/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(available).toHaveCount(0);
  await expect(settings.getByRole('alert')).toHaveText('标签名称需为 1-64 个字符，不能只有空白。');
  await search.fill('旅');
  await expect(search).toHaveAttribute('aria-invalid', 'false');
  await expect(available.getByRole('option', { name: '风景', exact: true })).toHaveCount(0);
  await search.press('ArrowDown');
  await expect(search).toHaveAttribute(
    'aria-activedescendant',
    (await available.getByRole('option', { name: '旅行', exact: true }).getAttribute('id'))!,
  );
  await search.press('Enter');
  await expect(available).toHaveCount(0);
  await expect(search).toHaveValue('旅行');
  await settings.getByText('旅行', { exact: true }).hover();
  await expect(page.getByRole('button', { name: '重命名标签「旅行」' })).toBeVisible();
  await expect(page.getByRole('button', { name: '重命名标签「风景」' })).toHaveCount(0);
  await search.click();
  await expect(available.getByRole('option', { name: '旅行', exact: true })).toBeVisible();
  await expect(available.getByRole('option', { name: '创建标签「旅行」' })).toHaveCount(0);
  await search.fill('家庭');
  const create = available.getByRole('option', { name: '创建标签「家庭」' });
  const emptyMessage = available.getByText('没有找到标签', { exact: true });
  await expect(emptyMessage).toBeVisible();
  const emptyBounds = (await emptyMessage.boundingBox())!;
  const createBounds = (await create.boundingBox())!;
  expect(createBounds.y).toBeGreaterThanOrEqual(emptyBounds.y + emptyBounds.height);
  await create.click();
  await expect(available.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(search).toHaveValue('家庭');
  await settings.locator('#tags-title').click();
  await expect(available).toHaveCount(0);
  await expect(settings.getByRole('alert')).toContainText('服务暂时不可用');
  await search.click();
  await create.click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await settings.getByText('家庭', { exact: true }).hover();
  await page.getByRole('button', { name: '重命名标签「家庭」' }).click();
  const rename = page.getByRole('dialog', { name: '重命名标签', exact: true });
  await rename.getByRole('textbox').fill('   ');
  await expect(rename.getByRole('alert')).toHaveText('标签名称需为 1-64 个字符，不能只有空白。');
  await expect(rename.getByRole('button', { name: '保存', exact: true })).toBeDisabled();
  await rename.getByRole('textbox').fill(' 风景 ');
  await rename.getByRole('button', { name: '保存', exact: true }).click();
  await expect(rename.getByRole('alert')).toHaveText('该标签名称已存在，请换一个名称。');
  await expect(rename.getByRole('textbox')).toHaveValue(' 风景 ');
  await expect(rename.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  await expect(rename.getByRole('textbox')).toBeFocused();
  await expect(rename.getByRole('button', { name: '保存' })).toBeDisabled();
  await rename.getByRole('textbox').fill('风景');
  await expect(rename.getByRole('button', { name: '保存' })).toBeDisabled();
  await rename.getByRole('textbox').fill('家人');
  await expect(rename.getByRole('alert')).toHaveCount(0);
  await expect(rename.getByRole('textbox')).toHaveAttribute('aria-invalid', 'false');
  await rename.getByRole('button', { name: '保存', exact: true }).click();
  await expect(rename).toHaveCount(0);
  await settings.getByText('家人', { exact: true }).hover();
  await page.getByRole('button', { name: '删除标签「家人」' }).click();
  const deletion = page.getByRole('dialog', { name: '删除标签', exact: true });
  await expect(deletion).toContainText('将删除标签「家人」。此操作无法撤销。');
  await deletion.getByRole('button', { name: '删除标签', exact: true }).click();
  await expect(deletion).toHaveCount(0);
  await expect(page.getByRole('button', { name: '删除标签「家人」' })).toHaveCount(0);
});

for (const [path, width] of [
  ['/photos', 1280],
  ['/albums/album001', 390],
] as const) {
  test(`photo details tag links open tag details and Back restores the photo from ${path}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const fixture = await mockApi(page, 4);
    const tagName = 'Travel, Places \\ 2026';
    fixture.addTag('tag00003', tagName);
    fixture.setPhotoTags('p0000001', ['tag00002', 'tag00003']);
    fixture.setPhotoTags('p0000002', ['tag00002']);
    fixture.setPhotoTags('p0000003', ['tag00003']);
    fixture.membership.delete('p0000003');
    await page.goto(path);

    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page
      .locator('[role="dialog"]')
      .filter({ has: page.locator('[data-viewer-backdrop]') });
    await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
    const details = page.locator('[data-slot="photo-attributes"]');
    const link = details.getByRole('link', { name: tagName, exact: true });
    await link.click();

    await expect(page).toHaveURL('/tags/tag00003');
    await expect(viewer).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '照片 p0000003', exact: true })).toBeVisible();

    await page.getByRole('link', { name: '返回', exact: true }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname === path && url.searchParams.get('photo') === 'p0000001',
    );
    await expect(viewer).toBeVisible();
  });
}

test('managed tag links keep the detail scope through viewer navigation and filter reset', async ({
  page,
}) => {
  const fixture = await mockApi(page, 4);
  fixture.setPhotoTags('p0000001', ['tag00001']);
  fixture.setPhotoTags('p0000002', ['tag00002']);
  fixture.setPhotoTags('p0000003', ['tag00001']);
  await page.goto('/settings/tags');

  const search = page.getByPlaceholder('搜索标签');
  await search.fill('旅');
  await search.press('Escape');
  await page.getByRole('link', { name: /旅行/ }).click();
  await expect(page).toHaveURL('/tags/tag00001');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000003', exact: true })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/settings\/tags$/);
  await expect(search).toHaveValue('旅');
  await expect(page.getByRole('link', { name: /旅行/ })).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.getByRole('link', { name: /旅行/ }).click();
  await expect(page).toHaveURL('/tags/tag00001');
  await page.reload();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page).toHaveURL('/tags/tag00001?photo=p0000001');
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/tags/tag00001');

  await page.getByRole('button', { name: /筛选照片/ }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片', exact: true });
  const tags = filters.getByRole('toolbar', { name: '标签', exact: true });
  await expect(tags.getByRole('button', { name: '旅行', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await tags.getByRole('button', { name: '风景', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(0);
  await filters.getByRole('button', { name: '重置全部筛选', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await expect(page).toHaveURL('/tags/tag00001');
});

test('tag details reuse toolbar rename and delete dialogs and return to the source', async ({
  page,
}) => {
  const fixture = await mockApi(page, 1);
  fixture.setPhotoTags('p0000001', ['tag00001']);
  await page.goto('/settings/tags');
  await page.getByRole('link', { name: /旅行/ }).click();
  const more = page.getByRole('button', { name: '更多操作', exact: true });
  await more.click();
  await page.getByRole('menuitem', { name: '重命名' }).click();
  const rename = page.getByRole('dialog', { name: '重命名标签' });
  await expect(rename.locator('[data-toolbar-panel]')).toBeVisible();
  await rename.getByRole('textbox').fill('新旅行');
  await rename.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('heading', { name: '新旅行' })).toBeVisible();
  await expect(page).toHaveURL('/tags/tag00001');
  await more.click();
  await page.getByRole('menuitem', { name: '删除' }).click();
  const deletion = page.getByRole('dialog', { name: '删除标签' });
  await expect(deletion.locator('[data-toolbar-panel]')).toBeVisible();
  await deletion.getByRole('button', { name: '删除标签' }).click();
  await expect(page).toHaveURL('/settings/tags');
  await expect(page.getByRole('link', { name: /新旅行/ })).toHaveCount(0);
});

test('gallery keeps tag filters local and ignores legacy tag links', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const fixture = await mockApi(page, 3);
  fixture.setPhotoTags('p0000001', ['tag00001']);
  fixture.setPhotoTags('p0000002', ['tag00002']);
  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片', exact: true });
  await filters.getByRole('button', { name: '旅行', exact: true }).click();
  await filters.getByRole('button', { name: '风景', exact: true }).click();

  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos).toHaveCount(2);
  await expect(page).toHaveURL('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page).toHaveURL('/photos?photo=p0000001');
  await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/photos');
  await expect(photos).toHaveCount(2);
  await page.goto('/photos?tags=Renamed');
  await expect(photos).toHaveCount(3);
});

test('tag details use stable IDs and missing IDs never show the full gallery', async ({ page }) => {
  const fixture = await mockApi(page, 1);
  fixture.addTag('tag00003', 'Travel, Places \\ 2026');
  fixture.setPhotoTags('p0000001', ['tag00003']);
  await page.goto('/settings/tags');
  await page.getByRole('link', { name: /Travel, Places/ }).click();
  await expect(page).toHaveURL('/tags/tag00003');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);

  await page.goto('/tags/tag99999');
  await expect(page.getByText('此标签不存在。')).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(0);
});

for (const [width, theme, material] of [
  [1280, 'light', 'glass'],
  [320, 'dark', 'solid'],
] as const) {
  test(`photo attributes: compact managed tags keep long names and actions reachable at ${width}px`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: width === 320 ? 'reduce' : 'no-preference' });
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
    await mockApi(page);
    const tags = [
      { tagId: 'tag00001', name: '旅行', photosCount: 12 },
      { tagId: 'tag00002', name: '风景', photosCount: 0 },
      { tagId: 'tag00003', name: 'W'.repeat(64), photosCount: 12345 },
    ];
    await page.route('**/api/v1/tags?**', (route) =>
      route.fulfill({ json: { tags, total: tags.length, take: 50, skip: 0 } }),
    );
    await page.goto('/settings/tags');
    const settings = page.getByRole('region', { name: '标签管理' });
    const chips = settings.locator('li');
    await expect(chips).toHaveCount(3);
    await expect(chips.first()).toContainText('12 张照片');
    const heading = settings.getByRole('heading', { name: '标签管理', exact: true });
    const listBounds = (await settings.getByRole('list').boundingBox())!;
    const chipPositions = () =>
      settings.evaluate((region) =>
        Array.from(region.querySelectorAll('li'), (element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
    const restingPositions = await chipPositions();
    if (width === 1280) {
      expect(restingPositions[0].y).toBe(restingPositions[1].y);
      expect(restingPositions[0].width).toBeLessThan(140);
    }
    for (const tag of tags) {
      const chip = chips.filter({ has: page.getByText(tag.name, { exact: true }) });
      const link = chip.getByRole('link');
      const actions = chip.locator('[data-tag-actions]');
      const edit = chip.getByRole('button', { name: `重命名标签「${tag.name}」`, exact: true });
      const remove = chip.getByRole('button', { name: `删除标签「${tag.name}」`, exact: true });
      if (width === 1280) {
        await expect(actions).toHaveCSS('opacity', '0');
        await link.hover();
      }
      await expect(actions).toHaveCSS('opacity', '1');
      await expect(actions).toHaveCSS('width', width === 1280 ? '56px' : '80px');
      await expect(edit).toBeInViewport({ ratio: 1 });
      await expect(remove).toBeInViewport({ ratio: 1 });
      const linkBounds = (await link.boundingBox())!;
      const editBounds = (await edit.boundingBox())!;
      const removeBounds = (await remove.boundingBox())!;
      expect(editBounds.x).toBeGreaterThanOrEqual(linkBounds.x + linkBounds.width);
      expect(removeBounds.x).toBeGreaterThanOrEqual(editBounds.x + editBounds.width);
      expect(removeBounds.x + removeBounds.width).toBeLessThanOrEqual(
        listBounds.x + listBounds.width,
      );
      if (width === 1280) {
        await remove.hover();
        await expect(actions).toHaveCSS('opacity', '1');
        const positions = await chipPositions();
        for (let index = 0; index < positions.length; index++) {
          for (const other of positions.slice(index + 1)) {
            const current = positions[index];
            expect(
              current.x + current.width <= other.x ||
                other.x + other.width <= current.x ||
                current.y + current.height <= other.y ||
                other.y + other.height <= current.y,
            ).toBe(true);
          }
        }
        await heading.hover();
        await expect(actions).toHaveCSS('opacity', '0');
        await expect(actions).toHaveCSS('width', '0px');
      } else {
        for (const bounds of [editBounds, removeBounds]) {
          expect(bounds.width).toBeGreaterThanOrEqual(36);
          expect(bounds.height).toBeGreaterThanOrEqual(36);
        }
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );

    if (width === 320) return;
    const chip = chips.first();
    const actions = chip.locator('[data-tag-actions]');
    const edit = chip.getByRole('button', { name: '重命名标签「旅行」', exact: true });
    const remove = chip.getByRole('button', { name: '删除标签「旅行」', exact: true });
    const trigger = chip.getByRole('link');
    await trigger.hover();
    await expect(actions).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expect(actions).toHaveCSS('opacity', '0');
    await expect(actions).toHaveCSS('width', '0px');
    await heading.hover();
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // Tab from the document can open the search combobox and hide the tag list.
    await page.keyboard.press('ArrowRight');
    await trigger.focus();
    await expect(actions).toHaveCSS('opacity', '1');
    await expect(actions).toHaveCSS('transition-duration', '0s');
    const tab = tabKey(browserName);
    await page.keyboard.press(tab);
    await expect(edit).toBeFocused();
    await page.keyboard.press(tab);
    await expect(remove).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(actions).toHaveCSS('opacity', '0');
    await expect(actions).toHaveCSS('width', '0px');
    await expect(trigger).toBeFocused();
    await page.keyboard.press(tab);
    await expect(edit).toBeFocused();
    await page.keyboard.press('Enter');
    const rename = page.getByRole('dialog', { name: '重命名标签', exact: true });
    await rename.getByRole('button', { name: '取消', exact: true }).click();
    await expect(rename).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

test('tag actions stay open when expansion wraps a row-end tag', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/settings/tags');
  const list = page.getByRole('region', { name: '标签管理' }).getByRole('list');
  const chips = list.getByRole('listitem');
  await expect(chips).toHaveCount(2);
  await list.evaluate((element) => {
    const items = Array.from(element.children);
    element.style.width = `${items.reduce((sum, item) => sum + item.getBoundingClientRect().width, 0) + 16}px`;
  });
  const actions = chips.last().locator('[data-tag-actions]');
  await chips.last().getByRole('link').hover();
  await expect(actions).toHaveCSS('width', '56px');
  const top = (await chips.first().boundingBox())!;
  const wrapped = (await chips.last().boundingBox())!;
  expect(wrapped.y).toBeGreaterThanOrEqual(top.y + top.height);
  await chips.last().getByRole('button', { name: '重命名标签「风景」' }).hover();
  await expect(actions).toHaveCSS('opacity', '1');
});

test.describe('touch tag management', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 800 } });

  test('keeps both actions and the photo link directly tappable', async ({ page }) => {
    const fixture = await mockApi(page);
    fixture.setPhotoTags('p0000001', ['tag00001']);
    await page.goto('/settings/tags');
    const tag = page.getByRole('listitem').filter({ hasText: '旅行' });
    const edit = tag.getByRole('button', { name: '重命名标签「旅行」', exact: true });
    const remove = tag.getByRole('button', { name: '删除标签「旅行」', exact: true });
    await expect(edit).toBeVisible();
    await expect(remove).toBeVisible();
    await edit.tap();
    const rename = page.getByRole('dialog', { name: '重命名标签', exact: true });
    await rename.getByRole('button', { name: '取消', exact: true }).tap();
    await expect(rename).toHaveCount(0);
    await remove.tap();
    const deletion = page.getByRole('dialog', { name: '删除标签', exact: true });
    await deletion.getByRole('button', { name: '取消', exact: true }).tap();
    await expect(deletion).toHaveCount(0);
    await tag.getByRole('link').tap();
    await expect(page).toHaveURL('/tags/tag00001');
    await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  });
});

test('bulk tag chips preserve selection order independently of candidate and lookup order', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  for (const id of ['p0000001', 'p0000002']) {
    await page.getByRole('button', { name: `照片 ${id}`, exact: true }).focus();
    await page.keyboard.press('Space');
  }
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '编辑标签', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑标签', exact: true });
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  const search = dialog.getByPlaceholder('搜索标签');
  const chips = dialog.locator('[data-slot="badge"] > [data-tag-label]');
  await search.click();
  await search.fill('风');
  await available.getByRole('option', { name: '风景', exact: true }).click();
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await search.click();
  await available.getByRole('option', { name: '旅行', exact: true }).click();
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(chips).toHaveText(['风景', '旅行']);
  await dialog.locator('[data-slot="badge"]').filter({ hasText: '风景' }).hover();
  await dialog.getByRole('button', { name: '移除标签「风景」', exact: true }).click();
  await expect(chips).toHaveText(['旅行']);
  await search.click();
  await available.getByRole('option', { name: '风景', exact: true }).click();
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(chips).toHaveText(['旅行', '风景']);
  await search.fill('新标签');
  await available.getByRole('option', { name: '创建并选择「新标签」', exact: true }).click();
  await expect(available).toHaveCount(0);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(chips).toHaveText(['旅行', '风景', '新标签']);
});

test('tag recommendations cap empty searches at five, replenish selections, and keep full search and filters', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  const tags = Array.from({ length: 58 }, (_, index) => ({
    tagId: `tag${String(index + 1).padStart(5, '0')}`,
    name: index === 0 ? '旅行' : index === 1 ? '风景' : `标签 ${index + 1}`,
    photosCount: 580 - index * 10,
  }));
  const requests: { take: number; skip: number; excluded: string[]; search: string }[] = [];
  await page.route('**/api/v1/tags?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const search = params.get('search') ?? '';
    const excluded = params.getAll('excludeTagIds');
    const ids = params.getAll('tagIds');
    const take = Number(params.get('take'));
    const skip = Number(params.get('skip'));
    requests.push({ take, skip, excluded, search });
    const matches = tags.filter(
      (tag) =>
        tag.name.includes(search) &&
        !excluded.includes(tag.tagId) &&
        (!ids.length || ids.includes(tag.tagId)),
    );
    return route.fulfill({
      json: { tags: matches.slice(skip, skip + take), total: matches.length, take, skip },
    });
  });

  await page.goto('/settings/tags');
  const settings = page.getByRole('region', { name: '标签管理' });
  await expect(settings.locator('li').first()).toBeVisible();
  await settings.locator('li').last().scrollIntoViewIfNeeded();
  await expect(settings.locator('li')).toHaveCount(58);
  const search = settings.getByPlaceholder('搜索标签');
  const available = page.getByRole('listbox', { name: '可用标签', exact: true });
  const expectFullSearch = async () => {
    await expect(available.getByRole('option', { name: '标签 3', exact: true })).toBeVisible();
    const sentinel = available.locator('[data-slot="infinite-scroll"]');
    if (await sentinel.count()) await sentinel.scrollIntoViewIfNeeded();
    await expect(available.getByRole('option', { name: /^标签 / })).toHaveText(
      tags.slice(2).map((tag) => tag.name),
    );
  };
  await search.focus();
  await expect(available.getByRole('option')).toHaveText(tags.slice(0, 5).map((tag) => tag.name));
  await expect(available.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  await search.fill('标签');
  await expectFullSearch();

  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  const details = page.locator('[data-slot="photo-attributes"]');
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  await expect(available.getByRole('option')).toHaveText(tags.slice(0, 5).map((tag) => tag.name));
  await available.getByRole('option', { name: '旅行', exact: true }).click();
  await expect(details.getByRole('button', { name: '移除标签「旅行」', exact: true })).toHaveCount(
    1,
  );
  await expect(available).toHaveCount(0);
  await details.getByRole('combobox', { name: '搜索标签' }).click();
  await expect(available.getByRole('option')).toHaveText(tags.slice(1, 6).map((tag) => tag.name));
  await expect(available.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  expect(requests).toContainEqual({ take: 5, skip: 0, excluded: ['tag00001'], search: '' });
  expect(
    requests.filter((request) => request.take === 5).every((request) => request.skip === 0),
  ).toBe(true);
  await details.getByPlaceholder('搜索标签').fill('标签');
  await expectFullSearch();
  expect(requests).toContainEqual({ take: 50, skip: 50, excluded: [], search: '标签' });

  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.getByRole('complementary', { name: '筛选照片', exact: true });
  await expect(filters.getByRole('combobox', { name: '搜索标签' })).toHaveCount(0);
  await expect(
    filters.getByRole('toolbar', { name: '标签', exact: true }).getByRole('button').first(),
  ).toBeVisible();
  await filters
    .getByRole('toolbar', { name: '标签', exact: true })
    .getByRole('button')
    .last()
    .scrollIntoViewIfNeeded();
  await expect(
    filters.getByRole('toolbar', { name: '标签', exact: true }).getByRole('button'),
  ).toHaveText(tags.map((tag) => tag.name));
});
