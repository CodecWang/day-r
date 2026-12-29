import { expect, test, type Page } from '@playwright/test';

import { singleDensityTest, touchTest } from './support/fixtures';
import {
  enterTouchSelection,
  installMotionClock,
  loadAllPhotoPages,
  sampleMotion,
} from './support/helpers';
import { mockApi, photo } from './support/mock-api';

async function sampleViewer(page: Page, action: () => Promise<unknown>) {
  const sample = () =>
    page.evaluate(async () => {
      const frames: {
        id: string;
        x: number;
        y: number;
        width: number;
        height: number;
        layerWidth: number;
        clip: string;
        opacity: number;
        layers: number;
      }[] = [];
      const start = performance.now();
      while (performance.now() - start < 750) {
        const layers = document.querySelectorAll('[data-viewer-image]');
        const layer = layers.item(layers.length - 1);
        const image = layer?.querySelector('img');
        if (image) {
          const bounds = image.getBoundingClientRect();
          frames.push({
            id: layer.getAttribute('data-viewer-image') ?? '',
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
            layerWidth: layer.clientWidth,
            clip: getComputedStyle(layer).clipPath,
            opacity: Number(getComputedStyle(layer).opacity),
            layers: layers.length,
          });
        }
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
      return frames;
    });
  return sampleMotion(page, sample, action);
}

touchTest(
  'selection preview returns to the displayed tile rather than the opening tile',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMotionClock(page);
    await mockApi(page, 4);
    await page.addInitScript(() =>
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { arrangement: 'square' }, version: 0 }),
      ),
    );
    await page.goto('/photos');
    await enterTouchSelection(page);
    await page.getByRole('button', { name: '选择 p0000001' }).tap();
    await page.getByRole('button', { name: '预览照片 p0000001' }).tap();
    await page.getByRole('button', { name: '下一张' }).tap();
    await expect(page.locator('[data-viewer-image="p0000002"]')).toBeVisible();
    await expect(page.locator('[data-viewer-image]')).toHaveCount(1);
    const target = page.locator('[data-photo-id="p0000002"]');
    const tile = (await target.boundingBox())!;
    const frames = await sampleViewer(page, () => page.goBack());
    const last = frames.at(-1)!;
    expect(last.opacity).toBe(1);
    expect(Math.abs(last.x + last.width / 2 - tile.x - tile.width / 2)).toBeLessThan(3);
    expect(Math.abs(last.y + last.height / 2 - tile.y - tile.height / 2)).toBeLessThan(3);
    await expect(target).toHaveCSS('opacity', '1');
  },
);

singleDensityTest(
  'prepositions the next page and returns to a cold thumbnail without waiting for it',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installMotionClock(page);
    await mockApi(page, 30);
    await page.addInitScript(() =>
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { arrangement: 'square' }, version: 0 }),
      ),
    );
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/photos/p0000014/thumbnails?type=md*', async (route) => {
      await gate;
      await route.fallback();
    });
    try {
      await page.goto('/photos');
      await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeFocused();
      for (let index = 2; index <= 14; index++) {
        await page.keyboard.press('ArrowRight');
        await expect(page.locator(`[data-viewer-image="${photo(index).photoId}"]`)).toBeAttached();
        if (index === 7) await expect(page.locator('[data-photo-id="p0000011"]')).toBeAttached();
      }
      const target = page.locator('[data-photo-id="p0000014"]');
      await expect(target).toBeInViewport({ ratio: 1 });
      await expect(target.locator('img')).toHaveCount(0);
      const frames = await sampleViewer(page, () => page.keyboard.press('Escape'));
      await expect(dialog).toHaveCount(0);
      const tile = (await target.boundingBox())!;
      const last = frames.at(-1)!;
      expect(last.opacity).toBe(1);
      expect(Math.abs(last.y + last.height / 2 - tile.y - tile.height / 2)).toBeLessThan(3);
      await expect(target.locator('img')).toHaveAttribute('src', /type=lg/);
      await expect(target.locator('img')).toHaveCSS('opacity', '1');
      release();
      await expect(target.locator('img')).toHaveAttribute('src', /type=md/);
    } finally {
      release();
    }
  },
);

