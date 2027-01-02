import { expect, test, type Page } from '@playwright/test';

import { touchTest } from './support/fixtures';
import { enterTouchSelection, expectCenteredIllustration } from './support/helpers';
import { date, mockApi } from './support/mock-api';

function scrimStrength(page: Page) {
  return page
    .locator('[data-slot="page-header"]')
    .evaluate((header) =>
      Number(getComputedStyle(header, '::before').getPropertyValue('--scrim-strength')),
    );
}

touchTest(
  'Shell stays bottom anchored while mobile browser controls change height',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 744 });
    await mockApi(page, 40);
    await page.goto('/photos');
    const dock = page.locator('[data-slot="shell-dock"]');
    const gap = () => dock.evaluate((el) => window.innerHeight - el.getBoundingClientRect().bottom);
    const rest = await gap();
    const gaps = [];
    for (const height of [808, 744]) {
      // Emulate the interval when the viewport moves before the fixed layer is resized.
      await dock.evaluate((el) => {
        el.parentElement!.style.height = `${window.innerHeight}px`;
      });
      await page.setViewportSize({ width: 390, height });
      gaps.push(await gap());
      await dock.evaluate((el) => el.parentElement!.style.removeProperty('height'));
      gaps.push(await gap());
    }
    expect(gaps).toEqual([rest, rest, rest, rest]);
  },
);

test('immersive browsing uses scroll thresholds and independent edge reveals', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 480 });
  await mockApi(page, 40);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id]').first()).toBeVisible();
  const header = page.locator('main header');
  const title = header.locator('h1').locator('../..');
  const dock = page.locator('[data-slot="shell-dock"]');
  const scroll = (y: number) => page.evaluate((top) => window.scrollTo(0, top), y);
  await page.mouse.move(450, 240);
  await scroll(79);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(79);
  await expect(title).toHaveCSS('opacity', '1');
  await scroll(80);
  await expect(title).toHaveCSS('opacity', '0');
  await expect(dock).toHaveCSS('opacity', '0');
  await expect(header).toHaveCSS('pointer-events', 'none');
  await expect(dock).toHaveCSS('pointer-events', 'none');
  const reveal = header.evaluate(async (element) => {
    const title = element.querySelector('h1')!.parentElement!.parentElement!;
    const frames = [];
    const start = performance.now();
    do {
      await new Promise(requestAnimationFrame);
      frames.push({
        header: Number(getComputedStyle(element).opacity),
        title: Number(getComputedStyle(title).opacity),
        scrim: Number(getComputedStyle(element, '::before').opacity),
      });
    } while (performance.now() - start < 500);
    return frames;
  });
  await page.mouse.move(450, 24);
  await expect(title).toHaveCSS('opacity', '1');
  const frames = await reveal;
  expect(frames.some(({ title }) => title > 0 && title < 1)).toBe(true);
  expect(
    frames.every(({ header, title, scrim }) => header === 1 && Math.abs(title - scrim) < 0.01),
  ).toBe(true);
  await expect(dock).toHaveCSS('opacity', '0');
  await page.mouse.move(450, 440);
  await expect(dock).toHaveCSS('opacity', '1');
  await expect(title).toHaveCSS('opacity', '0');
  await page.mouse.move(450, 240);
  await expect(dock).toHaveCSS('opacity', '0');
  await scroll(49);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(49);
  await expect(title).toHaveCSS('opacity', '0');
  await scroll(48);
  await expect(title).toHaveCSS('opacity', '1');
  await expect(dock).toHaveCSS('opacity', '1');
  await scroll(200);
  await expect(dock).toHaveCSS('opacity', '0');
  await page.keyboard.press('/');
  await expect(dock.locator('input')).toBeFocused();
  await expect(dock).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await scroll(0);
  await expect(title).toHaveCSS('opacity', '1');
});

test('immersive browsing keeps keyboard, selection and other pages usable', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 480 });
  await mockApi(page, 40);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id]').first()).toBeVisible();
  const header = page.locator('main header');
  const title = header.locator('h1').locator('../..');
  const dock = page.locator('[data-slot="shell-dock"]');
  await page.mouse.move(450, 240);
  await page.evaluate(() => window.scrollTo(0, 120));
  await expect(title).toHaveCSS('opacity', '0');
  await page.keyboard.press('l');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(title).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(header.getByRole('button', { name: '照片布局' })).toBeFocused();
  await expect(title).toHaveCSS('opacity', '1');
  await page.getByRole('button', { name: '选择 p0000005', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 480));
  await expect(title).toHaveCSS('opacity', '1');
  await expect(dock).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(header.getByRole('button', { name: '照片布局' })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(dock).toHaveCSS('opacity', '0');
  await page.keyboard.press(',');
  await expect(page).toHaveURL(/\/settings$/);
  await expect(dock).toHaveCSS('opacity', '1');
});

