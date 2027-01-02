import { expect, test } from '@playwright/test';

import { touchTest } from './support/fixtures';
import { date, mockApi, photo } from './support/mock-api';

test.describe('preview zoom', () => {
  test.use({ deviceScaleFactor: 1, viewport: { width: 320, height: 480 } });

  test('keyboard zoom shares pinch scale, respects browser shortcuts and resets with Z', async ({
    page,
  }) => {
    await mockApi(page, 3);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const image = page.locator('[data-viewer-image="p0000001"][data-fitted="true"]');
    await expect(image).toHaveCSS('width', '320px');
    const width = async () => (await image.boundingBox())!.width;
    await page.keyboard.press('Shift++');
    await expect.poll(width).toBeCloseTo(400, 0);
    await expect.poll(async () => (await image.boundingBox())!.x).toBeCloseTo(-40, 0);
    await page.keyboard.press('Control+-');
    await page.keyboard.press('Meta++');
    await expect.poll(width).toBeCloseTo(400, 0);
    await page.locator('[data-slot="viewer-stage"]').dispatchEvent('wheel', {
      ctrlKey: true,
      deltaY: -100 * Math.log(2),
      clientX: 160,
      clientY: 240,
    });
    await expect.poll(width).toBeCloseTo(800, 0);
    await page.keyboard.press('-');
    await expect.poll(width).toBeCloseTo(640, 0);
    for (let i = 0; i < 6; i++) await page.keyboard.press('+');
    await expect.poll(width).toBeCloseTo(1600, 0);
    await page.keyboard.press('z');
    await expect.poll(width).toBeCloseTo(320, 0);
    await page.keyboard.press('z');
    await expect(image).toHaveCSS('width', '1440px');
    await page.keyboard.press('-');
    await expect.poll(width).toBeCloseTo(1152, 0);
    for (let i = 0; i < 7; i++) await page.keyboard.press('-');
    await expect.poll(width).toBeCloseTo(320, 0);
  });

  test('trackpad zoom follows the pointer, pans within bounds and resets on navigation', async ({
    page,
  }) => {
    await mockApi(page, 3);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const image = page.locator('[data-viewer-image="p0000001"][data-fitted="true"]');
    await expect(image).toHaveCSS('width', '320px');
    const stage = page.locator('[data-slot="viewer-stage"]');
    const pinch = (factor: number) =>
      stage.dispatchEvent('wheel', {
        ctrlKey: true,
        deltaY: -100 * Math.log(factor),
        clientX: 100,
        clientY: 240,
      });
    const width = async () => (await image.boundingBox())!.width;
    const left = async () => (await image.boundingBox())!.x;
    await pinch(2);
    await expect.poll(width).toBeCloseTo(640, 0);
    await expect.poll(left).toBeCloseTo(-100, 0);
    await expect(image.locator('img').last()).toHaveAttribute('src', /type=lg/);
    await stage.dispatchEvent('wheel', { deltaX: 40, deltaY: 50 });
    await expect.poll(left).toBeCloseTo(-140, 0);
    expect((await image.boundingBox())!.y).toBeCloseTo((480 - 640 / 1.5) / 2, 0);
    await page.mouse.move(160, 240);
    await page.mouse.down();
    await page.mouse.move(200, 240, { steps: 4 });
    await page.mouse.up();
    await expect.poll(left).toBeCloseTo(-100, 0);
    await pinch(4);
    await expect.poll(width).toBeCloseTo(1600, 0);
    await stage.dispatchEvent('wheel', { deltaX: 3000, deltaY: 3000 });
    await expect.poll(left).toBeCloseTo(-1280, 0);
    await pinch(0.1);
    await expect.poll(width).toBeCloseTo(320, 0);
    await expect.poll(left).toBeCloseTo(0, 0);
    await pinch(2);
    await expect.poll(width).toBeCloseTo(640, 0);
    await page.keyboard.press('ArrowRight');
    const next = page.locator('[data-viewer-image="p0000002"][data-fitted="true"]');
    await expect.poll(async () => (await next.boundingBox())?.width).toBe(320);
    await expect(stage.locator('..')).toHaveAttribute('data-zoomed', 'false');
  });

  test('Safari gesture scale is cumulative and Z restores fit before switching to 1:1', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const image = page.locator('[data-viewer-image="p0000001"][data-fitted="true"]');
    await expect(image).toBeVisible();
    const canceled = await page.locator('[data-slot="viewer-stage"]').evaluate((stage) =>
      ['gesturestart', 'gesturechange', 'gesturechange', 'gestureend'].map((type, index) => {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: 120,
          clientY: 240,
        });
        Object.defineProperty(event, 'scale', { value: [1, 1.5, 2, 2][index] });
        return !stage.dispatchEvent(event);
      }),
    );
    expect(canceled.every(Boolean)).toBe(true);
    await expect.poll(async () => (await image.boundingBox())!.width).toBeCloseTo(640, 0);
    expect((await image.boundingBox())!.x).toBeCloseTo(-120, 0);
    await page.keyboard.press('z');
    await expect.poll(async () => (await image.boundingBox())!.width).toBe(320);
    expect((await image.boundingBox())!.x).toBeCloseTo(0, 0);
    await page.keyboard.press('z');
    await expect.poll(async () => (await image.boundingBox())!.width).toBe(1440);
    await page.keyboard.press('z');
    await expect.poll(async () => (await image.boundingBox())!.width).toBe(320);
  });

  test('viewer Z pans the largest preview at 1:1 and resets on navigation', async ({ page }) => {
    await mockApi(page, 3);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const image = page.locator('[data-viewer-image="p0000001"][data-fitted="true"]');
    await expect(image).toHaveCSS('width', '320px');
    await expect(image.locator('img').last()).toHaveAttribute('src', /type=md/);
    await page.keyboard.press('z');
    await expect(image.locator('img').last()).toHaveAttribute('src', /type=lg/);
    await expect(image).toHaveCSS('width', '1440px');
    await expect(image).toHaveCSS('height', '960px');
    await expect.poll(async () => (await image.boundingBox())?.x).toBe(-560);
    await page.mouse.move(270, 180);
    await page.mouse.down();
    await page.mouse.move(310, 230, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await image.boundingBox())?.x).toBe(-520);
    await page.keyboard.press('z');
    await expect(image).toHaveCSS('width', '320px');
    await page.keyboard.press('z');
    await page.keyboard.press('ArrowRight');
    const second = page.locator('[data-viewer-image="p0000002"][data-fitted="true"]');
    await expect(second).toBeVisible();
    await expect(second).toHaveCSS('width', '320px');
  });
});

