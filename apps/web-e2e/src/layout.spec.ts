import { expect, test } from '@playwright/test';

import { mockApi } from './support/mock-api';

test('preserves image ratios, customizes layout, and persists presentation preferences', async ({
  page,
}, testInfo) => {
  const ratios = [2, 0.75, 1.5, 1];
  await mockApi(page, 16, ratios);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(16);
  const tiles = page.locator('[data-photo-id]');
  for (let index = 0; index < ratios.length; index += 1) {
    const box = await tiles.nth(index).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width / box!.height).toBeCloseTo(ratios[index], 2);
  }
  await page.screenshot({
    path: testInfo.outputPath('gallery-desktop.png'),
    animations: 'disabled',
    fullPage: true,
  });
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: '等高', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByRole('button', { name: '方形', exact: true }).click();
  await dialog.getByRole('slider', { name: '照片大小', exact: true }).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await dialog.getByRole('slider', { name: '间距', exact: true }).focus();
  await page.keyboard.press('End');
  await dialog.getByRole('slider', { name: '圆角', exact: true }).focus();
  await page.keyboard.press('End');
  await expect(dialog.getByRole('slider', { name: '照片大小', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '120',
  );
  await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  await page.screenshot({ path: testInfo.outputPath('layout-panel.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  const square = await tiles.first().boundingBox();
  expect(square).not.toBeNull();
  expect(square!.width / square!.height).toBeCloseTo(1, 2);
  await expect(tiles.first()).toHaveCSS('border-radius', '48px');
  await expect(dialog).toHaveCount(0);
  const select = tiles.first().getByRole('button', { name: '选择 p0000001', exact: true });
  await tiles.first().hover();
  await expect(select).toHaveCSS('opacity', '1');
  // Hit the outer arc of the circle, not its center which survived partial clipping.
  await select.click({ position: { x: 3, y: 3 } });
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  const preview = tiles.first().getByRole('img').locator('..');
  await expect(preview).toHaveCSS('scale', '0.86');
  await expect(preview).toHaveCSS('border-radius', '48px');
  await page.reload();
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '方形', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(dialog.getByRole('slider', { name: '照片大小', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '120',
  );
  await expect(dialog.getByRole('slider', { name: '间距', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '24',
  );
  await dialog.getByRole('button', { name: '重置布局', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '等高', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(select).toHaveCSS('top', '8px');
  await expect(select).toHaveCSS('left', '8px');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('已选择：1', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const [layout, label] of [
  ['columns', '分栏'],
  ['masonry', '瀑布流'],
] as const) {
  test(`renders ${layout} without cropping and preserves responsive layout preferences`, async ({
    page,
  }, testInfo) => {
    const ratios = [2, 0.75, 1.5, 1, 0.6];
    await mockApi(page, 12, ratios);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片布局', exact: true }).click();
    const panel = page.getByRole('dialog');
    await panel.getByRole('button', { name: label, exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    const album = page.locator(`.react-photo-album--${layout}`);
    const tracks = album.locator(':scope > .react-photo-album--track');
    await expect(album.locator('[data-photo-id]')).toHaveCount(12);
    expect(await tracks.count()).toBeGreaterThan(2);
    const geometry = await tracks.evaluateAll((elements) =>
      elements.map((track) => {
        const tiles = [...track.querySelectorAll<HTMLElement>('[data-photo-id]')];
        return {
          width: track.getBoundingClientRect().width,
          bottom: tiles[tiles.length - 1].getBoundingClientRect().bottom,
          photos: tiles.map((tile) => ({
            id: tile.dataset.photoId ?? '',
            width: tile.getBoundingClientRect().width,
            height: tile.getBoundingClientRect().height,
          })),
        };
      }),
    );
    for (const track of geometry) {
      for (const tile of track.photos) {
        const index = Number(tile.id.slice(1)) - 1;
        expect(tile.width / tile.height).toBeCloseTo(ratios[index % ratios.length], 2);
        expect(tile.width).toBeCloseTo(track.width, 0);
      }
    }
    if (layout === 'columns') {
      const bottoms = geometry.map((track) => track.bottom);
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThan(1);
    } else {
      const widths = geometry.map((track) => track.width);
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
      const bottoms = geometry.map((track) => track.bottom);
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeGreaterThan(5);
    }
    await expect(album.getByRole('img').first()).toHaveCSS('opacity', '1');
    await page.screenshot({
      path: testInfo.outputPath(`gallery-${layout}.png`),
      animations: 'disabled',
      fullPage: true,
    });
    await page.getByRole('button', { name: '照片布局', exact: true }).click();
    await panel.getByRole('slider', { name: '照片大小', exact: true }).focus();
    await page.keyboard.press('End');
    await panel.getByRole('slider', { name: '间距', exact: true }).focus();
    await page.keyboard.press('End');
    await expect(tracks).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    const gap = await tracks.first().evaluate((track) => {
      const tiles = track.querySelectorAll('[data-photo-id]');
      return tiles[1].getBoundingClientRect().top - tiles[0].getBoundingClientRect().bottom;
    });
    expect(gap).toBeCloseTo(24, 0);
    await page.reload();
    await page.getByRole('button', { name: '照片布局', exact: true }).click();
    await expect(panel.getByRole('button', { name: label, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(panel.getByRole('slider', { name: '照片大小', exact: true })).toHaveAttribute(
      'aria-valuenow',
      '600',
    );
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
    await expect(tracks).toHaveCount(2);
    const photoButton = page.getByRole('button', { name: '照片 p0000001', exact: true });
    await photoButton.focus();
    await page.keyboard.press('Space');
    await expect(page.getByText('已选择：1', { exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
    await photoButton.click();
    await expect(page).toHaveURL(/photo=p0000001/);
    await expect(page.getByRole('dialog', { name: '照片信息', exact: true })).toBeVisible();
  });
}
