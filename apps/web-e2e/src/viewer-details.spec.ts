import { expect, test } from '@playwright/test';

import { date, mockApi, photo } from './support/mock-api';

test('details truncate a long filename without hiding file metadata', async ({ page }) => {
  await mockApi(page, 1);
  const name = `${'旅行照片_'.repeat(20)}.jpg`;
  await page.route('**/api/v1/photos/p0000001', (route) =>
    route.fulfill({
      json: {
        ...photo(1),
        files: [{ name, directory: null, sourceNumber: null, sourceLabel: null, fullPath: null }],
        rating: null,
        tags: [],
        fileSize: null,
        width: null,
        height: null,
        modifiedTime: date,
        timelineLocal: date.slice(0, 19),
        exif: null,
      },
    }),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  const details = page.locator('[data-slot="photo-details-panel"]');
  const filename = details.getByText(name, { exact: true });
  await expect(filename).toHaveCSS('text-overflow', 'ellipsis');
  await expect(filename).toHaveCSS('white-space', 'nowrap');
  expect(await filename.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await expect(details.getByText('预览尺寸')).toBeVisible();
  await expect(details.getByText('文件修改时间', { exact: true })).toBeVisible();
});

test('distinguishes a GPS estimate from a recorded capture time', async ({ page }) => {
  await mockApi(page, 1);
  await page.route('**/api/v1/photos/p0000001', (route) =>
    route.fulfill({
      json: {
        ...photo(1),
        files: [],
        rating: null,
        tags: [],
        fileSize: null,
        width: null,
        height: null,
        modifiedTime: date,
        timelineLocal: date.slice(0, 19),
        exif: {
          shotTime: date,
          shotOffsetMinutes: 0,
          captureTimeSource: 'gps',
          cameraMake: null,
          cameraModel: null,
          iso: null,
          exposureTime: null,
          fNumber: null,
          gpsLatitude: null,
          gpsLongitude: null,
        },
      },
    }),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect(page.getByText('根据 GPS 时间推断', { exact: true })).toBeVisible();
});

test('selection keeps metadata and editing available without links out of the viewer', async ({
  page,
}) => {
  const fixture = await mockApi(page, 2, undefined, undefined, {
    p0000001: { lat: 31.2, lng: 121.5 },
  });
  fixture.addTag('tag00003', 'Travel');
  fixture.setPhotoTags('p0000001', ['tag00003']);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
  const panel = viewer.locator('[data-slot="photo-details-panel"]');
  const map = panel.getByRole('link', { name: /在地图中查看/ });
  await expect(map).toBeVisible();
  await expect(panel.locator('canvas')).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Travel' })).toBeVisible();
  await viewer.focus();
  await page.keyboard.press('Space');
  await expect(panel.locator('a[href^="/"]')).toHaveCount(0);
  await expect(panel.getByText('Test Camera')).toBeVisible();
  await expect(panel.getByText('Travel')).toBeVisible();
  await expect(panel.locator('canvas')).toBeVisible();
  await expect(panel.getByRole('radio', { name: '4 星', exact: true })).toBeEnabled();
  await page.keyboard.press('Space');
  await expect(map).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Travel' })).toBeVisible();
});

test('details search by local capture day or camera returns to the photo', async ({ page }) => {
  await mockApi(page, 2);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  const panel = page.locator('[data-slot="photo-details-panel"]');
  const origin = page.url();
  await expect(panel.getByRole('link', { name: '查看 2026-01-02 拍摄的照片' })).toBeVisible();
  await expect(panel.getByText(/来源：EXIF|captureSource\.exif/)).toHaveCount(0);
  for (const [name, query] of [
    ['查看 2026-01-02 拍摄的照片', 'timelineFrom=2026-01-02&timelineTo=2026-01-02'],
    ['查看使用 Test Camera 拍摄的照片', 'cameraMake=Test&cameraModel=Camera'],
  ]) {
    const field = panel.getByRole('link', { name });
    await field.hover();
    await expect(field).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const request = page.waitForRequest((req) => {
      const url = new URL(req.url());
      return (
        url.pathname === '/api/v1/photos' &&
        [...new URLSearchParams(query)].every(([key, value]) => url.searchParams.get(key) === value)
      );
    });
    await field.click();
    await expect(page).toHaveURL(`/search?${query}`);
    await request;
    await page.getByRole('button', { name: '退出搜索', exact: true }).click();
    await expect(page).toHaveURL(origin);
    await expect(panel).toBeVisible();
  }
});

test('remembers the details sidebar across photos and reloads without opening the narrow sheet', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/photos');
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect(details).toBeVisible();
  await viewer.getByRole('button', { name: '返回', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  const next = page.getByRole('button', { name: '照片 p0000002', exact: true });
  await expect(next).toBeVisible();
  const entrance = page.evaluate(async () => {
    const frames = [];
    const deadline = performance.now() + 5000;
    while (performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      const panel = document.querySelector('[data-slot="photo-details-panel"]');
      const stage = document.querySelector('[data-slot="viewer-stage"]');
      if (!panel || !stage) continue;
      const left = panel.getBoundingClientRect().left;
      frames.push({ left, width: stage.getBoundingClientRect().width });
      if (Math.abs(left - 960) < 0.5) break;
    }
    return frames;
  });
  await next.click();
  await expect(details).toBeVisible();
  const frames = await entrance;
  expect(frames.some(({ left }) => left > 961 && left < 1279)).toBe(true);
  expect(frames.every(({ width }) => width === 960)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(details).toBeVisible();
  expect((await details.boundingBox())!.x).toBeCloseTo(960, 0);

  await page.setViewportSize({ width: 390, height: 800 });
  await page.reload();
  await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
  const sheet = page.locator('[data-slot="sheet-content"]');
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload();
  await expect(details).toBeVisible();
  await details.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(details).toHaveCount(0);
  await page.reload();
  await expect(viewer.getByRole('button', { name: '照片信息', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

for (const focus of ['viewer', 'info-button', 'details'] as const) {
  test(`viewer Escape dismisses details before the preview with focus on ${focus}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await viewer.focus();
    await page.keyboard.press('i');
    const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
    await expect(details).toBeVisible();
    if (focus === 'viewer') await viewer.focus();
    if (focus === 'info-button') await viewer.locator('button[aria-controls]').focus();
    if (focus === 'details') await details.focus();
    await page.keyboard.down('Escape');
    await expect(details).toHaveCount(0);
    await expect(viewer).toBeVisible();
    await expect(page).toHaveURL(/photo=p0000001/);
    await page.keyboard.down('Escape');
    await expect(viewer).toBeVisible();
    await expect(page).toHaveURL(/photo=p0000001/);
    await expect(viewer.getByRole('button', { name: '下一张', exact: true })).toBeEnabled();
    await page.keyboard.up('Escape');
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
  });
}

test('keeps the photo fitted to the preview throughout the details sidebar transition', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 2, [2]);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const stage = viewer.locator('[data-slot="viewer-stage"]');
  const image = viewer.locator('[data-viewer-image="p0000001"]');
  await expect(image).toHaveAttribute('data-resolution', 'lg');
  await expect.poll(async () => (await image.boundingBox())?.width).toBe(1280);
  for (const [from, to] of [
    [1280, 960],
    [960, 1280],
  ]) {
    const samples = stage.evaluate(
      (element, from) =>
        new Promise<number[]>((resolve) => {
          const start = performance.now();
          const errors: number[] = [];
          const sample = () => {
            const bounds = element.getBoundingClientRect();
            const photo = element.querySelector('[data-viewer-image]')!.getBoundingClientRect();
            if (Math.abs(bounds.width - from) > 1) {
              errors.push(
                Math.max(Math.abs(photo.left - bounds.left), Math.abs(photo.right - bounds.right)),
              );
            }
            if (performance.now() - start > 1000) resolve(errors);
            else requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
          element.setAttribute('data-sampling', String(from));
        }),
      from,
    );
    await expect(stage).toHaveAttribute('data-sampling', String(from));
    await viewer.focus();
    await page.keyboard.press('i');
    await expect(stage).toHaveCSS('width', `${to}px`);
    const errors = await samples;
    expect(errors.length).toBeGreaterThan(5);
    expect(Math.max(...errors)).toBeLessThan(1);
  }
});

test('viewer sidebar motion leaves no thumbnail bleed or photo trails in the gutters', async ({
  page,
}) => {
  // Install before Motion captures requestAnimationFrame so the PNG and DOM share a frame.
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 1, [0.74]);
  await page.route('**/thumbnails?*', (route) => {
    const large = new URL(route.request().url()).searchParams.get('type') === 'lg';
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${large ? 712 : 178}" height="${large ? 960 : 240}"><rect width="100%" height="100%" fill="${large ? '#00ff00' : '#ff0000'}"/></svg>`,
    });
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const image = viewer.locator('[data-viewer-image]');
  await expect(image).toHaveAttribute('data-fitted', 'true');
  await expect(image.locator('img[src*="type=lg"]').locator('..')).toHaveCSS('opacity', '1');
  await expect(image.locator('img')).toHaveCount(1);
  await page.clock.pauseAt(new Date(Date.now() + 1000));

  for (const width of [960, 1280]) {
    await viewer.focus();
    await page.keyboard.press('i');
    for (const elapsed of [64, 128, 800]) {
      await page.clock.runFor(elapsed);
      // Wait for the browser to commit the layout requested by the last virtual frame.
      await image.evaluate(
        (element) =>
          new Promise<void>((resolve) => {
            const observer = new ResizeObserver(() => {
              observer.disconnect();
              resolve();
            });
            observer.observe(element);
          }),
      );
      const screenshot = await page.screenshot();
      const artifacts = await image.evaluate(async (element, png) => {
        const screenshot = new Image();
        screenshot.src = `data:image/png;base64,${png}`;
        await screenshot.decode();
        const canvas = document.createElement('canvas');
        canvas.width = screenshot.width;
        canvas.height = screenshot.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(screenshot, 0, 0);
        const scale = screenshot.width / window.innerWidth;
        const stage = element.closest('[data-slot="viewer-stage"]')!;
        const bounds = stage.getBoundingClientRect();
        const photo = element.getBoundingClientRect();
        const row = context.getImageData(
          0,
          Math.floor((bounds.height / 2) * scale),
          Math.floor(bounds.width * scale),
          1,
        ).data;
        let redPixels = 0;
        let trailingPixels = 0;
        for (let offset = 0; offset < row.length; offset += 4) {
          if (row[offset] > 20) redPixels++;
          const x = (offset / 4 + 0.5) / scale;
          if ((x < photo.left - 1 || x > photo.right + 1) && row[offset + 1] > 20) {
            trailingPixels++;
          }
        }
        return { redPixels, trailingPixels };
      }, screenshot.toString('base64'));
      expect(artifacts).toEqual({ redPixels: 0, trailingPixels: 0 });
    }
    await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS('width', `${width}px`);
  }
  await expect(image.locator('img')).toHaveCount(1);
  await expect(image.getByRole('img', { name: '照片 p0000001', exact: true })).toBeVisible();
});

test('resizes the viewer with its details sidebar and dismisses only the active layer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '筛选照片', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const stage = viewer.locator('[data-slot="viewer-stage"]');
  const toolbar = viewer.locator('[data-slot="action-toolbar"]');
  const trigger = viewer.locator('button[aria-pressed][aria-expanded]');
  const originalRight = await toolbar.evaluate((element) => element.getBoundingClientRect().right);
  const samples = stage.evaluate(async (element) => {
    const widths: number[] = [];
    for (let frame = 0; frame < 60; frame++) {
      await new Promise(requestAnimationFrame);
      widths.push(element.getBoundingClientRect().width);
    }
    return widths;
  });
  await trigger.click();
  const panel = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  await expect(panel).toHaveCSS('width', '320px');
  await expect(stage).toHaveCSS('width', '960px');
  expect((await samples).some((width) => width > 961 && width < 1279)).toBe(true);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toHaveAttribute('aria-pressed', 'true');
  expect(await toolbar.evaluate((element) => element.getBoundingClientRect().right)).toBeCloseTo(
    originalRight - 320,
    0,
  );
  await expect
    .poll(() =>
      viewer.locator('header').evaluate((element) => element.getBoundingClientRect().right),
    )
    .toBeCloseTo(960, 0);
  const image = viewer.locator('[data-viewer-image="p0000001"]');
  await expect
    .poll(() =>
      image.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return Math.abs(bounds.x + bounds.width / 2 - 480);
      }),
    )
    .toBeLessThan(1);
  const imageBounds = await image.boundingBox();
  const ratio = await image
    .locator('img')
    .first()
    .evaluate((element: HTMLImageElement) => element.naturalWidth / element.naturalHeight);
  expect(imageBounds!.width / imageBounds!.height).toBeCloseTo(ratio, 2);
  expect(imageBounds!.width).toBeLessThanOrEqual(961);
  expect(imageBounds!.height).toBeLessThanOrEqual(801);
  await trigger.click();
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: '关闭', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000002/);
  await expect(viewer.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  await expect(panel.getByText('Test Camera', { exact: true })).toBeVisible();
  await expect(panel.getByText('存储位置', { exact: true })).toBeVisible();
  await expect(panel.getByText('IMG_p0000002.jpg', { exact: true })).toBeVisible();
  await expect(panel.getByText('IMG_p0000001.jpg', { exact: true })).toHaveCount(0);
  await expect(panel.getByText('photos › 旅行', { exact: true })).toBeVisible();
  await expect(panel.getByText('1/125 s', { exact: true })).toBeAttached();
  await expect(panel.getByText(/^2026-01-02 12:04:05/)).toBeAttached();
  await expect(panel.getByText('f/2.8', { exact: true })).toBeAttached();
  await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  await expect
    .poll(() => picker.evaluate((element) => element.contains(document.activeElement)))
    .toBe(true);
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(stage).toHaveCSS('width', '1280px');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: '筛选照片', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000002', exact: true })).toBeFocused();
});

test('keeps gallery filters behind the viewer across panel breakpoints', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const filters = page.locator('[data-slot="photo-filter-panel"]');
  await expect(filters).toBeVisible();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer).toBeVisible();
  const sheet = page.locator('[data-slot="sheet-content"]');

  await page.setViewportSize({ width: 1023, height: 800 });
  await expect(filters).toHaveCount(0);
  await expect(sheet).toHaveCount(0);
  await expect(viewer).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(filters).toBeAttached();
  await viewer.locator('button[aria-pressed][aria-expanded]').click();
  await expect(viewer.getByRole('complementary', { name: '照片信息' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(sheet).toHaveCount(1);
  await expect(sheet.getByRole('heading', { name: '照片信息' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet.getByRole('heading', { name: '筛选照片' })).toBeVisible();
});

test('keeps viewer details fullscreen on phones, in a tablet drawer, and locally dark', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 360 });
  await mockApi(page);
  await page.route('**/api/v1/photos/p0000001', (route) =>
    route.fulfill({
      json: {
        ...photo(1),
        rating: null,
        tags: [],
        files: [
          {
            name: 'IMG_1001.jpg',
            directory: '/旅行/东京',
            sourceLabel: 'photos',
            sourceNumber: 1,
            fullPath: '/photos/旅行/东京/IMG_1001.jpg',
          },
          {
            name: 'IMG_1001.jpg',
            directory: '/备份',
            sourceLabel: 'archive',
            sourceNumber: 2,
            fullPath: '/archive/备份/IMG_1001.jpg',
          },
          {
            name: 'Vacation.jpg',
            directory: '/精选',
            sourceLabel: 'photos',
            sourceNumber: 1,
            fullPath: '/photos/精选/Vacation.jpg',
          },
          {
            name: 'Copy.jpg',
            directory: '/',
            sourceNumber: 2,
            sourceLabel: 'archive',
            fullPath: '/archive/Copy.jpg',
          },
        ],
        fileSize: 4250000,
        place: { province: '浙江省', city: '杭州市', district: '西湖区' },
        width: 6000,
        height: 4000,
        modifiedTime: date,
        timelineLocal: date.slice(0, 19),
        exif: {
          shotTime: null,
          shotOffsetMinutes: null,
          cameraMake: 'Test',
          cameraModel: 'Camera',
          fNumber: 1.7799999713880652,
          exposureTime: 1 / 50,
          iso: 160,
          gpsLatitude: 30.2,
          gpsLongitude: 120.1,
        },
      },
    }),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page
    .locator('[role="dialog"]')
    .filter({ has: page.locator('[data-viewer-backdrop]') });
  const trigger = viewer.locator('button[aria-pressed][aria-expanded]');
  const material = await viewer.locator('[data-slot="toolbar-surface"]').evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, backdrop: style.backdropFilter };
  });
  await trigger.click();
  const sheet = page.locator('[data-slot="sheet-content"]');
  for (const width of [320, 390, 800, 1280, 390]) {
    await page.setViewportSize({ width, height: 360 });
    const panel = width >= 1024 ? page.locator('[data-slot="photo-details-panel"]') : sheet;
    const expectedWidth = width >= 1024 ? 320 : width >= 640 ? 384 : width;
    await expect(panel).toHaveCSS('width', `${expectedWidth}px`);
    await expect(panel).toHaveCSS('height', '360px');
    await expect(panel).toHaveCSS('background-color', material.background);
    await expect(panel).toHaveCSS('backdrop-filter', material.backdrop);
    await expect
      .poll(() => panel.evaluate((element) => element.getBoundingClientRect().x))
      .toBeCloseTo(width - expectedWidth, 0);
    await expect(panel.getByRole('heading', { name: '照片信息', exact: true })).toBeVisible();
    await expect(panel.getByText('Test Camera', { exact: true })).toBeVisible();
    await expect(panel.getByText('未知，时间轴使用文件修改时间。', { exact: true })).toBeVisible();
    if (width === 320) {
      const city = panel.getByRole('link', { name: /浙江省 · 杭州市 · 西湖区/ });
      await expect(city).toHaveAttribute(
        'href',
        `/explore/map?${new URLSearchParams({ city: '浙江省 · 杭州市' })}`,
      );
      await expect(panel.getByRole('link', { name: /^查看 \d{4}-/ })).toHaveCount(0);
    }
    for (const value of ['文件（4）', 'Vacation.jpg', '4.25 MB', '6000 × 4000']) {
      await expect(panel.getByText(value, { exact: true })).toBeVisible();
    }
    const copies = panel.getByRole('listitem').filter({ hasText: 'IMG_1001.jpg' });
    await expect(copies).toHaveCount(2);
    await expect(copies.first()).toContainText('photos › 旅行 › 东京');
    const location = copies.last().getByText('archive › 备份', { exact: true });
    await expect(location).toBeVisible();
    await location.click();
    await expect(copies.last().locator('code')).toHaveText('/archive/备份/IMG_1001.jpg');
    await location.click();
    await expect(copies.last().locator('code')).toHaveCount(0);
    if (width === 1280) {
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async (text: string) => sessionStorage.setItem('copied', text) },
        });
      });
      const row = copies.last();
      await page.mouse.move(0, 0);
      await location.hover({ timeout: 4000 });
      await expect(page.getByRole('tooltip', { name: '/archive/备份/IMG_1001.jpg' })).toBeVisible();
      await expect(location).toBeVisible();
      const copy = row.getByRole('button', { name: '复制文件路径', exact: true });
      await expect(copy).toHaveCSS('opacity', '1');
      await copy.click({ timeout: 4000 });
      await expect(row.getByRole('button', { name: '已复制文件路径' })).toBeVisible();
      expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe(
        '/archive/备份/IMG_1001.jpg',
      );
      await page.mouse.move(0, 0);
      await expect(location).toBeVisible();
    }
    await expect(panel.getByText('Copy.jpg')).toHaveCount(0);
    await panel.getByRole('button', { name: '显示全部', exact: true }).click();
    await expect(panel.getByText('Copy.jpg')).toBeVisible();
    await panel.getByRole('button', { name: '收起', exact: true }).click();
    await expect(panel.getByText('Copy.jpg')).toHaveCount(0);
    const exposure = panel.locator('[data-slot="photo-exposure"]');
    await expect(exposure.locator('dt')).toHaveText(['光圈', '快门', 'ISO']);
    await expect(exposure.locator('dd')).toHaveText(['f/1.78', '1/50 s', '160']);
    await expect(exposure.locator('svg.lucide-sun')).toHaveCount(1);
    await expect(exposure.locator('svg[aria-hidden="true"]')).toHaveCount(3);
    await expect(exposure.locator('[data-orientation="vertical"]')).toHaveCount(2);
    const metrics = await exposure.evaluate((row) => ({
      width: row.clientWidth,
      contentWidth: row.scrollWidth,
      available: row.parentElement!.clientWidth,
      valueHeights: Array.from(row.querySelectorAll('dl dd')).map((value) => ({
        height: value.getBoundingClientRect().height,
        lineHeight: Number.parseFloat(getComputedStyle(value).lineHeight),
      })),
      values: Array.from(row.querySelectorAll('dl')).map((item) => {
        const rect = item.getBoundingClientRect();
        return { x: rect.x, y: rect.y };
      }),
    }));
    expect(metrics.contentWidth).toBeLessThanOrEqual(metrics.width);
    expect(metrics.width).toBeLessThan(metrics.available - 16);
    for (const value of metrics.valueHeights) expect(value.height).toBeCloseTo(value.lineHeight, 0);
    expect(
      Math.max(...metrics.values.map(({ y }) => y)) - Math.min(...metrics.values.map(({ y }) => y)),
    ).toBeLessThan(1);
    expect(metrics.values[0].x).toBeLessThan(metrics.values[1].x);
    expect(metrics.values[1].x).toBeLessThan(metrics.values[2].x);
    expect(await panel.evaluate((element) => !!element.closest('.dark'))).toBe(true);
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    const close = panel.getByRole('button', { name: '关闭', exact: true });
    const before = await close.boundingBox();
    await panel.locator('.overflow-y-auto').evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    expect(
      await panel.locator('.overflow-y-auto').evaluate((element) => element.scrollTop),
    ).toBeGreaterThan(0);
    await expect(close).toBeInViewport();
    expect((await close.boundingBox())!.y).toBeCloseTo(before!.y, 0);
  }
  await sheet.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(viewer).toBeVisible();
  await trigger.click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
});
