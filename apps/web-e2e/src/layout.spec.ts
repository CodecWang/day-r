import { expect, test, type Locator } from '@playwright/test';

import { tabKey } from './support/helpers';
import { mockApi, photo } from './support/mock-api';

test('keyboard focus paints inside the photo without selecting or resizing it', async ({
  page,
  browserName,
}) => {
  await mockApi(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos');
  const tile = page.locator('[data-photo-id="p0000001"]');
  const photo = tile.getByRole('button', { name: '照片 p0000001', exact: true });
  const select = tile.getByRole('button', { name: '选择 p0000001', exact: true });
  await expect(tile.locator('img').first()).toBeVisible();
  const bounds = await tile.boundingBox();
  const before = await tile.screenshot({ animations: 'disabled' });
  await select.focus();
  await page.keyboard.press(`Shift+${tabKey(browserName)}`);
  await expect(photo).toBeFocused();
  await expect(select).toHaveAttribute('aria-pressed', 'false');
  expect(await tile.boundingBox()).toEqual(bounds);
  expect(before.equals(await tile.screenshot({ animations: 'disabled' }))).toBe(false);
});

function dateInset(section: Locator) {
  return section.evaluate((node) => {
    const date = node.querySelector('[data-slot="group-indicator"]')!.nextElementSibling!;
    return date.getBoundingClientRect().left - node.getBoundingClientRect().left;
  });
}

for (const arrangement of ['rows', 'columns', 'masonry', 'grid', 'square']) {
  test(`brackets resize thumbnails around the focused photo in ${arrangement}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1000, height: 500 });
    await mockApi(page, 20, [1, 1.5, 0.8]);
    await page.addInitScript((arrangement) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { arrangement, photoSize: 220 }, version: 0 }),
      );
    }, arrangement);
    await page.goto('/photos');
    await page.locator('[data-photo-id="p0000010"]').evaluate((node) => node.scrollIntoView());
    await expect(page.locator('[data-photo-id]')).toHaveCount(20);
    const tile = page.locator('[data-photo-id="p0000008"] [data-photo-action]');
    await tile.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await tile.focus();
    const top = (await tile.boundingBox())!.y;
    const size = () =>
      page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem('day-r-preferences')!);
        return [saved.state.arrangement, saved.state.photoSize];
      });
    await page.keyboard.press(']');
    await expect.poll(size).toEqual([arrangement, 240]);
    await expect(tile).toBeFocused();
    await expect.poll(async () => (await tile.boundingBox())!.y).toBeCloseTo(top, 0);
    await page.keyboard.press('[');
    await expect.poll(size).toEqual([arrangement, 220]);
    await expect(tile).toBeFocused();
    await expect.poll(async () => (await tile.boundingBox())!.y).toBeCloseTo(top, 0);
  });

  test(`thumbnail arrows follow visual neighbors without wrapping in ${arrangement}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 800 });
    await mockApi(page, 16, [1]);
    await page.addInitScript((arrangement) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { arrangement, photoSize: 220 }, version: 0 }),
      );
    }, arrangement);
    await page.goto('/photos');
    const tiles = page.locator('[data-photo-id]');
    await expect(tiles).toHaveCount(16);
    const positions = await tiles.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { x, y } = node.getBoundingClientRect();
        return { x, y, id: node.getAttribute('data-photo-id') };
      }),
    );
    const topRow = positions.filter(({ y }) => y === positions[0].y).sort((a, b) => a.x - b.x);
    const firstColumn = positions.filter(({ x }) => x === positions[0].x).sort((a, b) => a.y - b.y);
    const action = ({ id }: (typeof positions)[number]) =>
      page.locator(`[data-photo-id="${id}"] [data-photo-action]`);
    const first = action(topRow[0]);
    await first.press('ArrowRight');
    await expect(action(topRow[1])).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(first).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(action(firstColumn[1])).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(action(firstColumn[1])).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(first).toBeFocused();
    const edge = action(topRow.at(-1)!);
    await edge.press('ArrowRight');
    await expect(edge).toBeFocused();
    await expect(page.locator('[data-photo-action][aria-pressed]')).toHaveCount(0);
    if (arrangement === 'columns') {
      await first.press('Shift+ArrowRight');
      await expect(action(topRow[1])).toBeFocused();
      await expect(page.locator('[data-photo-action][aria-pressed="true"]')).toHaveCount(5);
    }
  });

  test(`sparse date groups share a row and select independently in ${arrangement}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page, 10);
    await page.addInitScript((arrangement) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { arrangement, timeline: 'month', photoSize: 220 },
          version: 0,
        }),
      );
    }, arrangement);
    await page.route('**/api/v1/photos?**', (route) =>
      route.fulfill({
        json: {
          skip: 0,
          take: 10,
          total: 10,
          groups: [
            { title: '2026-01', photos: Array.from({ length: 7 }, (_, i) => photo(i + 1, 1.5)) },
            { title: '2012-12', photos: [photo(8, 0.8)] },
            { title: '2010-05', photos: [photo(9, 0.44)] },
            { title: '2009-03', photos: [photo(10, 1.2)] },
          ],
        },
      }),
    );
    await page.goto('/photos');
    const groups = page.locator('[data-photo-group]');
    const tiles = page.locator('[data-photo-id]');
    await expect(tiles).toHaveCount(10);
    const [full, first, second, third] = await groups.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().toJSON()),
    );
    expect(first.top).toBeGreaterThanOrEqual(full.bottom - 1);
    expect(second.top).toBe(first.top);
    expect(third.top).toBe(first.top);
    expect(second.left).toBeGreaterThan(first.right);
    await expect.poll(() => dateInset(groups.nth(1))).toBeCloseTo(16, 0);
    await expect.poll(() => dateInset(groups.nth(2))).toBeCloseTo(0, 0);
    await page.setViewportSize({ width: 640, height: 800 });
    await groups.nth(3).getByRole('heading').scrollIntoViewIfNeeded();
    await expect.poll(() => dateInset(groups.nth(3))).toBeCloseTo(16, 0);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(() => dateInset(groups.nth(3))).toBeCloseTo(0, 0);
    const groupPhoto = (index: number) => groups.nth(index).locator('[data-photo-action]');
    await groupPhoto(1).press('ArrowRight');
    await expect(groupPhoto(2)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(groupPhoto(1)).toBeFocused();
    const portrait = (await tiles.nth(7).boundingBox())!;
    if (arrangement === 'rows') {
      expect(portrait.height).toBeCloseTo(220, 0);
      expect(portrait.width / portrait.height).toBeCloseTo(0.8, 2);
    } else expect(portrait.width).toBeCloseTo(220, 0);
    await groups.nth(1).getByRole('checkbox').click();
    await expect(groups.nth(1).getByRole('checkbox')).toBeChecked();
    const nextGroup = groups.nth(2);
    const indicator = nextGroup.locator('[data-slot="group-indicator"]');
    await expect(indicator).toHaveCSS('opacity', '1');
    const tileIndicator = nextGroup.locator('[data-slot="photo-selection-indicator"]');
    expect((await indicator.boundingBox())!.x).toBeCloseTo(
      (await tileIndicator.boundingBox())!.x,
      0,
    );
    await expect(groups.nth(2).getByRole('checkbox')).not.toBeChecked();
    await page.setViewportSize({ width: 320, height: 720 });
    await expect
      .poll(async () => (await groups.nth(2).boundingBox())!.y)
      .toBeGreaterThan((await groups.nth(1).boundingBox())!.y);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);
  });
}

test('thumbnail size shortcuts clamp at the slider bounds and persist across reloads', async ({
  page,
}) => {
  await mockApi(page, 8);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-action]').first()).toBeVisible();
  for (let i = 0; i < 7; i++) await page.keyboard.press('[');
  await page.keyboard.press('l');
  const size = page.getByRole('slider', { name: '照片大小' });
  await expect(size).toHaveAttribute('aria-valuenow', '100');
  await size.press('End');
  await page.keyboard.press('Escape');
  await expect(size).toHaveCount(0);
  await page.keyboard.press(']');
  await page.keyboard.press('[');
  await page.reload();
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  await expect(size).toHaveAttribute('aria-valuenow', '580');
});

test('uneven masonry chooses the closest photo in the adjacent column', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await mockApi(page, 16, [0.55, 2, 1, 1.5, 1, 2]);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { arrangement: 'masonry', photoSize: 220 }, version: 0 }),
    );
  });
  await page.goto('/photos');
  const first = page.locator('[data-photo-id="p0000001"] [data-photo-action]');
  await first.press('ArrowRight');
  await expect(page.locator('[data-photo-id="p0000005"] [data-photo-action]')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.locator('[data-photo-id="p0000016"] [data-photo-action]')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(first).toBeFocused();
});

test('date headings stay aligned from the first frame after navigating to Photos', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      json: {
        total: 2,
        skip: 0,
        take: 10,
        groups: [
          { title: '2026-01', photos: [photo(1)] },
          { title: '2025-12', photos: [photo(2)] },
        ],
      },
    }),
  );
  await page.goto('/albums');
  const photos = page.getByRole('link', { name: '照片', exact: true });
  await expect(photos).toBeVisible();
  const frames = page.evaluate(async () => {
    const offsets: number[][] = [];
    const deadline = performance.now() + 5000;
    while (offsets.length < 20 && performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      const headings = document.querySelectorAll('[data-photo-group] h2');
      if (headings.length !== 2) continue;
      offsets.push(
        Array.from(headings, (heading) => {
          const title = heading.querySelector('[data-slot="group-indicator"]')!.nextElementSibling!;
          return title.getBoundingClientRect().left - heading.getBoundingClientRect().left;
        }),
      );
    }
    return offsets;
  });
  await photos.click();
  expect(await frames).toEqual(Array.from({ length: 20 }, () => [16, 0]));
});

test('offscreen dates align when scrolled into a rewrapped gallery', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await mockApi(page);
  const groups = Array.from({ length: 60 }, (_, index) => ({
    title: String(2026 - index),
    photos: [photo(index + 1, 1)],
  }));
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({ json: { total: 60, skip: 0, take: 60, groups } }),
  );
  await page.goto('/photos');
  const sections = page.locator('[data-photo-group]');
  const inset = (index: number) => dateInset(sections.nth(index));
  await expect.poll(() => inset(1)).toBeCloseTo(0, 0);
  await sections.last().scrollIntoViewIfNeeded();
  await expect.poll(() => inset(55)).toBeCloseTo(16, 0);
  await expect.poll(() => inset(56)).toBeCloseTo(0, 0);
  await page.setViewportSize({ width: 800, height: 600 });
  await sections.last().scrollIntoViewIfNeeded();
  await expect.poll(() => inset(55)).toBeCloseTo(0, 0);
  await expect.poll(() => inset(57)).toBeCloseTo(16, 0);
  await sections.first().scrollIntoViewIfNeeded();
  await expect.poll(() => inset(3)).toBeCloseTo(16, 0);
  await expect.poll(() => inset(5)).toBeCloseTo(0, 0);
});

test('selection insets landscape and portrait previews without moving tiles or controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 3, [1.5, 0.75, 0.4]);
  await page.goto('/photos');
  const tiles = page.locator('[data-photo-id]');
  await expect(tiles).toHaveCount(3);
  for (const tile of await tiles.all()) {
    const image = tile.getByRole('img');
    await expect(image).toHaveCSS('opacity', '1');
    const original = (await tile.boundingBox())!;
    const indicator = tile.locator('[data-slot="photo-selection-indicator"]');
    const position = await indicator.boundingBox();
    await tile.getByRole('button', { name: /^选择 p/ }).click();
    const inset = Math.min(12, Math.min(original.width, original.height) * 0.1);
    await expect
      .poll(() =>
        image.evaluate((img) => {
          const preview = img.parentElement!;
          const tile = preview.parentElement!.getBoundingClientRect();
          const rect = preview.getBoundingClientRect();
          const clip = getComputedStyle(preview).clipPath.match(/inset\(([\d.]+)px ([\d.]+)px/);
          if (!clip) return [];
          const scale = rect.width / tile.width;
          return [
            rect.left - tile.left + Number(clip[2]) * scale,
            rect.top - tile.top + Number(clip[1]) * scale,
          ].map(Math.round);
        }),
      )
      .toEqual([Math.round(inset), Math.round(inset)]);
    expect(await tile.boundingBox()).toEqual(original);
    expect(await indicator.boundingBox()).toEqual(position);
    await expect(tile).toHaveCSS('border-radius', '0px');
    await expect
      .poll(() =>
        image.evaluate((img) => {
          const preview = img.parentElement!;
          const style = getComputedStyle(preview);
          const radius = style.clipPath.match(/round ([\d.]+)px/);
          return Number(radius?.[1]) * Number(style.scale);
        }),
      )
      .toBeCloseTo(6, 1);
  }
});

test('preserves image ratios, customizes layout, and persists presentation preferences', async ({
  page,
}) => {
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
  await page.keyboard.press('Escape');
  const square = await tiles.first().boundingBox();
  expect(square).not.toBeNull();
  expect(square!.width / square!.height).toBeCloseTo(1, 2);
  await expect(tiles.first()).toHaveCSS('border-radius', '48px');
  await expect(dialog).toHaveCount(0);
  const select = tiles.first().getByRole('button', { name: '选择 p0000001', exact: true });
  const indicator = select.locator('[data-slot="photo-selection-indicator"]');
  await tiles.first().hover();
  await expect(select).toHaveCSS('opacity', '1');
  // Hit the outer arc of the circle, not its center which survived partial clipping.
  await indicator.click({ position: { x: 3, y: 3 } });
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  const preview = tiles.first().getByRole('img').locator('..');
  await expect
    .poll(async () => (await preview.boundingBox())!.width)
    .toBeCloseTo(square!.width - 24, 0);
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
  await expect(select).toHaveCSS('top', '0px');
  await expect(select).toHaveCSS('left', '0px');
  const tileBounds = (await tiles.first().boundingBox())!;
  const indicatorBounds = (await indicator.boundingBox())!;
  expect(indicatorBounds.x - tileBounds.x).toBeCloseTo(8, 0);
  expect(indicatorBounds.y - tileBounds.y).toBeCloseTo(8, 0);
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
  }) => {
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