test.describe('mobile viewer return', () => {
  test.skip(({ browserName }) => browserName === 'firefox', 'Mobile emulation is not supported');
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 700 } });
  test('keeps a newly loaded tile in view across late scroll restoration', async ({ page }) => {
    await mockApi(page, 30);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).tap();
    const dialog = page.getByRole('dialog');
    for (let index = 2; index <= 14; index++) {
      await dialog.getByRole('button', { name: '下一张', exact: true }).tap();
      await expect(page.locator(`[data-viewer-image="${photo(index).photoId}"]`)).toBeVisible();
    }
    const tile = page.locator('[data-photo-id="p0000014"]');
    await expect(tile).toBeInViewport({ ratio: 0.95 });
    const image = page.locator('[data-viewer-image="p0000014"]');
    await expect(image).toHaveAttribute('data-fitted', 'true');
    await dialog.getByRole('button', { name: '返回', exact: true }).tap();
    await expect(image).toHaveAttribute('data-fitted', 'false');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(dialog).toHaveCount(0);
    await expect(tile).toBeInViewport({ ratio: 0.95 });
  });
});

for (const timing of ['during', 'after']) {
  test(`a page finishing ${timing} exit cannot move the returning photo out of view`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() =>
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { arrangement: 'columns' }, version: 0 }),
      ),
    );
    await mockApi(page, 45, [0.65, 1.4, 0.8, 1.65, 2.2, 0.6, 1.3, 1.8, 0.65, 0.75]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const requests: number[] = [];
    await page.route('**/api/v1/photos?**', async (route) => {
      const skip = Number(new URL(route.request().url()).searchParams.get('skip'));
      if (skip > 0) requests.push(skip);
      if (skip === 20) await gate;
      await route.fallback();
    });
    try {
      await page.goto('/photos?photo=p0000010');
      await expect(page.locator('[data-viewer-image="p0000010"]')).toBeVisible();
      for (let index = 11; index <= 20; index++) {
        await page.keyboard.press('ArrowRight');
        await expect(page.locator(`[data-viewer-image="${photo(index).photoId}"]`)).toBeAttached();
      }
      const tile = page.locator('[data-photo-id="p0000020"]');
      await expect(tile).toBeInViewport({ ratio: 0.95 });
      await expect.poll(() => requests).toEqual([10, 20]);
      const image = page.locator('[data-viewer-image="p0000020"]');
      await page.keyboard.press('Escape');
      await expect(image).toHaveAttribute('data-fitted', 'false');
      if (timing === 'after') await expect(image).toHaveCount(0);
      release();
      await expect(page.locator('[data-photo-id="p0000030"]')).toBeAttached();
      await expect(image).toHaveCount(0);
      await expect(tile).toBeInViewport({ ratio: 0.95 });
      await expect(tile).toHaveCSS('opacity', '1');
      await expect(tile.locator('img')).toHaveCSS('opacity', '1');
      expect(requests).toEqual([10, 20]);
    } finally {
      release();
    }
  });
}

test.describe('panorama transitions', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true });

  test('bounds the animation layer without changing the fitted photo or return target', async ({
    page,
  }) => {
    await installMotionClock(page);
    await mockApi(page, 3, [0.5, 2, 5]);
    await page.goto('/photos');
    const tile = page.locator('[data-photo-id="p0000003"]');
    await tile.locator('img').evaluate((image: HTMLImageElement) => image.decode());
    const origin = (await tile.boundingBox())!;
    const opening = await sampleViewer(page, () =>
      tile.getByRole('button', { name: /^照片 p/ }).tap(),
    );
    const fitted = page.locator('[data-viewer-image][data-fitted="true"]');
    await expect(fitted).toHaveCSS('width', '390px');
    await expect(fitted).toHaveCSS('height', '78px');
    const closing = await sampleViewer(page, () =>
      page.getByRole('button', { name: '返回', exact: true }).tap(),
    );
    for (const frames of [opening, closing]) {
      expect(frames.length).toBeGreaterThan(5);
      expect(Math.max(...frames.map((frame) => frame.layerWidth))).toBeLessThanOrEqual(1000);
      expect(frames.every((frame) => Math.abs(frame.width / frame.height - 5) < 0.01)).toBe(true);
    }
    expect(Math.abs(closing.at(-1)!.y - origin.y)).toBeLessThan(3);
  });
});

