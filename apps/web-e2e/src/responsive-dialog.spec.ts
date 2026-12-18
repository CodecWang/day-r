import { expect, test } from '@playwright/test';

import { tabKey } from './support/helpers';
import { mockApi } from './support/mock-api';

test.use({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });

test('tag actions wrap in source order only when the labels no longer fit', async ({
  page,
  browserName,
}) => {
  const fixture = await mockApi(page);
  const name = 'a'.repeat(64);
  fixture.addTag('tag00003', name);
  await page.goto('/settings/tags');
  await page.getByRole('button', { name: `删除标签「${name}」` }).click();
  const dialog = page.getByRole('dialog', { name: '删除标签' });
  const cancel = dialog.getByRole('button', { name: '取消' });
  const remove = dialog.getByRole('button', { name: '删除标签' });
  await expect(cancel).toBeFocused();
  expect((await cancel.boundingBox())!.y).toEqual((await remove.boundingBox())!.y);

  // Change the intrinsic label widths without changing the viewport breakpoint.
  await page.addStyleTag({ content: '[data-slot="dialog-footer"] button { font-size: 3rem }' });
  await expect
    .poll(async () => (await remove.boundingBox())!.y - (await cancel.boundingBox())!.y)
    .toBeGreaterThan(0);
  const body = dialog.locator('[data-slot="toolbar-panel-body"]');
  expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press(tabKey(browserName));
  await expect(remove).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('a panned keyboard viewport keeps the tag editor and its actions reachable', async ({
  page,
  browserName,
}) => {
  await mockApi(page);
  await page.goto('/settings/tags');
  await page.getByRole('button', { name: '重命名标签「旅行」' }).click();
  const dialog = page.getByRole('dialog', { name: '重命名标签' });
  const input = dialog.getByRole('textbox');
  await input.fill('假期');
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, { height: { value: 200 }, offsetTop: { value: 40 } });
    viewport.dispatchEvent(new Event('resize'));
  });
  const bounds = (await dialog.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(40);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(240);
  await expect(input).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused();
  await page.keyboard.press(tabKey(browserName));
  const save = dialog.getByRole('button', { name: '保存' });
  await expect(save).toBeFocused();
  await expect(save).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('link', { name: /假期/ })).toBeFocused();
});