test('viewer click zones shrink with the preview and stop growing on wide screens', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.setViewportSize({ width: 320, height: 600 });
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const next = page.getByRole('button', { name: '下一张', exact: true });
  await expect(next).toBeEnabled();
  await page.mouse.click(240, 200);
  await expect(page).toHaveURL(/photo=p0000001/);
  await page.mouse.click(270, 200);
  await expect(page).toHaveURL(/photo=p0000002/);
  await page.setViewportSize({ width: 1920, height: 800 });
  const previous = page.getByRole('button', { name: '上一张', exact: true });
  await expect
    .poll(() =>
      previous.evaluate((button) =>
        [279, 281].map((x) => document.elementFromPoint(x, 300)?.closest('button') === button),
      ),
    )
    .toEqual([true, false]);
  await page.mouse.click(279, 300);
  await expect(page).toHaveURL(/photo=p0000001/);
});

test('viewer F toggles native fullscreen including nested panels and releases it on close', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  test.skip(!(await page.evaluate(() => document.fullscreenEnabled)), 'Fullscreen API unavailable');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer).toBeFocused();
  const fullscreen = () => page.evaluate(() => !!document.fullscreenElement);
  await page.keyboard.press('f');
  await expect.poll(fullscreen).toBe(true);
  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: '键盘快捷键' });
  await expect(help).toBeVisible();
  expect(await help.evaluate((el) => document.fullscreenElement?.contains(el))).toBe(true);
  await help.getByRole('button', { name: '关闭' }).click();
  await expect(viewer).toBeFocused();
  await page.keyboard.press('f');
  await expect.poll(fullscreen).toBe(false);
  await page.keyboard.press('f');
  await expect.poll(fullscreen).toBe(true);
  await page.keyboard.press('b');
  await expect(viewer).toHaveCount(0);
  await expect.poll(fullscreen).toBe(false);
});