test('immersive browsing reveals new issues once without moving reduced-motion controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 40);
  let failed = false;
  const task = {
    taskId: 'scan0001',
    type: 'scan',
    total: 1,
    processed: 0,
    success: 0,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  };
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill({
      json: {
        tasks: failed ? [] : [{ ...task, status: 'running' }],
        finished: failed ? [{ ...task, status: 'failed', failed: 1, processed: 1 }] : [],
        completionCursor: date,
      },
    }),
  );
  await page.goto('/photos');
  const bar = page.locator('[data-slot="task-bar"]');
  const dock = page.locator('[data-slot="shell-dock"]');
  await expect(bar).toHaveAttribute('data-task-status', 'running');
  await expect(page.locator('[data-photo-id]').first()).toBeVisible();
  const before = await dock.boundingBox();
  await page.evaluate(() => window.scrollTo(0, 200));
  await expect(dock).toHaveCSS('opacity', '0');
  expect(await dock.boundingBox()).toEqual(before);
  failed = true;
  await expect(bar).toHaveAttribute('data-task-status', 'failed');
  await expect(dock).toHaveCSS('opacity', '1');
  await expect(page.locator('main header')).toHaveCSS('pointer-events', 'none');
  await expect(dock).toHaveCSS('opacity', '0', { timeout: 6000 });
  await page.keyboard.press('j');
  await expect(page.getByRole('dialog', { name: '任务动态' })).toBeVisible();
  await expect(dock).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(dock).toHaveCSS('opacity', '1');
});

test('the header scrim stays hidden on short galleries', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1000 });
  await mockApi(page, 1);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id]')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
    true,
  );
  expect(await scrimStrength(page)).toBe(0);
});

test('settings and explore share the sticky header scrim on narrow screens', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 375, height: 320 });
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { material: 'solid' }, version: 0 }),
    );
  });
  for (const [path, heading] of [
    ['/settings/appearance', '界面与偏好'],
    ['/explore', '暂无可探索的地点和人物'],
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    const header = page.locator('[data-slot="page-header"]');
    await expect.poll(() => scrimStrength(page)).toBe(0);
    await page.evaluate(() => window.scrollTo(0, 80));
    await expect.poll(() => scrimStrength(page)).toBe(1);
    expect((await header.boundingBox())!.y).toBeCloseTo(0, 0);
    expect(
      await header.evaluate((el) => getComputedStyle(el, '::before').backdropFilter),
    ).toContain('blur');
  }
});

test('the gallery scrim follows scroll distance and reduced motion', async ({ page }) => {
  await mockApi(page, 80);
  await page.setViewportSize({ width: 900, height: 480 });
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id]').first()).toBeVisible();
  const strength = () => scrimStrength(page);
  await expect.poll(strength).toBe(0);
  await page.evaluate(() => window.scrollTo(0, 18));
  await expect.poll(strength).toBeGreaterThan(0);
  expect(await strength()).toBeLessThan(1);
  await page.evaluate(() => window.scrollTo(0, 36));
  await expect.poll(strength).toBe(1);
  await page.evaluate(() => window.scrollTo(0, 1));
  await expect.poll(strength).toBeLessThan(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(strength).toBe(1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(strength).toBe(0);
});

test('refresh and shell navigation skip the startup label and keep thumbnails covered', async ({
  page,
}) => {
  const { membership } = await mockApi(page, 20);
  membership.clear();
  membership.add('p0000001');
  await page.goto('/photos');
  const response = await page.reload();
  expect(await response?.text()).not.toContain('DayR…');
  const tiles = page.locator('[data-photo-id]');
  await expect(tiles).toHaveCount(20);
  await expect(page.getByRole('main')).toHaveCSS('padding-bottom', '0px');
  await expect(tiles.first().locator('img')).toHaveAttribute('loading', 'eager');
  const shell = await page.locator('[data-slot="shell-bar"]').elementHandle();
  for (const path of ['/settings', '/explore', '/photos', '/albums']) {
    await page.locator(`[data-slot="shell-bar"] a[href="${path}"]`).click();
    await expect(page).toHaveURL(path);
    expect(await shell.evaluate((element) => element.isConnected)).toBe(true);
  }

  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/albums/album001', async (route) => {
    await pending;
    await route.fallback();
  });
  await page.evaluate(() => {
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (![...record.removedNodes].some((node) => node instanceof HTMLCanvasElement)) continue;
        if (!(record.target instanceof Element) || !record.target.closest('[data-photo-id]'))
          continue;
        const image = record.target.querySelector('img');
        if (!image) continue;
        document.body.dataset.swapOpacity = getComputedStyle(image).opacity;
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  try {
    await page.locator('a[href="/albums/album001"]').first().click();
    await expect(tiles).toHaveCount(1);
    await expect(tiles.locator('img')).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute('data-swap-opacity', '1');
  } finally {
    release();
  }
});

test('empty library keeps English actions visible and artwork static with reduced motion', async ({
  page,
}) => {
  await mockApi(page, 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en', material: 'solid' }, version: 0 }),
    );
  });
  await page.goto('/photos');
  const art = page.locator('[data-illustration="photos"]');
  await expect(art).toBeVisible();
  await expect(art).toHaveAttribute('aria-hidden', 'true');
  expect(await art.evaluate((svg) => svg.getAnimations({ subtree: true }).length)).toBe(0);
  const actions = page.locator('[data-slot="empty-content"]');
  await expect(actions.getByRole('button', { name: 'Upload photos' })).toBeInViewport({ ratio: 1 });
  await expect(actions.getByRole('link', { name: 'Settings' })).toBeInViewport({ ratio: 1 });
  await expectCenteredIllustration(page);
  await page.setViewportSize({ width: 568, height: 260 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const bar = await page.locator('[data-slot="shell-bar"]').boundingBox();
  const buttons = await actions.boundingBox();
  expect(buttons!.y + buttons!.height).toBeLessThan(bar!.y);
});

test('empty album list opens creation from the Shell and restores focus', async ({ page }) => {
  await mockApi(page, 0);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/albums?**', async (route) => {
    await pending;
    await route.fulfill({ json: { total: 0, skip: 0, take: 40, groups: [] } });
  });
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const create = toolbar.getByRole('button', { name: '新建相册' });
  const grouping = toolbar.getByRole('combobox', { name: '相册分组' });
  try {
    await page.goto('/albums');
    await expect(create).toBeDisabled();
    await expect(grouping).toBeDisabled();
  } finally {
    release();
  }
  const trigger = page.getByRole('button', { name: '新建相册', exact: true }).last();
  await expect(page.getByRole('heading', { name: '创建你的第一个相册' })).toBeVisible();
  await expect(create).toBeEnabled();
  await expect(grouping).toBeDisabled();
  await expect(page.locator('[data-illustration="albums"]')).toBeVisible();
  await expectCenteredIllustration(page);
  await expect(trigger).toHaveAttribute('data-variant', 'default');
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '新建相册' });
  await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
  await expect(dialog.getByRole('button', { name: '保存' })).toBeDisabled();
  const title = dialog.getByLabel('相册名称');
  await title.fill('   ');
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(title).toHaveAccessibleDescription('请输入 1-64 个字符的相册名称。');
  await title.fill('Travel');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(trigger).toBeFocused();
  await page.unroute('**/api/v1/albums?**');
  await trigger.click();
  await title.fill('Travel');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(page).toHaveURL(/\/albums\/album002$/);
  await expect(page.getByRole('heading', { name: 'Travel', exact: true })).toBeVisible();
});

