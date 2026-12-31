import { expect, test, type Locator } from '@playwright/test';

import { touchTest } from './support/fixtures';
import { installMotionClock, sampleSurfaceMorph } from './support/helpers';
import { mockApi, photo, smallAvif } from './support/mock-api';

test('opens the album dialog and fetches photos while the grid script is pending', async ({
  page,
}) => {
  await mockApi(page);
  const pickerRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/album001/photo-picker?')) pickerRequests.push(request.url());
  });
  await page.goto('/albums/album001');
  const trigger = page.getByRole('button', { name: '添加照片', exact: true });
  await expect(trigger).toBeVisible();
  expect(pickerRequests).toHaveLength(0);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/_next/static/chunks/*.js*', async (route) => {
    await gate;
    await route.continue();
  });
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」' });
  try {
    const chunk = page.waitForRequest('**/_next/static/chunks/*.js*');
    await trigger.click();
    await chunk;
    await expect(picker).toBeVisible();
    await expect.poll(() => pickerRequests.length).toBeGreaterThan(0);
    await expect(picker.locator('[data-photo-id]')).toHaveCount(0);
  } finally {
    release();
  }
  await expect(picker.locator('[data-photo-id]').first()).toBeVisible();
  await picker.getByRole('button', { name: '取消', exact: true }).click();
  await expect(trigger).toBeFocused();
});

test('album picker animates selection changes but not opening or resizing existing members', async ({
  page,
}) => {
  await mockApi(page, 12, [2, 0.6, 1.5]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/albums/album001');
  await page.evaluate(() => {
    document.addEventListener('transitionrun', (event) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.matches('[data-slot="photo-picker-scroll"] [data-selectable]') &&
        ['scale', 'clip-path'].includes(event.propertyName)
      ) {
        target.dataset['transitioned'] = 'true';
      }
    });
  });
  await page.getByRole('button', { name: '添加照片', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」' });
  const tile = picker.locator('[data-photo-id="p0000001"]');
  const preview = tile.locator('[data-selectable]');
  await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  await expect(preview).not.toHaveCSS('scale', 'none');
  const width = (await tile.boundingBox())!.width;
  await page.setViewportSize({ width: 720, height: 800 });
  await expect.poll(async () => (await tile.boundingBox())!.width).not.toBeCloseTo(width, 0);
  await expect
    .poll(async () => (await preview.boundingBox())!.width)
    .toBeCloseTo((await tile.boundingBox())!.width - 24, 0);
  await expect(picker.locator('[data-transitioned]')).toHaveCount(0);
  const toggle = tile.getByRole('button', { name: '照片 p0000001', exact: true });
  await toggle.click();
  await expect(preview).toHaveAttribute('data-transitioned', 'true');
  await expect(preview).toHaveCSS('scale', 'none');
  await preview.evaluate((el) => el.removeAttribute('data-transitioned'));
  await toggle.click();
  await expect(preview).toHaveAttribute('data-transitioned', 'true');
  await expect
    .poll(async () => (await preview.boundingBox())!.width)
    .toBeCloseTo((await tile.boundingBox())!.width - 24, 0);
  await preview.evaluate((el) => el.removeAttribute('data-transitioned'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(async () => (await preview.boundingBox())!.width).toBeCloseTo(width - 24, 0);
  await expect(picker.locator('[data-transitioned]')).toHaveCount(0);
});

test('album picker previews the whole library and keeps selection changes local', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { membership } = await mockApi(page, 35);
  membership.delete(photo(2).photoId);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { arrangement: 'square', photoSize: 400, photoSpacing: 8, photoRadius: 48 },
        version: 0,
      }),
    );
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '添加照片', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」' });
  await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const tile = picker.locator('[data-photo-id="p0000001"]');
  await expect(tile).toHaveCSS('border-radius', '48px');
  const grid = tile.locator('..');
  await expect(grid).toHaveCSS('gap', '8px');
  const width = (await grid.boundingBox())!.width;
  const columns = Math.floor((width + 8) / 168);
  expect((await tile.boundingBox())!.width).toBeCloseTo((width + 8) / columns - 8, 0);
  const trigger = tile.getByRole('button', { name: '预览照片 p0000001' });
  await tile.hover();
  await expect(trigger).toHaveCSS('opacity', '1');
  await trigger.hover();
  await expect(page.getByRole('tooltip', { name: '预览照片', exact: true })).toBeVisible();
  await trigger.click();
  const preview = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(preview).toBeFocused();
  await expect(preview.getByText('已选择：34', { exact: true })).toBeVisible();
  await expect(preview.getByRole('button', { name: '已选择' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('ArrowRight');
  await expect(preview.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  await expect(preview.getByRole('button', { name: '选择', exact: true })).toBeEnabled();
  await page.keyboard.press('Space');
  await expect(preview.getByRole('button', { name: '已选择' })).toBeVisible();
  await expect(preview.getByText('已选择：35', { exact: true })).toBeVisible();
  await page.keyboard.press('i');
  await expect(preview.getByRole('complementary')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview.getByRole('complementary')).toHaveCount(0);
  await page.keyboard.press('b');
  await expect(preview).toHaveCount(0);
  await expect(picker.getByRole('button', { name: '预览照片 p0000002' })).toBeFocused();
  await expect(page).toHaveURL(/\/albums\/album001$/);
  await expect(picker.getByRole('status')).toHaveText('将添加 1 张 · 移除 0 张');
  expect(membership.has(photo(2).photoId)).toBe(false);
  await picker.getByRole('button', { name: '保存更改' }).click();
  await expect(picker).toHaveCount(0);
  expect(membership.has(photo(2).photoId)).toBe(true);
});

test('album photo picker keeps monthly cross-page edits separate from gallery preferences', async ({
  page,
}) => {
  const { membership } = await mockApi(page, 35);
  membership.delete(photo(1).photoId);
  membership.delete(photo(31).photoId);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { timeline: 'day', order: 'asc', arrangement: 'grid', photoSize: 220 },
        version: 0,
      }),
    );
  });
  let payload: unknown;
  await page.route('**/api/v1/albums/album001/photos', async (route) => {
    if (route.request().method() === 'PATCH') payload = route.request().postDataJSON();
    await route.fallback();
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '添加照片', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
  await expect(picker).toHaveAttribute('data-morph-origin', 'toolbar');
  const select = (index: number) =>
    picker.getByRole('button', { name: `选择 ${photo(index).photoId}`, exact: true });
  await expect(select(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(select(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByRole('heading', { name: /2026.*1月/ })).toHaveCount(1);
  await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeDisabled();
  await select(2).click();
  await select(2).click();
  await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeDisabled();
  await select(1).click();
  await expect
    .poll(async () => {
      const loaded = await picker.getByRole('button', { name: /^照片 p/ }).count();
      if (loaded < 35) {
        await picker.locator('[data-slot="photo-picker-scroll"]').evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
      }
      return loaded;
    })
    .toBe(35);
  await select(31).click();
  await expect(select(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.getByRole('status')).toHaveText('将添加 2 张 · 移除 0 张');
  await picker.getByRole('button', { name: '保存更改', exact: true }).click();
  await expect(picker).toHaveCount(0);
  expect(payload).toEqual({
    addPhotoIds: [photo(1).photoId, photo(31).photoId],
    removePhotoIds: [],
  });
  expect(membership.size).toBe(35);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem('day-r-preferences')!).state),
  ).toMatchObject({ timeline: 'day', order: 'asc', arrangement: 'grid', photoSize: 220 });
});