test('opens a linkable viewer, navigates with arrows and closes with Escape', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await expect(page).toHaveURL(/photo=p0000001/);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCSS('width', `${page.viewportSize()?.width}px`);
  await dialog.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect(dialog.getByText('Test Camera', { exact: true })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000002/);
  await page.reload();
  const details = dialog.getByRole('complementary', { name: '照片信息', exact: true });
  await expect(details).toBeVisible();
  await expect(dialog.locator('[data-viewer-image="p0000002"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '照片信息', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await dialog.getByRole('button', { name: '加入相册', exact: true }).click();
  const albumPicker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(albumPicker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000001/);
  await page.keyboard.press('Escape');
  await expect(albumPicker).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '加入相册', exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: '照片信息', exact: true }).focus();
  await expect(page.getByRole('tooltip', { name: '照片信息', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

for (const [theme, material] of [
  ['light', 'glass'],
  ['dark', 'solid'],
] as const) {
  test(`viewer controls reveal at edges and idle after three seconds (${theme}, ${material})`, async ({
    page,
  }) => {
    await page.clock.install();
    await page.setViewportSize({ width: 1280, height: 800 });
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
    await mockApi(page, 3);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    const header = page.locator('[data-slot="viewer-header"]');
    const counter = viewer.locator('[data-slot="viewer-counter"]');
    await expect(counter).toHaveText('1 / 3');
    const counterBounds = await counter.boundingBox();
    expect(counterBounds!.x + counterBounds!.width / 2).toBeCloseTo(640, 0);
    expect(counterBounds!.y).toBeGreaterThan(730);
    await expect(header.getByText('1 / 3', { exact: true })).toHaveCount(0);
    const previous = viewer.getByRole('button', { name: '上一张', exact: true });
    const next = viewer.getByRole('button', { name: '下一张', exact: true });
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.mouse.move(640, 400);
    await expect(previous).toHaveCount(0);
    await expect(next).toHaveCSS('opacity', '0');
    await page.mouse.move(1048, 400);
    await expect(next).toHaveCSS('opacity', '0');
    await page.mouse.move(1051, 400);
    await expect(next).toHaveCSS('opacity', '1');
    await expect(page).toHaveURL(/photo=p0000001/);
    await page.mouse.click(1051, 400);
    await expect(page).toHaveURL(/photo=p0000002/);
    await page.mouse.move(640, 400);
    await expect(next).toHaveCSS('opacity', '0');
    await expect(previous).toHaveCSS('opacity', '0');
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(/photo=p0000001/);
    await expect(next).toHaveCSS('opacity', '0');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000002/);
    await expect(viewer.locator('[data-viewer-image="p0000002"]')).toHaveAttribute(
      'data-fitted',
      'true',
    );
    await expect(next).toHaveCSS('opacity', '0');
    await expect(previous).toHaveCSS('opacity', '0');
    await page.mouse.move(127, 400);
    await expect(previous).toHaveCSS('opacity', '1');
    await expect(next).toHaveCSS('opacity', '0');
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000003/);
    await expect(next).toHaveCount(0);
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(/photo=p0000003/);
    await expect(viewer.locator('[data-viewer-image="p0000003"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await expect(viewer.locator('[data-viewer-image]')).toHaveCount(1);

    await viewer.focus();
    await page.clock.pauseAt(new Date(Date.now() + 1000));
    await page.mouse.move(640, 400);
    const unboundKey = 'q';
    await page.clock.runFor(1500);
    await page.keyboard.press(unboundKey);
    await page.clock.runFor(1499);
    await expect(header).toHaveAttribute('data-idle', 'false');
    await page.clock.runFor(1);
    await expect(header).toHaveAttribute('data-idle', 'true');
    await expect(header).toHaveCSS('transition-duration', '0.35s');
    await expect(header).toHaveCSS('opacity', '0');
    await expect(counter).toHaveText('3 / 3');
    await expect(counter).toHaveCSS('opacity', '0');
    await expect(header).toHaveCSS('pointer-events', 'none');
    for (const [key, photoId] of [
      ['ArrowLeft', 'p0000002'],
      [unboundKey, 'p0000002'],
      ['ArrowRight', 'p0000003'],
    ]) {
      await page.keyboard.press(key);
      await expect(page).toHaveURL(new RegExp(`photo=${photoId}`));
      await expect(header).toHaveAttribute('data-idle', 'true');
      await expect(header).toHaveCSS('opacity', '0');
    }
    await page.mouse.move(641, 400);
    await expect(header).toHaveCSS('transition-duration', '0.12s');
    await expect(header).toHaveCSS('opacity', '1');
    await expect(counter).toHaveCSS('opacity', '1');
    await page.mouse.move(640, 30);
    await page.clock.runFor(3000);
    await expect(header).toHaveCSS('opacity', '1');
    await expect(counter).toHaveCSS('opacity', '1');
    await page.mouse.move(640, 400);
    await page.clock.runFor(3000);
    await expect(header).toHaveCSS('opacity', '0');
    await previous.focus();
    await expect(header).toHaveCSS('opacity', '0');
    const info = viewer.getByRole('button', { name: '照片信息', exact: true });
    await expect
      .poll(async () => {
        await page.clock.runFor(16);
        return info.isEnabled();
      })
      .toBe(true);
    await info.focus();
    await page.keyboard.press('Tab');
    await expect(viewer.getByRole('button', { name: '返回', exact: true })).toBeFocused();
    await page.clock.runFor(3000);
    await expect(header).toHaveCSS('opacity', '1');
    await previous.focus();
    await page.clock.runFor(3000);
    await expect(previous).toHaveCSS('opacity', '0');
    await page.mouse.move(127, 400);
    await expect(previous).toHaveCSS('opacity', '1');
    await page.mouse.move(640, 400);
    await expect(previous).toHaveCSS('opacity', '0');
  });
}

test('viewer backdrop covers every frame during rapid viewport resizing', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-viewer-backdrop]')).toHaveCSS('opacity', '1');
  const samples = viewer.locator('[data-viewer-backdrop]').evaluate(async (backdrop) => {
    const frames: { width: number; gap: number; opacity: string }[] = [];
    const start = performance.now();
    while (performance.now() - start < 1200) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const rect = backdrop.getBoundingClientRect();
      frames.push({
        width: window.innerWidth,
        gap: Math.max(
          rect.left,
          rect.top,
          window.innerWidth - rect.right,
          window.innerHeight - rect.bottom,
        ),
        opacity: getComputedStyle(backdrop).opacity,
      });
    }
    return frames;
  });
  for (const [width, height] of [
    [1280, 800],
    [900, 620],
    [1440, 920],
    [720, 520],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
  }
  const frames = await samples;
  expect(new Set(frames.map((frame) => frame.width)).size).toBeGreaterThan(2);
  expect(frames.filter((frame) => frame.gap > 0.5 || frame.opacity !== '1')).toEqual([]);
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeFocused();
});

for (const width of [1280, 390]) {
  test(`viewer shortcuts open albums and focus tag editing at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockApi(page);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(viewer).toBeFocused();
    const album = viewer.getByRole('button', { name: '加入相册', exact: true });
    await expect(album).toBeEnabled();
    await page.keyboard.press('a');
    const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
    await picker.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(album).toBeFocused();
    await page.keyboard.press('t');
    const input = page.getByPlaceholder('搜索标签');
    await expect(input).toBeFocused();
    await input.pressSequentially('tag');
    await expect(input).toHaveValue('tag');
  });
}

test('viewer action shortcuts reveal the header, toggle details and require delete confirmation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  const deletions: unknown[] = [];
  const requestsAfterDelete: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'DELETE' && request.url().endsWith('/photos'))
      deletions.push(request.postDataJSON());
    if (deletions.length && new URL(request.url()).pathname === '/api/v1/photos/p0000001')
      requestsAfterDelete.push(request.url());
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = page.locator('[data-slot="viewer-header"]');
  const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  const moveToTrash = viewer.getByRole('button', { name: '移入回收站', exact: true });
  await expect(moveToTrash).toBeEnabled();
  await moveToTrash.hover();
  await expect(page.getByRole('tooltip', { name: '移入回收站', exact: true })).toBeVisible();
  await page.mouse.move(640, 400);
  await expect(header).toHaveCSS('opacity', '0');
  await page.keyboard.down('i');
  await expect(details).toBeVisible();
  await expect(header).toHaveCSS('opacity', '1');
  await page.keyboard.down('i');
  await expect(details).toBeVisible();
  await page.keyboard.up('i');
  await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS('width', '960px');
  const next = viewer.getByRole('button', { name: '下一张', exact: true });
  await page.mouse.move(786, 400);
  await expect(next).toHaveCSS('opacity', '0');
  await page.mouse.move(789, 400);
  await expect(next).toHaveCSS('opacity', '1');
  await page.keyboard.press('i');
  await expect(details).toHaveCount(0);
  await page.mouse.move(640, 400);
  await expect(header).toHaveCSS('opacity', '0');
  await page.keyboard.press('Backspace');
  const confirmation = page.getByRole('dialog', { name: '移入回收站', exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toHaveAccessibleDescription(
    '所选照片将从图库和所有相册中隐藏，影响所有图库成员。照片可从回收站恢复。',
  );
  await expect(header).toHaveCSS('opacity', '1');
  expect(deletions).toEqual([]);
  await page.keyboard.press('i');
  await page.keyboard.press('Delete');
  await expect(confirmation).toHaveCount(1);
  expect(deletions).toEqual([]);
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(moveToTrash).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: '移入回收站', exact: true }).click();
  await expect(viewer.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  await expect(page).toHaveURL(/photo=p0000002/);
  expect(deletions).toEqual([{ photoIds: ['p0000001'] }]);
  expect(requestsAfterDelete).toEqual([]);
  const notice = viewer.locator('[data-sonner-toast]');
  await expect(notice).toBeVisible();
  await expect
    .poll(async () => {
      const counter = (await viewer.locator('[data-slot="viewer-counter"]').boundingBox())!;
      const toast = (await notice.boundingBox())!;
      return Math.abs(counter.y - toast.y - toast.height - 12);
    })
    .toBeLessThan(1);
  await viewer.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(viewer.getByText('已恢复 1 张照片')).toBeVisible();
  await expect(page).toHaveURL(/photo=p0000002/);
  await expect(viewer.getByRole('button', { name: '上一张' })).toBeEnabled();
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/photo=p0000001/);
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toBeVisible();
});

test('trashing photos advances in order, falls back at the end and closes only when empty', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos?photo=p0000002');
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  for (const id of ['p0000002', 'p0000003', 'p0000001']) {
    await expect(page).toHaveURL(new RegExp(`photo=${id}`));
    await expect(viewer.locator(`[data-viewer-image="${id}"]`)).toBeVisible();
    await viewer.getByRole('button', { name: '移入回收站', exact: true }).click();
    await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  }
  await expect(viewer).toHaveCount(0);
  await expect(page).toHaveURL(/\/photos$/);
});

test('viewer replaces the next arrow with retry when pagination fails', async ({ page }) => {
  const pagination = await mockApi(page, (take) => take + 1);
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id="p0000001"]')).toBeAttached();
  const id = (position: number) => `p${String(position).padStart(7, '0')}`;
  let fail = true;
  await page.route('**/api/v1/photos?**', (route) => {
    if (fail && Number(new URL(route.request().url()).searchParams.get('skip')) > 0) {
      return route.fulfill({ status: 400, json: { error: { code: 'BAD_REQUEST' } } });
    }
    return route.fallback();
  });
  await page.goto(`/photos?photo=${id(pagination.pageSize)}`);
  const navigation = page.locator('[data-slot="viewer-navigation"]');
  const next = navigation.getByRole('button', { name: '下一张' });
  await expect(next.locator('svg.lucide-chevron-right')).toHaveCount(1);
  await next.click();
  const retry = navigation.getByRole('button', { name: '重试' });
  await expect(retry.locator('svg.lucide-rotate-cw')).toHaveCount(1);
  fail = false;
  await retry.click();
  await expect(page.locator(`[data-viewer-image="${id(pagination.pageSize + 1)}"]`)).toBeVisible();
});

test('viewer picks persist across pages and ratings still target only the displayed photo', async ({
  page,
}) => {
  const pagination = await mockApi(page, (take) => take + 1);
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto('/photos');
  const first = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await first.press('Enter');
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const image = (position: number) =>
    viewer.locator(`[data-viewer-image="p${String(position).padStart(7, '0')}"]`);
  const picked = viewer.getByRole('button', { name: '已选择', exact: true });
  await expect(image(1)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(picked).toBeVisible();
  await expect(image(1)).toBeVisible();
  await page.keyboard.press('End');
  await expect(image(pagination.pageSize)).toBeVisible();
  await expect(picked).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: '选择', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.locator('[data-photo-id]')).toHaveCount(pagination.pageSize);
  await page.keyboard.press('ArrowRight');
  await expect(image(pagination.pageSize + 1)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(picked).toBeVisible();
  await page.keyboard.press('Home');
  await expect(image(1)).toBeVisible();
  await expect(picked).toBeVisible();
  await expect(viewer.getByRole('status').filter({ hasText: '已选择：2' })).toBeVisible();
  await expect(viewer.getByRole('button', { name: '移入回收站', exact: true })).toBeEnabled();
  const write = page.waitForRequest('**/photos/p0000001/attributes');
  await page.keyboard.press('4');
  expect((await write).postDataJSON()).toEqual({ rating: 4 });
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(first).toBeFocused();
  await expect(page.locator('[data-photo-action][aria-pressed="true"]')).toHaveCount(2);
});

test('clearing the last pick keeps the regular viewer open and returns to browsing', async ({
  page,
}) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 3);
  await page.goto('/photos');
  const first = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await first.click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toBeVisible();
  const header = viewer.locator('[data-slot="viewer-header"]');
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.mouse.move(640, 400);
  await page.clock.runFor(3100);
  await expect(header).toHaveAttribute('data-idle', 'true');
  await page.keyboard.press('Space');
  await expect(viewer.getByRole('button', { name: '已选择' })).toBeVisible();
  await page.clock.runFor(6000);
  await expect(header).toHaveAttribute('data-idle', 'false');
  await expect(header).toHaveCSS('opacity', '1');
  await expect(header.getByRole('status')).toHaveText('已选择：1');
  await page.keyboard.press('Space');
  await expect(viewer.getByRole('button', { name: /^(已)?选择$/ })).toHaveCount(0);
  await expect(header.getByRole('status')).toHaveCount(0);
  await page.clock.runFor(2999);
  await expect(header).toHaveAttribute('data-idle', 'false');
  await page.clock.runFor(1);
  await expect(header).toHaveAttribute('data-idle', 'true');
  await page.clock.resume();
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
  await expect(first).not.toHaveAttribute('aria-pressed');
});

test('trashing the last loaded photo advances across the page boundary', async ({ page }) => {
  const pagination = await mockApi(page, (take) => take + 1);
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id="p0000001"]')).toBeAttached();
  const photoId = (position: number) => `p${String(position).padStart(7, '0')}`;
  const current = photoId(pagination.pageSize);
  const following = photoId(pagination.pageSize + 1);
  await page.goto(`/photos?photo=${current}`);
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator(`[data-viewer-image="${current}"]`)).toBeVisible();
  await expect(page.locator(`[data-photo-id="${following}"]`)).toHaveCount(0);
  await viewer.getByRole('button', { name: '移入回收站', exact: true }).click();
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  await expect(viewer.locator(`[data-viewer-image="${following}"]`)).toBeVisible();
});

test('viewer action shortcuts ignore modified keys and text editing', async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = viewer.locator('header');
  await expect(header).toBeVisible();
  await page.mouse.move(640, 400);
  await page.clock.fastForward(3100);
  await expect(header).toHaveCSS('opacity', '0');
  await page.keyboard.press('Shift+i');
  await page.keyboard.press('Alt+Delete');
  await expect(header).toHaveAttribute('data-idle', 'true');
  await expect(viewer.getByRole('complementary')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '移入回收站', exact: true })).toHaveCount(0);
  await page.keyboard.press('i');
  const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  const input = details.getByPlaceholder('搜索标签');
  await input.pressSequentially('id');
  await expect(input).toHaveValue('id');
  await expect(details).toBeVisible();
  await expect(page.getByRole('dialog', { name: '移入回收站', exact: true })).toHaveCount(0);
});

test('viewer controls stay visible for toolbar dialogs and return to the photo', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000003', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = page.locator('[data-slot="viewer-header"]');
  await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(picker).toBeVisible();
  await page.mouse.move(640, 400);
  await expect(header).toHaveAttribute('data-idle', 'true');
  await expect(header).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await page.mouse.move(100, 20);
  await viewer.getByRole('button', { name: '返回', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  await expect(page).not.toHaveURL(/photo=/);
  await expect(page.getByRole('button', { name: '照片 p0000003', exact: true })).toBeFocused();
});

touchTest(
  'album viewer follows one finger, resists at the ends and leaves zoomed panning alone',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await page.goto('/albums/album001');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).tap();
    const image = page.locator('[data-viewer-image][data-fitted="true"]');
    await expect(image).toBeVisible();
    const pointer = (type: string, x: number, y = 400, isPrimary = true) =>
      image.dispatchEvent(type, { pointerType: 'touch', isPrimary, clientX: x, clientY: y });
    const left = async () => (await image.boundingBox())!.x;
    const rest = await left();
    await pointer('pointerdown', 180);
    await pointer('pointermove', 280);
    await expect.poll(left).toBeGreaterThan(rest);
    expect(await left()).toBeLessThan(rest + 100);
    await pointer('pointerup', 280);
    await expect.poll(left).toBeCloseTo(rest, 0);
    await pointer('pointerdown', 180);
    await pointer('pointerup', 100, 550);
    await pointer('pointerdown', 180);
    await pointer('pointerdown', 220, 400, false);
    await pointer('pointerup', 80);
    await expect(page).toHaveURL(/photo=p0000001/);
    await pointer('pointerdown', 180);
    await pointer('pointermove', 100);
    await expect.poll(left).toBeCloseTo(rest - 80, 0);
    const neighbor = page.locator('[data-viewer-neighbor="p0000002"]');
    await expect(neighbor).toBeInViewport();
    await neighbor.locator('img').evaluate((element: HTMLImageElement) => element.decode());
    expect((await neighbor.boundingBox())!.x).toBeCloseTo(310, 0);
    await expect(page).toHaveURL(/photo=p0000001/);
    await pointer('pointercancel', 100);
    await expect.poll(left).toBeCloseTo(rest, 0);
    await expect(neighbor).toHaveCount(0);
    await pointer('pointerdown', 180);
    await pointer('pointermove', 100);
    await expect(neighbor).toBeInViewport();
    const slide = image.evaluate(async (element) => {
      const positions = [];
      while (element.isConnected && positions.length < 45) {
        const incoming = document.querySelector('[data-viewer-image="p0000002"]');
        if (incoming) {
          positions.push({
            right: element.getBoundingClientRect().right,
            left: incoming.getBoundingClientRect().left,
          });
        }
        await new Promise(requestAnimationFrame);
      }
      return positions;
    });
    await pointer('pointerup', 100);
    await expect(page).toHaveURL(/photo=p0000002/);
    await expect(page.locator('[data-viewer-image="p0000001"]')).toHaveCount(0);
    const positions = await slide;
    expect(positions.some(({ left }) => left > 80 && left < 310)).toBe(true);
    expect(
      positions.every(({ left, right }) => Math.abs(left - right) < 2 && right <= 311),
      JSON.stringify(positions),
    ).toBe(true);
    await page.keyboard.press('z');
    await expect(page.locator('[data-slot="viewer-canvas"]')).toHaveAttribute(
      'data-zoomed',
      'true',
    );
    await pointer('pointerdown', 100);
    await pointer('pointerup', 200);
    await expect(page).toHaveURL(/photo=p0000002/);
    await page.keyboard.press('z');
    await pointer('pointerdown', 100);
    await pointer('pointermove', 200);
    await expect(page.locator('[data-viewer-neighbor="p0000001"]')).toBeInViewport();
    await pointer('pointerup', 200);
    await expect(page).toHaveURL(/photo=p0000001/);
  },
);

touchTest(
  'tapping toggles controls and double tapping zooms at the touched point',
  async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).tap();
    const image = page.locator('[data-viewer-image][data-fitted="true"]');
    const header = page.locator('[data-slot="viewer-header"]');
    const counter = page.locator('[data-slot="viewer-counter"]');
    const tap = () => page.touchscreen.tap(100, 240);
    await expect(image).toBeVisible();
    await tap();
    await expect(header).toHaveCSS('opacity', '0');
    await expect(counter).toHaveCSS('opacity', '0');
    await expect(page.locator('[data-slot="viewer-navigation"] button')).toHaveCSS('opacity', '0');
    await page.touchscreen.tap(290, 240);
    await expect(page).toHaveURL(/photo=p0000001/);
    await expect(header).toHaveCSS('opacity', '1');
    await tap();
    await tap();
    await expect.poll(async () => (await image.boundingBox())?.width).toBe(640);
    expect((await image.boundingBox())!.x).toBeCloseTo(-100, 0);
    await tap();
    await tap();
    await expect.poll(async () => (await image.boundingBox())?.width).toBe(320);
    await expect(header).toHaveCSS('opacity', '1');
  },
);

touchTest(
  'pinching and panning never navigate; pulling down fades the backdrop and closes',
  async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await mockApi(page);
    await page.goto('/photos');
    const first = page.getByRole('button', { name: '照片 p0000001', exact: true });
    await first.tap();
    const image = page.locator('[data-viewer-image][data-fitted="true"]');
    const backdrop = page.locator('[data-viewer-backdrop]');
    const pointer = (type: string, x: number, y: number, pointerId = 1) =>
      image.dispatchEvent(type, {
        pointerType: 'touch',
        pointerId,
        isPrimary: pointerId === 1,
        clientX: x,
        clientY: y,
      });
    await expect(image).toBeVisible();
    await pointer('pointerdown', 100, 240);
    await pointer('pointerdown', 200, 240, 2);
    await pointer('pointermove', 300, 240, 2);
    await expect.poll(async () => (await image.boundingBox())?.width).toBe(640);
    expect((await image.boundingBox())!.x).toBeCloseTo(-100, 0);
    await pointer('pointerup', 300, 240, 2);
    await pointer('pointermove', 40, 240);
    await pointer('pointerup', 40, 240);
    await expect.poll(async () => (await image.boundingBox())?.x).toBeCloseTo(-160, 0);
    await pointer('pointerdown', 100, 200);
    await pointer('pointermove', 100, 370);
    await pointer('pointerup', 100, 370);
    await expect(page).toHaveURL(/photo=p0000001/);
    await pointer('pointerdown', 40, 240);
    await pointer('pointerdown', 280, 240, 2);
    await pointer('pointermove', 120, 240, 2);
    await pointer('pointerup', 120, 240, 2);
    await pointer('pointerup', 40, 240);
    await expect.poll(async () => (await image.boundingBox())?.width).toBe(320);
    await pointer('pointerdown', 150, 240);
    await pointer('pointermove', 150, 100);
    await pointer('pointerup', 150, 100);
    await expect(page.getByRole('button', { name: '隐藏信息' })).toHaveCount(0);
    await pointer('pointerdown', 150, 200);
    await pointer('pointermove', 150, 260);
    await expect
      .poll(() => backdrop.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBeLessThan(1);
    await pointer('pointerup', 150, 260);
    await expect(backdrop).toHaveCSS('opacity', '1');
    await pointer('pointerdown', 150, 200);
    await pointer('pointermove', 150, 360);
    await pointer('pointercancel', 150, 360);
    await expect(backdrop).toHaveCSS('opacity', '1');
    await pointer('pointerdown', 150, 200);
    await pointer('pointermove', 150, 360);
    await pointer('pointerup', 150, 360);
    await expect(backdrop).toHaveCount(0);
    await expect(first).toBeFocused();
  },
);

touchTest('viewer controls remain visible on touch with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).tap();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = viewer.locator('header');
  await expect(header).toHaveAttribute('data-idle', 'true');
  await expect(header).toHaveCSS('opacity', '1');
  await expect(header).toHaveCSS('transition-property', 'none');
  const counter = viewer.locator('[data-slot="viewer-counter"]');
  await expect(counter).toHaveCSS('opacity', '1');
  await expect(counter).toHaveCSS('transition-property', 'none');
  const counterBounds = await counter.boundingBox();
  expect(counterBounds!.x + counterBounds!.width / 2).toBeCloseTo(195, 0);
  expect(counterBounds!.y).toBeGreaterThan(780);
  const next = viewer.getByRole('button', { name: '下一张', exact: true });
  await expect(next).toHaveCSS('opacity', '1');
  await next.tap();
  await expect(page).toHaveURL(/photo=p0000002/);
  await expect(next).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: '上一张', exact: true })).toHaveCSS(
    'opacity',
    '1',
  );
  await viewer.getByRole('button', { name: '返回', exact: true }).tap();
  await expect(viewer).toHaveCount(0);
});

test('viewer omits both navigation controls for a single photo', async ({ page }) => {
  await mockApi(page, 1);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-slot="viewer-navigation"]')).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000001/);
});

for (const running of [false, true]) {
  test(`viewer distinguishes a pending high-resolution preview from a small original (running: ${running})`, async ({
    page,
  }) => {
    await mockApi(page);
    if (running)
      await page.route('**/api/v1/photos/tasks/activity*', (route) =>
        route.fulfill({
          json: {
            tasks: [
              {
                taskId: 'task0001',
                type: 'preview',
                status: 'running',
                total: 5,
                processed: 0,
                success: 0,
                failed: 0,
                skipped: 0,
                createdAt: date,
                updatedAt: date,
              },
            ],
            finished: [],
            completionCursor: date,
          },
        }),
      );
    const items = [1, 2].map((index) => ({
      ...photo(index),
      thumbnails: [{ ...photo(index).thumbnails[0], type: 'sm', width: 320, height: 213 }],
    }));
    await page.route('**/api/v1/photos?**', (route) =>
      route.fulfill({
        json: {
          groups: [{ title: '', photos: items }],
          total: 2,
          skip: 0,
          take: 10,
        },
      }),
    );
    for (const [index, item] of items.entries()) {
      await page.route(`**/api/v1/photos/${item.photoId}`, (route) =>
        route.fulfill({
          json: {
            ...item,
            files: [],
            fileSize: null,
            width: index ? 320 : 3000,
            height: index ? 213 : 2000,
            rating: null,
            tags: [],
            modifiedTime: date,
            timelineLocal: '2026-01-02T12:04:05',
            exif: null,
          },
        }),
      );
    }
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const hint = page.getByText(running ? '正在生成高清预览' : '高清预览待生成');
    await expect(hint).toBeVisible();
    await expect(hint.locator('[data-slot="spinner"]')).toHaveCount(running ? 1 : 0);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-viewer-image="p0000002"]')).toBeVisible();
    await expect(hint).toHaveCount(0);
  });
}