for (const path of ['/photos', '/albums/album001', '/search?q=img']) {
  test(`empty gallery disables presentation controls and re-enables them after reset in ${path}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page, 2);
    await page.goto(path);
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    const layout = toolbar.getByRole('button', { name: '照片布局', exact: true });
    const sort = toolbar.getByRole('button', { name: '排序和分组', exact: true });
    const grouping = page.getByRole('group', { name: '时间分组' });
    await expect(grouping).toBeVisible();
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
    await expect(layout).toBeEnabled();
    await expect(sort).toBeEnabled();
    await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
    const filters = page.getByRole('complementary', { name: '筛选照片' });
    await filters.getByRole('radio', { name: '5 星', exact: true }).click();
    await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(0);
    const gallery = page.locator('[data-slot="photo-gallery"]');
    const art = gallery.locator('[data-illustration="search"]');
    await expect(art).toBeVisible();
    await expect
      .poll(async () => {
        const area = await gallery.boundingBox();
        const image = await art.boundingBox();
        return Math.abs(area!.x + area!.width / 2 - image!.x - image!.width / 2);
      })
      .toBeLessThan(1);
    await expect(layout).toBeDisabled();
    await expect(sort).toBeDisabled();
    await expect(toolbar.getByRole('button', { name: /^筛选照片/ })).toBeEnabled();
    await filters.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(grouping).toHaveCount(0);
    await expect(page.locator('[data-illustration="search"]')).toBeVisible();
    await expectCenteredIllustration(page, page.locator('main output[aria-live="polite"]').first());
    const reset = page.getByRole('button', {
      name: path.startsWith('/search') ? '重置筛选' : '重置全部筛选',
      exact: true,
    });
    await reset.click();
    await expect(grouping).toBeVisible();
    await expect(page.locator('[data-illustration]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
    await expect(layout).toBeEnabled();
    await expect(sort).toBeEnabled();
    if (path.startsWith('/search')) await expect(page).toHaveURL(/\/search\?q=img$/);
  });
}

test('X focuses photos, vertical navigation and Enter preview preserve selection', async ({
  page,
}) => {
  await mockApi(page, 30);
  await page.goto('/photos');
  const tiles = page.locator('[data-photo-action]');
  await expect(tiles.first()).toBeVisible();
  await page.keyboard.press('x');
  await expect(tiles.first()).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  const target = page.locator('[data-photo-action]:focus');
  expect((await target.boundingBox())!.y).toBeGreaterThan((await tiles.first().boundingBox())!.y);
  await expect(target).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.getByRole('button', { name: '选择', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(target).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('ArrowUp');
  await expect(tiles.first()).toBeFocused();
  await expect(tiles.first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('x');
  await expect(tiles.first()).not.toHaveAttribute('aria-pressed');
  await tiles.first().press('Shift+ArrowDown');
  await expect(target).toHaveAttribute('aria-pressed', 'true');
  await expect(tiles.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+ArrowUp');
  await expect(tiles.first()).toBeFocused();
  await expect(page.locator('[data-photo-action][aria-pressed="true"]')).toHaveCount(1);
});

test('Shift clicks and arrows share a reversible range without losing earlier picks', async ({
  page,
}) => {
  await mockApi(page, 8);
  await page.goto('/photos');
  const photo = (index: number) =>
    page.getByRole('button', { name: `照片 p000000${index}`, exact: true });
  const selected = page.locator('[data-photo-action][aria-pressed="true"]');
  await photo(1).press('Space');
  await photo(4).click();
  await photo(7).click({ modifiers: ['Shift'] });
  await expect(selected).toHaveCount(5);
  await photo(7).press('Shift+ArrowLeft');
  await expect(photo(6)).toBeFocused();
  await expect(selected).toHaveCount(4);
  await expect(photo(7)).toHaveAttribute('aria-pressed', 'false');
  await photo(2).click({ modifiers: ['Shift'] });
  await expect(selected).toHaveCount(4);
  await expect(photo(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(photo(5)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await photo(3).press('Shift+ArrowRight');
  await expect(selected).toHaveCount(2);
  await expect(photo(4)).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('thumbnail keys move focus without opening or changing selection', async ({ page }) => {
  await mockApi(page, 4);
  await page.goto('/photos');
  const photo = (index: number) =>
    page.getByRole('button', { name: `照片 p000000${index}`, exact: true });
  await photo(1).focus();
  await expect(page).toHaveTitle('照片 · DayR');
  await page.keyboard.press('ArrowLeft');
  await expect(photo(1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(photo(2)).toBeFocused();
  await page.keyboard.press('Alt+ArrowRight');
  await expect(photo(2)).toBeFocused();
  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: '键盘快捷键' });
  await expect(help.getByText('跳到已加载的首张或末张照片')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(photo(2)).toBeFocused();
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await expect(photo(2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  await expect(photo(4)).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(photo(3)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(photo(1)).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: '已选择：1' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

touchTest(
  'Back closes selection preview at the displayed album photo without losing selection',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 740 });
    await mockApi(page, 40);
    await page.goto('/albums');
    await page.getByRole('link', { name: /Weekend/ }).click();
    await enterTouchSelection(page);
    const select = page.getByRole('button', { name: '选择 p0000009', exact: true });
    await select.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await select.tap();
    const trigger = page.getByRole('button', { name: '预览照片 p0000009' });
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(0);
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await trigger.tap();
    const toolbar = viewer.locator('[data-slot="action-toolbar"]');
    const pick = toolbar.getByRole('button').first();
    await expect(pick).toHaveAccessibleName('已选择');
    await expect(pick).toHaveText('');
    await expect(pick).toBeInViewport({ ratio: 1 });
    await expect(toolbar.getByRole('button', { name: '更多操作', exact: true })).toBeInViewport({
      ratio: 1,
    });
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(toolbar).toBeInViewport({ ratio: 1 });
    const back = viewer.getByRole('button', { name: '返回', exact: true });
    const backBounds = await back.boundingBox();
    expect((await toolbar.boundingBox())!.x).toBeGreaterThanOrEqual(
      backBounds!.x + backBounds!.width,
    );
    expect((await toolbar.boundingBox())!.height).toBeLessThan(50);
    await pick.tap();
    await expect(pick).toHaveAttribute('aria-pressed', 'false');
    const count = viewer.getByRole('status').filter({ hasText: '已选择：' });
    await expect(count).toHaveText('已选择：0');
    await pick.tap();
    await expect(pick).toHaveAttribute('aria-pressed', 'true');
    await expect(count).toHaveText('已选择：1');
    await expect(count).toBeInViewport({ ratio: 1 });
    const counter = viewer.locator('[data-slot="viewer-counter"]');
    expect((await count.boundingBox())!.y).toBeCloseTo((await counter.boundingBox())!.y, 0);
    await expect(viewer.locator('[data-viewer-image][data-fitted="true"]')).toBeVisible();
    await page.touchscreen.tap(160, 284);
    await expect(count).toHaveCSS('opacity', '0');
    await expect(viewer.locator('header')).toHaveCSS('opacity', '0');
    await page.touchscreen.tap(160, 284);
    await expect(count).toHaveCSS('opacity', '1');
    await page.setViewportSize({ width: 390, height: 740 });
    await viewer.getByRole('button', { name: '下一张' }).tap();
    await expect(viewer.locator('[data-viewer-image="p0000010"]')).toBeVisible();
    await page.goBack();
    await expect(viewer).toHaveCount(0);
    await expect(page).toHaveURL(/\/albums\/album001$/);
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    const current = page.getByRole('button', { name: '预览照片 p0000010' });
    await expect(current).toBeInViewport({ ratio: 1 });
    await expect(current).toBeFocused();
    const returned = await page.evaluate(() => scrollY);
    await current.tap();
    await viewer.getByRole('button', { name: '返回', exact: true }).tap();
    await expect(viewer).toHaveCount(0);
    expect(await page.evaluate(() => scrollY)).toBe(returned);
    await page.goBack();
    await expect(page).toHaveURL(/\/albums$/);
  },
);

test('gallery viewer keeps single-photo actions when reopened after a Space pick', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.goto('/photos');
  const first = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await first.press('Enter');
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toBeVisible();
  await expect(viewer.getByRole('button', { name: '选择', exact: true })).toHaveCount(0);
  await page.keyboard.press('Space');
  const toolbar = viewer.locator('[data-slot="action-toolbar"]');
  const picked = toolbar.getByRole('button').first();
  await expect(picked).toHaveAccessibleName('已选择');
  await expect(picked).toHaveAttribute('aria-pressed', 'true');
  await expect(viewer.locator('header').getByRole('status')).toHaveText('已选择：1');
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(viewer).toBeFocused();
  await expect(viewer.getByRole('button', { name: '移入回收站' })).toBeEnabled();
  await expect(viewer.getByRole('button', { name: '下载原图' })).toBeEnabled();
  await expect(picked).toHaveAccessibleName('已选择');
  await expect(picked).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await expect(toolbar.getByRole('button', { name: /^(已)?选择$/ })).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(viewer.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  await expect(viewer).toHaveAccessibleDescription('照片 p0000002');
  await page.keyboard.press('Space');
  await expect(picked).toHaveAttribute('aria-pressed', 'true');
  const write = page.waitForRequest('**/photos/p0000002/attributes');
  await page.keyboard.press('5');
  expect((await write).postDataJSON()).toEqual({ rating: 5 });
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole('button', { name: '选择 p0000001' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByRole('button', { name: '选择 p0000002' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page).toHaveURL(/\/photos$/);
});

test('explicit selection keeps the viewer toggle at zero without moving other actions', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos');
  const first = page.locator('[data-photo-action]').first();
  await expect(first).toBeVisible();
  await page.keyboard.press('x');
  await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  const toolbar = page.locator('[data-slot="viewer-header"] [data-slot="action-toolbar"]');
  const pick = toolbar.getByRole('button').first();
  await expect(pick).toHaveAccessibleName('选择');
  await expect(pick).toBeEnabled();
  await expect(pick.locator('svg')).toBeVisible();
  await expect(pick.getByText('选择', { exact: true })).toBeVisible();
  const count = page.locator('[data-slot="viewer-header"]').getByRole('status');
  await expect(count).toHaveText('已选择：0');
  const width = (await toolbar.boundingBox())!.width;
  await pick.click();
  await expect(pick).toHaveAccessibleName('已选择');
  await expect(pick.getByText('已选择')).toBeVisible();
  await expect(count).toHaveText('已选择：1');
  expect((await toolbar.boundingBox())!.width).toBe(width);
  await pick.click();
  await expect(pick).toHaveAccessibleName('选择');
  await expect(pick).toHaveAttribute('aria-pressed', 'false');
  await expect(count).toHaveText('已选择：0');
});

test('trashing from selection preview advances without losing other picks', async ({ page }) => {
  await mockApi(page, 3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001' }).click();
  await page.getByRole('button', { name: '选择 p0000003' }).click();
  await page.getByRole('button', { name: '预览照片 p0000001' }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await viewer.getByRole('button', { name: '移入回收站', exact: true }).click();
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  await expect(viewer.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: '已选择：1' })).toBeVisible();
  await expect(page.getByRole('button', { name: '选择 p0000003' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('clears photo selection when leaving the gallery and navigating back', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await expect(page.getByText('已选择：1', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '相册', exact: true }).click();
  await expect(page.getByRole('heading', { name: '相册', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
  await expect(page.getByText(/^已选择/)).toHaveCount(0);
});

touchTest(
  'holding a photo selects once without interfering with scrolling or taps',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 720 });
    await page.clock.install();
    await mockApi(page, 10);
    await page.goto('/photos');
    const tile = page.getByRole('button', { name: '照片 p0000001', exact: true });
    await expect(tile).toBeVisible();
    const touch = { pointerType: 'touch', isPrimary: true, clientX: 80, clientY: 160 };
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
    for (const cancel of ['pointermove', 'pointercancel', 'pointerdown']) {
      await tile.dispatchEvent('pointerdown', touch);
      await tile.dispatchEvent(cancel, {
        ...touch,
        clientY: 180,
        isPrimary: cancel !== 'pointerdown',
      });
      await page.clock.runFor(500);
      await expect(tile).not.toHaveAttribute('aria-pressed');
    }
    await tile.dispatchEvent('pointerdown', touch);
    await page.clock.runFor(449);
    await expect(tile).not.toHaveAttribute('aria-pressed');
    await page.clock.runFor(1);
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await tile.dispatchEvent('pointerup', touch);
    await tile.dispatchEvent('click', { detail: 1 });
    await page.clock.resume();
    await expect(tile).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await tile.tap();
    await expect(tile).not.toHaveAttribute('aria-pressed');
    await tile.tap();
    await expect(page.getByRole('dialog')).toBeVisible();
  },
);

touchTest(
  'phone photo size respects saved changes and resets to the phone default',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await page.goto('/photos');
    const layout = page.getByRole('button', { name: '照片布局', exact: true });
    const size = page.getByRole('slider', { name: '照片大小', exact: true });
    await layout.tap();
    await expect(size).toHaveAttribute('aria-valuenow', '180');
    await size.press('ArrowRight');
    await expect(size).toHaveAttribute('aria-valuenow', '200');
    await page.reload();
    await layout.tap();
    await expect(size).toHaveAttribute('aria-valuenow', '200');
    await page.getByRole('button', { name: '重置布局', exact: true }).tap();
    await expect(size).toHaveAttribute('aria-valuenow', '180');
  },
);

touchTest('search results offer selection through the touch More menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto('/search?q=img');
  await enterTouchSelection(page);
  await expect(page.getByRole('button', { name: '选择 p0000001' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

touchTest(
  'wide touch screens expose photo, date and album actions without hover',
  async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.addInitScript(() => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { timeline: 'month' }, version: 0 }),
      );
    });
    await mockApi(page, 6);
    await page.goto('/photos');
    const select = page.getByRole('button', { name: '选择 p0000001', exact: true });
    await expect(select).toBeHidden();
    await expect(page.getByRole('button', { name: '选择', exact: true })).toHaveCount(0);
    await enterTouchSelection(page);
    await expect(select).toHaveAttribute('aria-pressed', 'false');
    await expect(select).toHaveCSS('opacity', '1');
    await expect(page.locator('[data-slot="group-indicator"]').first()).toHaveCSS('opacity', '1');
    const bounds = (await select.boundingBox())!;
    expect(Math.min(bounds.width, bounds.height)).toBeGreaterThanOrEqual(32);
    await page.touchscreen.tap(bounds.x + 4, bounds.y + bounds.height / 2);
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: '预览照片 p0000001' })).toHaveCSS('opacity', '1');
    await page.goto('/albums');
    const more = page.getByRole('button', { name: '更多操作', exact: true });
    await expect(more.locator('../..')).toHaveCSS('opacity', '1');
    await more.tap();
    await expect(page.getByRole('menu')).toBeVisible();
  },
);

touchTest('favorite markers stay above the dock and are read-only on touch', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: {
          arrangement: 'grid',
          photoSize: 220,
          immersiveBrowsing: false,
          material: 'solid',
          showFavoriteIndicators: true,
        },
        version: 0,
      }),
    );
  });
  await mockApi(page, 10);
  await page.goto('/photos');
  const last = page.locator('[data-photo-id="p0000009"]');
  const select = async () => {
    await enterTouchSelection(page);
    await last.getByRole('button', { name: '选择 p0000009' }).tap();
    await page.locator('main header').getByRole('button', { name: '更多操作' }).tap();
  };
  await select();
  await page.getByRole('menuitem', { name: '添加到收藏' }).tap();
  const marker = last.getByLabel('已收藏', { exact: true });
  await expect(marker).toBeVisible();
  await expect(last.getByRole('button', { name: /收藏/ })).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const dock = page.locator('[data-slot="shell-surface"]');
  const bounds = (await last.boundingBox())!;
  expect(bounds.y + bounds.height).toBeLessThan((await dock.boundingBox())!.y);
  await select();
  await page.getByRole('menuitem', { name: '取消收藏' }).tap();
  await expect(marker).toHaveCount(0);
});

touchTest(
  'selection lets users scroll past the dock without automatically scrolling',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { arrangement: 'grid', photoSize: 220, immersiveBrowsing: false },
          version: 0,
        }),
      );
    });
    await mockApi(page, 10);
    await page.goto('/photos');
    const last = page.locator('[data-photo-id="p0000009"]');
    await expect(last).toBeVisible();
    const topGap = await page.evaluate(() => {
      const first = document.querySelector('[data-photo-id]')!;
      const toolbar = document.querySelector('main header [data-slot="toolbar-surface"]')!;
      return first.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom;
    });
    await page.evaluate(() => window.scrollTo(0, 150));
    const clear = page.getByRole('button', { name: '取消选择', exact: true });
    await enterTouchSelection(page);
    expect(await page.evaluate(() => window.scrollY)).toBe(150);
    await clear.tap();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bottom = await page.evaluate(() => window.scrollY);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await expect
      .poll(() => last.evaluate((tile) => tile.getBoundingClientRect().bottom))
      .toBeCloseTo(640, 0);
    await enterTouchSelection(page);
    const select = last.getByRole('button', { name: '选择 p0000009', exact: true });
    await select.tap();
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.scrollY)).toBe(bottom);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const dock = page.locator('[data-slot="shell-surface"]');
    const bounds = (await last.boundingBox())!;
    expect((await dock.boundingBox())!.y - bounds.y - bounds.height).toBeCloseTo(topGap, 0);
    await last.getByRole('button', { name: '预览照片 p0000009', exact: true }).tap();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(viewer).toBeVisible();
    await viewer.getByRole('button', { name: '返回', exact: true }).tap();
    await expect(viewer).toHaveCount(0);
    await select.tap();
    await clear.tap();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
      .toBe(height);
  },
);

test('keeps loaded-photo selection in the toolbar and adapts upload to viewport width', async ({
  page,
}) => {
  const pagination = await mockApi(page, (take) => take);
  await page.goto('/photos');
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const uploadLabel = toolbar
    .getByRole('button', { name: '上传照片', exact: true })
    .locator('span');
  await expect(uploadLabel).toBeVisible();
  await expect(uploadLabel).toHaveText('上传');
  await expect(toolbar.getByRole('button', { name: '上传照片', exact: true })).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)',
  );
  await toolbar.getByRole('button', { name: '上传照片', exact: true }).hover();
  await expect(page.getByRole('tooltip', { name: '上传照片', exact: true })).toBeVisible();
  await expect(toolbar.getByRole('button')).toHaveCount(5);
  await expect(toolbar.getByRole('button', { name: '更多操作' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(pagination.pageSize);
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: /^筛选照片/, includeHidden: true })).toHaveCount(
    0,
  );
  await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: '筛选照片', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(uploadLabel).toBeHidden();
  await expect(toolbar.getByRole('button', { name: '上传照片', exact: true })).toBeVisible();
  const tile = page.locator('[data-photo-id="p0000001"]');
  const selectPhoto = tile.getByRole('button', { name: '选择 p0000001', exact: true });
  await expect(selectPhoto).toBeVisible();
  const tileBounds = (await tile.boundingBox())!;
  const indicator = (await selectPhoto
    .locator('[data-slot="photo-selection-indicator"]')
    .boundingBox())!;
  expect(indicator.width).toBe(16);
  expect(indicator.x - tileBounds.x).toBeCloseTo(8, 0);
  expect(indicator.y - tileBounds.y).toBeCloseTo(8, 0);
  await selectPhoto.click();
  await expect(toolbar.getByText('已选择：1', { exact: true })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: /^筛选照片/, includeHidden: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole('button', { name: '设为封面', exact: true })).toHaveCount(0);
  await toolbar.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '选择已加载照片', exact: true }).click();
  await expect(toolbar.getByText(`已选择：${pagination.pageSize}`, { exact: true })).toBeVisible();
  await expect(toolbar.locator('hr')).toBeVisible();
  expect(
    await page.getByText(`已选择：${pagination.pageSize}`, { exact: true }).evaluate((element) => {
      const toolbar = element.closest('[data-slot="action-toolbar"]')!;
      return getComputedStyle(element).color !== getComputedStyle(toolbar).color;
    }),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
  await expect(toolbar.getByText(/^已选择/)).toHaveCount(0);
});

for (const material of ['glass', 'solid']) {
  test(`keeps the ${material} toolbar surface attached when timeline loading collapses a scrolled page`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((material) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { material },
          version: 0,
        }),
      );
    }, material);
    await mockApi(page, 60);
    let pending: { timeline: string; response: Promise<void> } | undefined;
    await page.route('**/api/v1/photos?**', async (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get('timeline') === pending?.timeline && Number(params.get('skip')) === 0) {
        await pending?.response;
      }
      await route.fallback();
    });
    await page.goto('/photos');
    const photos = page.getByRole('button', { name: /^照片 p/ });
    const surface = page.locator('[data-slot="toolbar-surface"]');
    for (const [timeline, label] of [
      ['day', '日'],
      ['month', '月'],
      ['year', '年'],
      ['none', '全部'],
    ]) {
      await expect(photos.first()).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight))
        .toBeGreaterThan(250);
      await page.evaluate(() => window.scrollTo(0, 200));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(200);
      await expect(surface).toHaveCSS('transform', 'none');
      let release = () => {};
      if (timeline !== 'none') {
        pending = {
          timeline,
          response: new Promise<void>((resolve) => {
            release = resolve;
          }),
        };
      }
      const samples = page.evaluate(async () => {
        const frames: { x: number; y: number; width: number; height: number }[] = [];
        const start = performance.now();
        while (performance.now() - start < 800) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const toolbar = document
            .querySelector('[data-slot="action-toolbar"]')!
            .getBoundingClientRect();
          const surface = document
            .querySelector('[data-slot="toolbar-surface"]')!
            .getBoundingClientRect();
          frames.push({
            x: surface.x - toolbar.x,
            y: surface.y - toolbar.y,
            width: surface.width - toolbar.width,
            height: surface.height - toolbar.height,
          });
        }
        return frames;
      });
      try {
        await page.getByRole('button', { name: label, exact: true }).click();
        if (timeline !== 'none') {
          await expect(photos).toHaveCount(0);
          const placeholders = page.locator(
            '[data-slot="photo-gallery"] [data-slot="loading-skeleton"]',
          );
          await expect(placeholders).toBeVisible();
          const toolbar = page.locator('[data-slot="action-toolbar"]');
          await expect(toolbar.getByRole('button', { name: '上传照片' })).toBeDisabled();
          await expect(toolbar.getByRole('button', { name: '筛选照片' })).toBeDisabled();
          await expect(placeholders).toHaveCSS('animation-iteration-count', 'infinite');
          expect(
            await placeholders.evaluate(
              (element) => element.getAnimations({ subtree: true }).length,
            ),
          ).toBe(1);
          await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
        }
      } finally {
        release();
        pending = undefined;
      }
      const frames = await samples;
      await expect(page.getByRole('button', { name: '上传照片', exact: true })).toBeEnabled();
      expect(frames.length).toBeGreaterThan(5);
      expect(
        frames.filter(
          (frame) =>
            Math.abs(frame.x - 1) > 1 ||
            Math.abs(frame.y - 1) > 1 ||
            Math.abs(frame.width + 2) > 1 ||
            Math.abs(frame.height + 2) > 1,
        ),
      ).toEqual([]);
    }
  });
}

test('keeps photo layout dialog content still when switching layouts clamps page scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 450 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { arrangement: 'rows', photoSize: 250 },
        version: 0,
      }),
    );
  });
  await mockApi(page, 10);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id]')).toHaveCount(10);
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '照片布局' });
  const panel = dialog.locator('[data-toolbar-panel]');
  const body = dialog.locator('[data-slot="toolbar-panel-body"]');
  await expect(panel).toHaveCSS('transform', 'none');
  await expect(body).toHaveCSS('opacity', '1');
  await expect(body).toHaveCSS('transform', 'none');

  const columns = dialog.getByRole('button', { name: '分栏', exact: true });
  const { scrollDelta, maxShift } = await columns.evaluate(async (button) => {
    const body = button.closest('[data-slot="toolbar-panel-body"]')!;
    const top = body.getBoundingClientRect().top;
    const scrollY = window.scrollY;
    let maxShift = 0;
    (button as HTMLButtonElement).click();
    for (let frame = 0; frame < 12; frame += 1) {
      await new Promise(requestAnimationFrame);
      maxShift = Math.max(maxShift, Math.abs(body.getBoundingClientRect().top - top));
    }
    return { scrollDelta: scrollY - window.scrollY, maxShift };
  });
  await expect(columns).toHaveAttribute('aria-pressed', 'true');
  expect(scrollDelta).toBeGreaterThan(100);
  expect(maxShift).toBeLessThanOrEqual(1);
});

test('batch deletion sends selected IDs and refreshes the library', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  const deleted = page.waitForRequest(
    (request) => request.method() === 'DELETE' && request.url().endsWith('/photos'),
  );
  await page.getByRole('dialog').getByRole('button', { name: '移入回收站', exact: true }).click();
  expect((await deleted).postDataJSON()).toEqual({ photoIds: ['p0000001'] });
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  const notice = page.locator('[data-sonner-toast]');
  await expect(notice).toBeVisible();
  const dock = page.locator('[data-slot="shell-dock"]');
  const aligned = async () => {
    const bar = (await dock.boundingBox())!;
    const toast = (await notice.boundingBox())!;
    return (
      Math.abs(toast.x + toast.width / 2 - (bar.x + bar.width / 2)) < 1 &&
      Math.abs(bar.y - toast.y - toast.height - 12) < 1
    );
  };
  await expect.poll(aligned).toBe(true);
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '筛选照片' })).toBeVisible();
  await expect.poll(aligned).toBe(true);
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await expect(page.getByText('已恢复 1 张照片')).toBeVisible();
});

test('compact English undo reports a failed restore without returning the photo', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en', material: 'solid' }, version: 0 }),
    );
  });
  await page.route('**/api/v1/trash/photos/restore', (route) => route.fulfill({ status: 409 }));
  await page.goto('/photos');
  await page.getByRole('button', { name: 'Select p0000001' }).click();
  await page.keyboard.press('Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Move to trash' }).click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await expect(undo).toBeInViewport({ ratio: 1 });
  await undo.click();
  await expect(page.getByText('Couldn’t undo this change')).toBeVisible();
  await expect(page.locator('[data-photo-id="p0000001"]')).toHaveCount(0);
});

test('partial moves never offer to restore photos already in Trash', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/photos', (route) =>
    route.request().method() === 'DELETE'
      ? route.fulfill({ json: { count: 1 } })
      : route.fallback(),
  );
  await page.goto('/photos');
  for (const id of ['p0000001', 'p0000002']) {
    await page.getByRole('button', { name: `选择 ${id}`, exact: true }).click();
  }
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '移入回收站' }).click();
  const warning = page.locator('[data-sonner-toast][data-type="warning"]');
  await expect(warning).toContainText('2 张照片中的 1 张');
  await expect(warning.getByRole('button', { name: '撤销' })).toHaveCount(0);
});

test('covered trash undo stays available for the original photo after the newer notice expires', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos');
  for (const id of ['p0000001', 'p0000002']) {
    await page.getByRole('button', { name: `选择 ${id}`, exact: true }).click();
    await page.getByRole('button', { name: '移入回收站', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '移入回收站' });
    await dialog.getByRole('button', { name: '移入回收站' }).click();
    await expect(dialog).toHaveCount(0);
  }
  await page.setViewportSize({ width: 375, height: 720 });
  await page.mouse.move(0, 0);
  const notices = page.locator('[data-sonner-toast]');
  await expect(notices).toHaveCount(2);
  await expect(notices).toHaveCount(1, { timeout: 10000 });
  await notices.getByRole('button', { name: '撤销' }).click();
  await expect(page.locator('[data-photo-id="p0000001"]')).toBeVisible();
  await expect(page.locator('[data-photo-id="p0000002"]')).toHaveCount(0);
});

test('offline gallery gives English recovery guidance without showing an empty library', async ({
  page,
}) => {
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en' }, version: 0 }),
    );
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/photos?**', (route) => route.abort('internetdisconnected'));
  await page.goto('/photos');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Check your connection', {
    timeout: 10000,
  });
  const art = page.locator('[data-illustration="offline"]');
  await expect(art).toBeVisible();
  await expectCenteredIllustration(page);
  expect(await art.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(page.locator('[data-illustration="photos"]')).toHaveCount(0);
  await page.unroute('**/api/v1/photos?**');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('[data-photo-id]')).toHaveCount(2);
});

test('shows API errors rather than an empty success state and supports retry', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      status: 400,
      json: { error: { code: 'BAD_REQUEST', message: 'Invalid query' } },
    }),
  );
  await page.goto('/photos');
  await expect(page.getByRole('alert').filter({ hasText: '请求无效' })).toBeVisible();
  await expect(page.getByText('Invalid query')).toHaveCount(0);
  await expect(page.locator('[data-illustration="offline"]')).toBeVisible();
  await expect(page.getByText('还没有照片', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/photos?**');
  await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
});

test('keeps core controls usable on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto('/photos');
  await expect(page.getByRole('heading', { name: '照片', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
});