touchTest(
  'selection preview follows the current photo across picker pages without scrolling the gallery',
  async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { membership } = await mockApi(page, 15);
    membership.clear();
    await page.goto('/albums/album001');
    await page
      .locator('[data-slot="empty-content"]')
      .getByRole('button', { name: '添加照片' })
      .tap();
    const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」' });
    await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(10);
    const previewTrigger = picker.getByRole('button', { name: '预览照片 p0000001', exact: true });
    await expect(previewTrigger).toHaveCSS('opacity', '1');
    const outerScroll = await page.evaluate(() => window.scrollY);
    await previewTrigger.tap();
    const preview = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(preview).toBeFocused();
    for (let index = 2; index <= 11; index++) {
      await page.keyboard.press('ArrowRight');
      await expect(preview.locator(`[data-viewer-image="${photo(index).photoId}"]`)).toBeAttached();
    }
    await expect(preview.locator('[data-slot="viewer-counter"]')).toHaveText('11 / 15');
    await preview.getByRole('button', { name: '选择', exact: true }).tap();
    await page.goBack();
    await expect(preview).toHaveCount(0);
    const scroll = picker.locator('[data-slot="photo-picker-scroll"]');
    await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const current = picker.getByRole('button', { name: '预览照片 p0000011' });
    await expect(current).toBeFocused();
    await expect(current).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(outerScroll);
    await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(15);
    await expect(picker.getByRole('button', { name: '选择 p0000011' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(membership.size).toBe(0);
  },
);

test('album photo picker toggles loaded groups and confirms bulk removal without editing unseen photos', async ({
  page,
}) => {
  const { membership } = await mockApi(page, 15);
  membership.delete(photo(1).photoId);
  membership.delete(photo(2).photoId);
  await page.setViewportSize({ width: 640, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { arrangement: 'grid', photoSize: 220 },
        version: 0,
      }),
    );
  });
  let payload: unknown;
  await page.route('**/api/v1/albums/album001/photos', async (route) => {
    if (route.request().method() === 'PATCH') payload = route.request().postDataJSON();
    return route.fallback();
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '添加照片', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
  const group = picker.getByRole('checkbox', { name: '选择分组 2026年1月', exact: true });
  await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(10);
  await expect(group.locator('[data-slot="group-indicator"]')).toHaveCSS('opacity', '1');
  await expect(group).toBeChecked({ indeterminate: true });
  await group.check();
  await expect(picker.getByRole('status')).toHaveText('将添加 2 张 · 移除 0 张');
  await group.uncheck();
  await expect(picker.getByRole('status')).toHaveText('将添加 0 张 · 移除 8 张');
  await picker.locator('[data-slot="photo-picker-scroll"]').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(15);
  await expect(picker.getByRole('button', { name: '选择 p0000015', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(picker.getByRole('status')).toHaveText('将添加 0 张 · 移除 8 张');
  const scroll = picker.locator('[data-slot="photo-picker-scroll"]');
  // WebKit can still adjust scroll anchoring as the next page settles.
  const beforeConfirmation = scroll.evaluate(
    (element) =>
      new Promise<number>((resolve) => {
        document.addEventListener('click', () => resolve(element.scrollTop), {
          once: true,
          capture: true,
        });
      }),
  );
  await picker.getByRole('button', { name: '保存更改', exact: true }).click();
  const position = await beforeConfirmation;
  expect(position).toBeGreaterThan(0);
  const confirmation = page.getByRole('dialog', { name: '从相册移除照片', exact: true });
  await expect(confirmation).toContainText('已有的 8 张照片');
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBe(position);
  await picker.getByRole('button', { name: '保存更改', exact: true }).click();
  expect(payload).toBeUndefined();
  await confirmation.getByRole('button', { name: '确认并保存', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  expect(payload).toEqual({
    addPhotoIds: [],
    removePhotoIds: Array.from({ length: 8 }, (_, index) => photo(index + 3).photoId),
  });
  expect([...membership]).toEqual(
    Array.from({ length: 5 }, (_, index) => photo(index + 11).photoId),
  );
});

test('album photo picker retries initial and next-page failures without losing membership edits', async ({
  page,
}) => {
  await mockApi(page, 15);
  let firstPageFails = true;
  let nextPageFails = true;
  await page.route('**/api/v1/albums/album001/photo-picker?**', async (route) => {
    const skip = Number(new URL(route.request().url()).searchParams.get('skip'));
    if (skip === 0 ? firstPageFails : nextPageFails) {
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: 'UNAVAILABLE',
            message: skip === 0 ? 'Picker first page failed' : 'Picker next page failed',
          },
        },
      });
    }
    return route.fallback();
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '添加照片', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
  await expect(picker.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(picker.getByText('还没有照片', { exact: true })).toHaveCount(0);
  firstPageFails = false;
  await picker.getByRole('button', { name: '重试', exact: true }).click();
  const first = picker.getByRole('button', { name: '选择 p0000001', exact: true });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await first.click();
  await picker.locator('[data-slot="photo-picker-scroll"]').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(picker.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(10);
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  nextPageFails = false;
  await picker.getByRole('button', { name: '重试', exact: true }).click();
  await expect(picker.getByRole('button', { name: /^照片 p/ })).toHaveCount(15);
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(picker.getByRole('button', { name: '选择 p0000015', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await picker.getByRole('button', { name: '取消', exact: true }).click();
  await page
    .getByRole('dialog', { name: '放弃更改', exact: true })
    .getByRole('button', { name: '放弃更改', exact: true })
    .click();
  await expect(picker).toHaveCount(0);
});

test('album photo picker confirms removals only on save and retains edits after failure', async ({
  page,
}) => {
  const { membership } = await mockApi(page, 3);
  membership.delete(photo(3).photoId);
  let saves = 0;
  let payload: unknown;
  await page.route('**/api/v1/albums/album001/photos', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    saves += 1;
    payload = route.request().postDataJSON();
    if (saves === 1)
      return route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL_SERVER_ERROR', message: 'Save failed; retry' } },
      });
    return route.fallback();
  });
  await page.goto('/albums/album001');
  const trigger = page.getByRole('button', { name: '添加照片', exact: true });
  await trigger.click();
  const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
  await picker.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await picker.getByRole('button', { name: '照片 p0000003', exact: true }).click();
  expect(saves).toBe(0);
  const save = picker.getByRole('button', { name: '保存更改', exact: true });
  await save.click();
  const confirmation = page.getByRole('dialog', { name: '从相册移除照片', exact: true });
  await expect(confirmation).toContainText('已有的 1 张照片');
  await expect(confirmation).toContainText('不会删除原始文件');
  await expect(confirmation).toHaveAttribute('data-morph-origin', 'toolbar');
  await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(1);
  await expect(confirmation.getByRole('heading')).toBeFocused();
  expect(saves).toBe(0);
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(save).toBeFocused();
  await save.click();
  await confirmation.getByRole('button', { name: '确认并保存', exact: true }).click();
  await expect(confirmation).toContainText('服务暂时不可用');
  await page.keyboard.press('Escape');
  await expect(save).toBeFocused();
  await expect(picker.getByRole('button', { name: '选择 p0000001', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(picker.getByRole('button', { name: '选择 p0000003', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(membership.has(photo(1).photoId)).toBe(true);
  await save.click();
  await confirmation.getByRole('button', { name: '确认并保存', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(payload).toEqual({ addPhotoIds: [photo(3).photoId], removePhotoIds: [photo(1).photoId] });
  expect([...membership].sort()).toEqual([photo(2).photoId, photo(3).photoId]);
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toHaveCount(0);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(3);
});

for (const [width, theme, material, reducedMotion] of [
  [1280, 'light', 'glass', 'no-preference'],
  [320, 'dark', 'solid', 'reduce'],
] as const) {
  test(`album photo picker supports empty albums and discard at ${width}px ${theme} ${material}`, async ({
    page,
  }) => {
    await installMotionClock(page);
    const { membership } = await mockApi(page, 3);
    membership.clear();
    await page.setViewportSize({ width, height: 812 });
    await page.emulateMedia({ reducedMotion });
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
    await page.goto('/albums/album001');
    await expect(page.getByText('从图库中添加照片或从本地上传照片。')).toBeVisible();
    await expect(page.locator('a[href="/settings/sources"]')).toBeVisible();
    const trigger = page
      .locator('[data-slot="empty-content"]')
      .getByRole('button', { name: '添加照片', exact: true });
    const shell = page.locator('[data-slot="shell-bar"]');
    const shellContent = page.locator('[data-slot="shell-content"]');
    const shellBox = (await shell.boundingBox())!;
    const opening = await sampleSurfaceMorph(page, () => trigger.click(), {
      surfaceSelector: '[data-slot="shell-surface"]',
      panelSelector: '[data-shell-panel]',
      contentSelector: '[data-slot="shell-content"]',
    });
    const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
    await expect(picker).toHaveAttribute('data-morph-origin', 'shell');
    await expect(shell).toHaveAttribute('data-expanded', 'true');
    await expect(shellContent).toHaveJSProperty('inert', true);
    const panelBox = (await picker.locator('[data-shell-panel]').boundingBox())!;
    if (reducedMotion === 'no-preference') {
      const expanding = opening.filter(
        (frame) => frame.panelHeight > 120 && frame.panelHeight < panelBox.height - 10,
      );
      expect(expanding.length).toBeGreaterThan(2);
      const settled = opening.at(-1)!;
      for (const key of ['headingInset', 'closeInset'] as const) {
        expect(
          Math.max(...expanding.map((frame) => Math.abs(frame[key] - settled[key]))),
        ).toBeLessThan(6);
      }
    }
    expect(Math.abs(panelBox.x + panelBox.width / 2 - width / 2)).toBeLessThanOrEqual(2);
    expect(
      Math.abs(panelBox.y + panelBox.height - shellBox.y - shellBox.height),
    ).toBeLessThanOrEqual(2);
    expect(
      opening.filter(
        (frame) =>
          Math.abs(frame.panelCenterX - width / 2) > 2 ||
          Math.abs(frame.textScale - 1) > 0.05 ||
          frame.closeOutside ||
          Math.abs(frame.closeScale - 1) > 0.05,
      ),
    ).toEqual([]);
    await picker.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const save = picker.getByRole('button', { name: '保存更改', exact: true });
    await expect(save).toBeEnabled();
    await expect(save).toBeInViewport();
    await save.focus();
    await expect(save).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const box = await picker.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await expect(page.locator('[data-slot="tooltip-content"]')).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '重置更改', exact: true })).toBeVisible();
    await save.press('Escape');
    const discard = page.getByRole('dialog', { name: '放弃更改', exact: true });
    await expect(discard).toHaveAttribute('data-morph-origin', 'shell');
    await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(1);
    await expect(discard.getByRole('heading')).toBeFocused();
    await expect(shell).toHaveAttribute('data-expanded', 'true');
    await discard.getByRole('button', { name: '取消', exact: true }).click();
    await expect(
      picker.getByRole('button', { name: '选择 p0000001', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    const reset = picker.getByRole('button', { name: '重置更改', exact: true });
    await expect(reset).toHaveAttribute('data-variant', 'ghost');
    await expect(reset.locator('svg.lucide-rotate-ccw')).toBeVisible();
    await reset.click();
    await expect(reset).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeDisabled();
    await picker.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    await picker.getByRole('button', { name: '取消', exact: true }).click();
    await discard.getByRole('button', { name: '放弃更改', exact: true }).click();
    await expect(discard).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(shell).toHaveAttribute('data-expanded', 'false');
    await expect(shellContent).toHaveJSProperty('inert', false);
    await expect(shellContent).toHaveCSS('opacity', '1');
    expect(membership.size).toBe(0);
    await trigger.click();
    await expect(
      picker.getByRole('button', { name: '选择 p0000001', exact: true }),
    ).toHaveAttribute('aria-pressed', 'false');
    await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeDisabled();
    await picker.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    await picker.getByRole('button', { name: '保存更改', exact: true }).click();
    await expect(picker).toHaveCount(0);
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  });
}

for (const [origin, arrangement] of [
  ['toolbar', 'rows'],
  ['toolbar', 'square'],
  ['shell', 'masonry'],
  ['shell', 'grid'],
] as const) {
  test(`resizes an open album picker in both directions: ${origin} ${arrangement}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { membership } = await mockApi(page, 12, [2, 0.6, 1.5]);
    if (origin === 'shell') membership.clear();
    else membership.delete(photo(2).photoId);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript((arrangement) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { arrangement, photoSize: 160 },
          version: 0,
        }),
      );
    }, arrangement);
    await page.goto('/albums/album001');
    const entry = page.locator(
      origin === 'shell' ? '[data-slot="empty-content"]' : '[data-slot="action-toolbar"]',
    );
    await entry.getByRole('button', { name: '添加照片', exact: true }).click();
    const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
    await expect(picker).toHaveAttribute('data-morph-origin', origin);
    await picker.getByRole('button', { name: '照片 p0000002', exact: true }).click();
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 320, height: 640 },
      { width: 1024, height: 812 },
      { width: 375, height: 667 },
    ]) {
      await page.setViewportSize(viewport);
      await expect
        .poll(() =>
          picker.evaluate((element) => {
            const panel = element.querySelector('[data-shell-panel], [data-toolbar-panel]')!;
            const body = element.querySelector('[data-slot="toolbar-panel-body"]')!;
            const scroll = element.querySelector('[data-slot="photo-picker-scroll"]')!;
            const bounds = panel.getBoundingClientRect();
            return Math.max(
              0,
              -bounds.left,
              bounds.right - window.innerWidth,
              body.scrollWidth - body.clientWidth,
              scroll.scrollWidth - scroll.clientWidth,
            );
          }),
        )
        .toBeLessThanOrEqual(1);
      await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeInViewport({
        ratio: 1,
      });
      await expect(picker.getByRole('button', { name: '上传照片', exact: true })).toBeInViewport({
        ratio: 1,
      });
      await expect(
        picker.getByRole('button', { name: '选择 p0000002', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
  });
}

for (const appearance of [
  { width: 1280, theme: 'light', material: 'glass', empty: false, origin: 'toolbar' },
  { width: 320, theme: 'dark', material: 'solid', empty: true, origin: 'shell' },
] as const) {
  test(`album add photos contains local upload without losing selection: ${appearance.width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: appearance.width, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, material }) => {
      localStorage.setItem('theme', theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { material, arrangement: 'grid', photoSize: 160 },
          version: 0,
        }),
      );
    }, appearance);
    const { membership } = await mockApi(page, 3);
    if (appearance.empty) membership.clear();
    else membership.delete(photo(2).photoId);
    let uploads = 0;
    await page.route('**/api/v1/photos/upload', async (route) => {
      uploads += 1;
      if (uploads === 1)
        return route.fulfill({
          status: 400,
          json: { error: { code: 'BAD_REQUEST', message: 'Destination is not writable' } },
        });
      return route.fallback();
    });
    await page.goto('/albums/album001');
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    const add = toolbar.getByRole('button', { name: '添加照片', exact: true });
    await expect(add.locator('svg')).toBeVisible();
    await expect(add.locator('span')).toHaveText('添加');
    await expect.poll(() => add.locator('span').isVisible()).toBe(appearance.width >= 640);
    await expect(page.getByRole('button', { name: '上传照片', exact: true })).toHaveCount(0);
    const trigger = appearance.empty
      ? page
          .locator('[data-slot="empty-content"]')
          .getByRole('button', { name: '添加照片', exact: true })
      : add;
    await trigger.click();
    const picker = page.getByRole('dialog', { name: '添加照片到「Weekend」', exact: true });
    await expect(picker).toHaveAttribute('data-morph-origin', appearance.origin);
    await expect(picker.getByRole('button', { name: '重置更改', exact: true })).toHaveCount(0);
    await picker.getByRole('button', { name: '照片 p0000002', exact: true }).click();
    await expect(picker.getByRole('status')).toHaveText('将添加 1 张 · 移除 0 张');
    await expect(picker.getByRole('button', { name: '重置更改', exact: true })).toBeVisible();
    const uploadButton = picker.getByRole('button', { name: '上传照片', exact: true });
    // Control the native picker handoff: Firefox may send cancel as soon as
    // Playwright intercepts a chooser, before the pending state can be observed.
    const input = page.locator('input[type="file"]');
    const openChooser = async (button: Locator) => {
      await input.evaluate((element) => {
        element.removeAttribute('data-chooser-open');
        element.addEventListener(
          'click',
          (event) => {
            event.preventDefault();
            element.setAttribute('data-chooser-open', 'true');
          },
          { once: true },
        );
      });
      await button.click();
      await expect(input).toHaveAttribute('data-chooser-open', 'true');
    };
    await openChooser(uploadButton);
    await expect(picker).toHaveCount(0);
    await input.dispatchEvent('cancel');
    await expect(picker).toBeVisible();
    await expect(
      picker.getByRole('button', { name: '选择 p0000002', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    const file = { name: 'test.avif', mimeType: 'image/avif', buffer: smallAvif };
    await openChooser(uploadButton);
    await expect(picker).toHaveCount(0);
    await input.setInputFiles(file);
    const upload = page.getByRole('dialog', { name: '上传照片', exact: true });
    await expect(upload).toHaveAttribute('data-morph-origin', 'shell');
    await expect(page.locator('[data-slot="shell-bar"]')).toHaveAttribute('data-expanded', 'true');
    await upload.getByRole('button', { name: '取消', exact: true }).click();
    await expect(upload).toHaveCount(0);
    await expect(picker).toBeVisible();
    await expect(picker.locator(':focus')).toBeVisible();
    await expect(
      picker.getByRole('button', { name: '选择 p0000002', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await openChooser(uploadButton);
    await input.setInputFiles(file);
    await expect(upload.getByRole('combobox', { name: '保存位置' })).toHaveText('photos');
    await openChooser(upload.getByRole('button', { name: '更改照片', exact: true }));
    await input.setInputFiles(file);
    await expect(upload).toBeVisible();
    await upload.getByRole('button', { name: '上传 1 张照片', exact: true }).click();
    await expect(upload.getByRole('alert')).toContainText('请求无效');
    await expect(upload.getByRole('combobox', { name: '保存位置' })).toHaveText('photos');
    const submitted = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/photos/upload'),
    );
    await upload.getByRole('button', { name: '上传 1 张照片', exact: true }).click();
    const request = await submitted;
    const payload = request.postDataBuffer();
    if (!payload) throw new Error('Missing multipart upload body');
    const fields = await new Response(new Uint8Array(payload), {
      headers: { 'content-type': request.headers()['content-type'] },
    }).formData();
    expect(fields.get('albumIds')).toBe('["album001"]');
    expect(fields.get('targetDir')).toBe('/photos');
    expect(fields.getAll('files')).toHaveLength(1);
    await expect(upload).toHaveCount(0);
    await expect(picker).toBeVisible();
    await expect(picker.locator(':focus')).toBeVisible();
    await expect(
      picker.getByRole('button', { name: '选择 p0000002', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(picker.getByRole('button', { name: '保存更改', exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      appearance.width,
    );
    await picker.getByRole('button', { name: '取消', exact: true }).click();
    await page
      .getByRole('dialog', { name: '放弃更改', exact: true })
      .getByRole('button', { name: '放弃更改', exact: true })
      .click();
    await expect(picker).toHaveCount(0);
    expect(uploads).toBe(2);
    expect(membership.has(photo(2).photoId)).toBe(false);
  });
}

test('album photo picker fits beside the filter sidebar and aligns with its toolbar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await mockApi(page);
  await page.goto('/albums/album001');
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
  await toolbar.getByRole('button', { name: '添加照片', exact: true }).click();
  await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const bar = (await toolbar.boundingBox())!;
  const box = (await page.getByRole('dialog').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeCloseTo(bar.x + bar.width, 0);
});