for (const width of [1200, 390]) {
  test(`map viewer fades in place with a collapsed photo list at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await installMotionClock(page);
    await mockApi(page, 1);
    await page.route('**/api/v1/map/points', (route) =>
      route.fulfill({
        json: {
          total: 1,
          points: [{ photoId: 'p0000001', lat: 31.2, lng: 121.5, rating: null }],
        },
      }),
    );
    await page.goto('/explore/map');
    const tile = page.locator('aside [data-photo="p0000001"]');
    await tile.locator('img').evaluate((image: HTMLImageElement) => image.decode());
    if (width >= 1024) {
      await page.getByRole('button', { name: /收起照片列表/ }).click();
    } else {
      const handle = page.getByRole('button', { name: /调整照片列表高度/ });
      await handle.press('Enter');
      await handle.press('Enter');
    }
    await expect(tile).toBeHidden();
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const image = page.locator('[data-viewer-image="p0000001"]');
    await expect(image).toHaveAttribute('data-fitted', 'true');
    const closing = await sampleViewer(page, () => page.keyboard.press('Escape'));
    await expect(image).toHaveCount(0);
    await expect(tile).toBeHidden();
    expect(closing.length).toBeGreaterThan(5);
    expect(closing.some(({ opacity }) => opacity > 0 && opacity < 1)).toBe(true);
    expect(
      closing.every(
        ({ x, y, width }) =>
          Math.abs(x - closing[0].x) < 1 &&
          Math.abs(y - closing[0].y) < 1 &&
          Math.abs(width - closing[0].width) < 1,
      ),
    ).toBe(true);
  });
}

singleDensityTest(
  'morphs from a decoded thumbnail, upgrades resolution and closes to the current photo',
  async ({ page }) => {
    await installMotionClock(page);
    await mockApi(page, 12, [2, 0.6, 1.5]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/thumbnails?type=lg*', async (route) => {
      await gate;
      await route.fallback();
    });

    try {
      await page.goto('/photos');
      const source = page.locator('[data-photo-id="p0000001"]');
      await expect
        .poll(() =>
          source
            .locator('img')
            .evaluate(
              (image: HTMLImageElement) =>
                image.complete && image.naturalWidth > 0 && getComputedStyle(image).opacity === '1',
            ),
        )
        .toBe(true);
      const thumbnailWidth = await source
        .locator('img')
        .evaluate((image: HTMLImageElement) => image.naturalWidth);
      const sourceBounds = await source.boundingBox();
      const opening = await sampleViewer(page, () =>
        source.getByRole('button', { name: /^照片 p/ }).click(),
      );
      const dialog = page.getByRole('dialog');
      const frame = dialog.locator('[data-viewer-image="p0000001"]');
      await expect(frame).toHaveAttribute('data-resolution', 'md');
      const full = await frame.locator('img').first().boundingBox();
      expect(sourceBounds).not.toBeNull();
      expect(full).not.toBeNull();
      expect(
        opening.some(({ width }) => width > sourceBounds!.width + 5 && width < full!.width - 5),
      ).toBe(true);
      expect(opening.every(({ width, height }) => Math.abs(width / height - 2) < 0.01)).toBe(true);
      expect(opening[0].width).toBeLessThan(full!.width * 0.7);

      release();
      await expect(frame).toHaveAttribute('data-resolution', 'lg');
      const large = frame.locator('img[src*="type=lg"]');
      await expect
        .poll(() => large.evaluate((image: HTMLImageElement) => image.naturalWidth))
        .toBe(thumbnailWidth * 4);
      const upgraded = await large.boundingBox();
      expect(upgraded!.width).toBeCloseTo(full!.width, 0);
      expect(upgraded!.height).toBeCloseTo(full!.height, 0);

      await page.keyboard.press('ArrowRight');
      const current = dialog.locator('[data-viewer-image="p0000002"]');
      await expect(current).toHaveAttribute('data-resolution', 'lg');
      await expect(dialog.locator('[data-viewer-image]')).toHaveCount(1);
      const destination = page.locator('[data-photo-id="p0000002"]');
      const destinationBounds = await destination.boundingBox();
      const closing = await sampleViewer(page, () =>
        dialog.getByRole('button', { name: '返回', exact: true }).click(),
      );
      await expect(dialog).toHaveCount(0);
      expect(
        closing.some(({ height }) => height > destinationBounds!.height + 5 && height < 650),
      ).toBe(true);
      const last = closing.at(-1)!;
      expect(Math.abs(last.x - destinationBounds!.x)).toBeLessThan(3);
      expect(Math.abs(last.y - destinationBounds!.y)).toBeLessThan(3);
      expect(Math.abs(last.height - destinationBounds!.height)).toBeLessThan(3);
      await expect(destination.getByRole('button', { name: /^照片 p/ })).toBeFocused();
      await expect(destination).not.toHaveClass(/opacity-0/);
    } finally {
      release();
    }
  },
);

test('retains the current image on slow or failed navigation and ignores stale decodes', async ({
  page,
}) => {
  await installMotionClock(page);
  await mockApi(page, 6);
  let releaseNext!: () => void;
  let releaseStale!: () => void;
  const nextGate = new Promise<void>((resolve) => {
    releaseNext = resolve;
  });
  const staleGate = new Promise<void>((resolve) => {
    releaseStale = resolve;
  });
  let fail = true;
  await page.route('**/photos/p0000002/thumbnails?type=lg*', async (route) => {
    await nextGate;
    if (fail) {
      await route.fulfill({ status: 503, body: 'temporarily unavailable' });
    } else {
      await route.fallback();
    }
  });
  await page.route('**/photos/p0000003/thumbnails?type=lg*', async (route) => {
    await staleGate;
    await route.fallback();
  });

  try {
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000002/);
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute(
      'data-viewer-image',
      'p0000001',
    );
    await expect(dialog.getByText('加载中…')).toBeVisible();
    await expect(dialog.getByRole('button', { name: '移入回收站', exact: true })).toBeDisabled();
    releaseNext();
    const error = dialog.getByRole('alert').filter({ hasText: '图片加载失败' });
    await expect(error).toBeVisible();
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute(
      'data-viewer-image',
      'p0000001',
    );
    fail = false;
    await error.getByRole('button', { name: '重试' }).click();
    await expect(dialog.locator('[data-viewer-image="p0000002"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    const samples = await sampleViewer(page, async () => {
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
    });
    await expect(page).toHaveURL(/photo=p0000004/);
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute(
      'data-viewer-image',
      'p0000004',
    );
    expect(Math.max(...samples.map(({ layers }) => layers))).toBeLessThanOrEqual(2);
    releaseStale();
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute(
      'data-viewer-image',
      'p0000004',
    );
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await page.goForward();
    await expect(dialog.locator('[data-viewer-image="p0000004"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.reload();
    await expect(dialog.locator('[data-viewer-image="p0000004"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  } finally {
    releaseNext();
    releaseStale();
  }
});

test('viewer actions wait for the first frame without blocking back navigation', async ({
  page,
}) => {
  await mockApi(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/photos/p0000001/thumbnails?type=lg*', async (route) => {
    await pending;
    await route.fallback();
  });
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const toolbar = viewer.locator('[data-slot="action-toolbar"]');
  try {
    // The intercepted image can block load until the assertions below release it.
    await page.goto('/photos?photo=p0000001', { waitUntil: 'domcontentloaded' });
    await expect(viewer.locator('[data-slot="viewer-loading"]')).toBeVisible();
    await expect(toolbar.getByRole('button', { name: '移入回收站', exact: true })).toBeDisabled();
    await expect(toolbar.locator('button:enabled')).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: '返回' })).toBeEnabled();
    await viewer.press('Delete');
    await expect(page.getByRole('dialog', { name: '移入回收站', exact: true })).toHaveCount(0);
  } finally {
    release();
  }
  await expect(toolbar.getByRole('button', { name: '移入回收站', exact: true })).toBeEnabled();
});

test('handles direct-link decode failures, missing close targets and narrow viewports', async ({
  page,
}) => {
  await mockApi(page);
  const broken = '**/photos/p0000001/thumbnails?type=lg*';
  await page.route(broken, (route) =>
    route.fulfill({ contentType: 'image/jpeg', body: 'not an image' }),
  );
  await page.goto('/photos?photo=p0000001');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert').filter({ hasText: '图片加载失败' })).toBeVisible();
  await expect(dialog.locator('[data-viewer-image]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.unroute(broken);

  await page.getByRole('button', { name: '照片 p0000002', exact: true }).click();
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await dialog.getByRole('button', { name: '移入回收站', exact: true }).click();
  await page
    .getByRole('dialog', { name: '移入回收站', exact: true })
    .getByRole('button', { name: '移入回收站', exact: true })
    .click();
  await expect(dialog.locator('[data-viewer-image="p0000001"]')).toBeVisible();
  await expect(page.locator('[data-photo-id="p0000002"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/photos?photo=p0000001');
  const image = dialog.locator('[data-viewer-image]');
  await expect(image).toHaveAttribute('data-resolution', 'lg');
  await expect
    .poll(async () => {
      const bounds = await image.boundingBox();
      return (
        !!bounds &&
        bounds.x >= -1 &&
        bounds.y >= -1 &&
        bounds.x + bounds.width <= 391 &&
        bounds.y + bounds.height <= 845
      );
    })
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('gallery controls wait for the returning photo before fading back in', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  const tile = page.getByRole('button', { name: '照片 p0000001', exact: true });
  const header = page.locator('[data-slot="page-header"]');
  const dock = page.locator('[data-slot="shell-dock"]');
  const controls = header.locator(':scope > div');
  await expect(controls).toHaveCount(3);
  await tile.click();
  const image = page.locator('[data-viewer-image]');
  await expect(image).toHaveAttribute('data-fitted', 'true');
  await expect(dock).toHaveCSS('opacity', '0');
  await expect(header).toHaveCSS('pointer-events', 'none');
  const returning = header.evaluate(async (header) => {
    const dock = document.querySelector('[data-slot="shell-dock"]')!;
    const controls = [dock, ...Array.from(header.children)];
    const frames = [];
    while (document.querySelector('[data-viewer-image]') && frames.length < 120) {
      frames.push(controls.map((control) => getComputedStyle(control).opacity));
      await new Promise(requestAnimationFrame);
    }
    return frames;
  });
  await page.keyboard.press('Escape');
  const frames = await returning;
  expect(frames.length).toBeGreaterThan(1);
  expect(frames.flat().every((opacity) => opacity === '0')).toBe(true);
  await expect(tile).toBeFocused();
  await expect(dock).toHaveCSS('opacity', '1');
  await expect(header).toHaveCSS('pointer-events', 'auto');
  for (const control of await controls.all()) await expect(control).toHaveCSS('opacity', '1');
});

test('reverses an interrupted close and does not dismiss twice before history updates', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/albums');
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await page.evaluate(() => {
    const viewer = document.querySelector('[role="dialog"]')!;
    viewer.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    viewer.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await expect(page).toHaveURL(/\/photos$/);
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await page.goBack();
  await expect(page).toHaveURL(/\/photos$/);
  await expect(dialog).toHaveCount(1);
  await page.goForward();
  await expect(page).toHaveURL(/photo=p0000001/);
  await expect
    .poll(async () => (await dialog.locator('[data-viewer-image]').boundingBox())?.width ?? 0)
    .toBeGreaterThan(1000);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/photos$/);
  await expect(dialog).toHaveCount(0);
});

test('preserves image proportions in fit and square layouts and handles offscreen and reduced-motion closes', async ({
  page,
}) => {
  await installMotionClock(page);
  await mockApi(page, 60, [2, 0.6, 1]);
  await page.goto('/photos');
  for (const layout of ['适应', '方形']) {
    await page.getByRole('button', { name: '照片布局' }).click();
    const picker = page.getByRole('dialog', { name: '照片布局' });
    await picker.getByRole('button', { name: layout, exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    const source = page.locator('[data-photo-id="p0000002"]');
    await expect
      .poll(() =>
        source
          .locator('img')
          .evaluate(
            (image: HTMLImageElement) =>
              image.complete && image.naturalWidth > 0 && getComputedStyle(image).opacity === '1',
          ),
      )
      .toBe(true);
    if (layout === '方形') await expect(source.locator('img')).toHaveCSS('object-fit', 'cover');
    const samples = await sampleViewer(page, () =>
      source.getByRole('button', { name: /^照片 p/ }).click(),
    );
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
    expect(samples.length).toBeGreaterThan(10);
    expect(samples.every(({ width, height }) => Math.abs(width / height - 0.6) < 0.01)).toBe(true);
    if (layout === '方形') {
      expect(
        samples.some(({ clip }) => Number.parseFloat(clip.slice('inset('.length)) > 1),
        samples.map(({ clip }) => clip).join('; '),
      ).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }

  await loadAllPhotoPages(page, 60);
  const last = page.locator('[data-photo-id="p0000060"]');
  await last.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      last
        .locator('img')
        .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
    )
    .toBe(true);
  await last.getByRole('button', { name: /^照片 p/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const returned = await last.boundingBox();
  expect(returned!.y).toBeGreaterThanOrEqual(0);
  expect(returned!.y + returned!.height).toBeLessThanOrEqual(721);
  await expect(last.getByRole('button', { name: /^照片 p/ })).toBeFocused();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await last.getByRole('button', { name: /^照片 p/ }).click();
  await expect(dialog.locator('[data-viewer-image]')).toHaveAttribute('data-resolution', 'lg');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
