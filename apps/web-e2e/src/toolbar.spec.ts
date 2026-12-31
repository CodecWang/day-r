import { expect, test } from '@playwright/test';

import {
  installMotionClock,
  loadAllPhotoPages,
  sampleMotion,
  sampleSurfaceMorph,
} from './support/helpers';
import { mockApi } from './support/mock-api';

test('navigation shortcuts and album creation respect typing and dialogs', async ({ page }) => {
  await mockApi(page);
  await page.goto('/albums');
  const create = page.getByRole('button', { name: '新建相册', exact: true });
  await expect(create).toBeEnabled();
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: '新建相册' });
  const title = dialog.getByLabel('相册名称');
  await title.pressSequentially('npe,');
  await expect(title).toHaveValue('npe,');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(create).toBeFocused();
  for (const [key, path] of [
    ['p', '/photos'],
    ['a', '/albums'],
    ['e', '/explore'],
    [',', '/settings'],
  ]) {
    await page.keyboard.press(key);
    await expect(page).toHaveURL(path);
    await expect(page.locator(`nav a[href="${path}"][aria-current="page"]`).first()).toBeVisible();
  }
});

test('X starts empty selection and Ctrl or Cmd+A selects only loaded photos', async ({ page }) => {
  await mockApi(page, 5);
  await page.goto('/photos');
  const first = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await first.focus();
  await page.keyboard.press('x');
  const empty = page.getByText('已选择：0', { exact: true });
  await expect(empty).toBeVisible();
  await expect(page.getByRole('button', { name: '加入相册', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '移入回收站', exact: true })).toBeDisabled();
  for (const key of ['a', 'd', 't']) await page.keyboard.press(key);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  for (const name of ['下载', '设置星级', '编辑标签']) {
    await expect(page.getByRole('menuitem', { name, exact: true })).toBeDisabled();
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: '预览照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(empty).toBeVisible();
  await first.press('Space');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await first.press('Space');
  await expect(empty).toBeVisible();
  for (const key of ['Control+a', 'Meta+a']) {
    await page.keyboard.press(key);
    await expect(page.getByText('已选择：5', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(first).not.toHaveAttribute('aria-pressed');
  }
});

test('selection shortcuts ignore rating keys and require confirmation for delete', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await mockApi(page, 5);
  const changes: unknown[] = [];
  page.on('request', (request) => {
    if (['PATCH', 'DELETE'].includes(request.method())) changes.push(request.postDataJSON());
  });
  await page.goto('/albums/album001');
  const first = page.getByRole('button', { name: '选择 p0000001', exact: true });
  for (const id of ['p0000001', 'p0000002']) {
    await page.getByRole('button', { name: `选择 ${id}`, exact: true }).click();
    for (const key of '012345d') await page.keyboard.press(key);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  for (const [key, title, close] of [
    ['a', '加入相册', '关闭'],
    ['t', '编辑标签', '取消'],
    ['Delete', '移入回收站', '取消'],
    ['Backspace', '移入回收站', '取消'],
  ]) {
    await page.keyboard.press(key);
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    await dialog.getByRole('button', { name: close, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(first).toHaveAttribute('aria-pressed', 'true');
  }
  expect(changes).toEqual([]);
});

test('compact gallery preserves shortcuts and selection across the English toolbar breakpoint', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en' }, version: 0 }),
    );
  });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: 'Select p0000001', exact: true }).click();
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const more = toolbar.getByRole('button', { name: 'More actions' });
  const add = toolbar.getByRole('button', { name: 'Add to album' });
  const trash = toolbar.getByRole('button', { name: 'Move to trash' });
  await expect(toolbar.getByText('1 selected')).toBeVisible();
  await expect(trash).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  for (const [key, name, trigger] of [
    ['a', 'Add to album', add],
    ['Delete', 'Move to trash', more],
  ] as const) {
    await page.keyboard.press(key);
    const dialog = page.getByRole('dialog', { name, exact: true });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await page.setViewportSize({ width: 639, height: 800 });
  await more.click();
  await expect(page.getByRole('menuitem', { name: 'Move to trash' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 640, height: 800 });
  await expect(trash).toBeVisible();
  await expect(toolbar.getByText('1 selected')).toBeVisible();
});

test('compact album selection lets viewers select all and rate without edit actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'viewer', role: 'VIEWER', systemAdmin: false },
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      },
    }),
  );
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  await expect(toolbar.getByRole('button', { name: '移出相册' })).toHaveCount(0);
  await toolbar.getByRole('button', { name: '更多操作' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([
    '下载',
    '添加到收藏',
    '设置星级',
    '选择已加载照片',
  ]);
  await page.getByRole('menuitem', { name: '选择已加载照片' }).click();
  await expect(toolbar.getByText('已选择：2')).toBeVisible();
});

test('shortcut help lists only available gallery, selection and viewer actions', async ({
  page,
}) => {
  await mockApi(page, 5);
  await page.goto('/photos');
  const layout = page.getByRole('button', { name: '照片布局', exact: true });
  await expect(layout).toBeEnabled();
  const help = page.getByRole('dialog', { name: '键盘快捷键' });
  const columnCount = () =>
    help.evaluate(
      (dialog) =>
        new Set(
          Array.from(dialog.querySelectorAll('dt'), (label) => label.getBoundingClientRect().left),
        ).size,
    );
  await layout.focus();
  await page.keyboard.press('Shift+?');
  await expect(help.getByText('切换方形布局')).toBeVisible();
  await expect(help.getByText('放大缩略图')).toBeVisible();
  await expect(help.getByText('缩小缩略图')).toBeVisible();
  await expect(help.getByText('进入选择模式')).toBeVisible();
  await expect.poll(columnCount).toBe(2);
  await expect(help.getByText('照片大小')).toHaveCount(0);
  await expect(help.getByText('按日分组')).toBeVisible();
  await expect(help.getByText('取消日期分组')).toBeVisible();
  await expect(help.getByText('选择已加载照片')).toBeVisible();
  await expect(help.getByText('任务动态')).toHaveCount(0);
  await expect(help.getByText('重置全部筛选')).toHaveCount(0);
  await expect(help.getByText('返回')).toHaveCount(0);
  await page.keyboard.press('d');
  await page.keyboard.press('Escape');
  await expect(layout).toBeFocused();
  await expect(page.getByRole('button', { name: '全部', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const select = page.getByRole('button', { name: '选择 p0000001', exact: true });
  const thumbnail = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await thumbnail.press('?');
  await expect(help.getByText('Enter')).toBeVisible();
  await help.getByRole('button', { name: '关闭' }).click();
  await expect(thumbnail).toBeFocused();
  await select.click();
  await page.keyboard.press('?');
  await expect(help.getByText('相册', { exact: true })).toHaveCount(0);
  await expect(help.getByText('取消选择')).toBeVisible();
  await expect(help.getByText('选择已加载照片')).toBeVisible();
  await expect(help.getByText('Shift+D')).toHaveCount(0);
  await expect.poll(columnCount).toBe(2);
  await expect(help.getByText('设置星级')).toHaveCount(0);
  await expect(help.getByText('清除星级')).toHaveCount(0);
  await expect(help.getByText('照片布局')).toHaveCount(0);
  await expect(help.getByText('放大缩略图')).toHaveCount(0);
  await expect(help.getByText('上传照片')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await select.click();

  await page.setViewportSize({ width: 375, height: 600 });
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer).toBeFocused();
  await expect(viewer.getByRole('button', { name: '移入回收站', exact: true })).toBeEnabled();
  // Help snapshots available shortcuts; ratings require the photo details, not just the image.
  await page.keyboard.press('i');
  const details = page.locator('[data-slot="sheet-content"]');
  await expect(details.getByRole('radio', { name: '5 星', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(details).toHaveCount(0);
  await viewer.focus();
  await page.keyboard.press('Shift+?');
  await expect(help.getByText('打开移入回收站确认')).toBeVisible();
  await expect(help.getByText('放大照片', { exact: true })).toBeVisible();
  await expect(help.getByText('+', { exact: true })).toBeVisible();
  await expect(help.getByText('缩小照片', { exact: true })).toBeVisible();
  await expect.poll(columnCount).toBe(1);
  await expect(help.getByText('编辑标签')).toBeVisible();
  await expect(help.getByText('下一张')).toBeVisible();
  await expect(help.getByText('设置星级')).toBeVisible();
  await expect(help.getByText('清除星级')).toBeVisible();
  await expect(help.getByText('0', { exact: true })).toBeVisible();
  await expect(help.getByText('上一张')).toHaveCount(0);
  await expect(help.getByText('按日分组')).toHaveCount(0);
  await expect(help.getByText('搜索照片')).toHaveCount(0);
  await expect(help).toHaveCSS('transform', 'none');
  expect(await help.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(viewer).toBeFocused();
});

test('gallery shortcuts open toolbar controls and respect modal and viewer scopes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, 5);
  await page.goto('/photos');
  const photo = page.getByRole('button', { name: '照片 p0000001', exact: true });
  await expect(photo).toBeVisible();
  for (const [key, name] of [
    ['y', '年'],
    ['m', '月'],
    ['d', '日'],
    ['0', '全部'],
  ]) {
    await page.keyboard.press(key);
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
  const filters = page.getByRole('complementary', { name: '筛选照片' });
  await page.keyboard.press('f');
  await expect(filters).toBeVisible();
  await page.keyboard.press('f');
  await expect(filters).toHaveCount(0);
  for (const [key, name] of [
    ['l', '照片布局'],
    ['s', '排序和分组'],
  ]) {
    await page.keyboard.press(key);
    const dialog = page.getByRole('dialog', { name, exact: true });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('d');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: '全部', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
  await photo.click();
  await expect(page.getByRole('dialog', { name: '照片信息' })).toBeFocused();
  await page.keyboard.press('d');
  const confirm = page.getByRole('dialog', { name: '移入回收站', exact: true });
  await expect(confirm).toHaveCount(0);
  await page.keyboard.press('Delete');
  await expect(confirm).toBeVisible();
  await page.keyboard.press('b');
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole('button', { name: '移入回收站', exact: true })).toBeFocused();
  await page.keyboard.press('b');
  await expect(page).toHaveURL(/\/photos$/);
  await expect(page.getByRole('button', { name: '全部', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('gallery shortcuts leave search text and selection mode alone', async ({ page }) => {
  await mockApi(page, 5);
  await page.goto('/albums/album001');
  const all = page.getByRole('button', { name: '全部', exact: true });
  await expect(all).toBeVisible();
  await page.keyboard.press('/');
  const input = page.getByRole('search').getByRole('textbox');
  await input.pressSequentially('xlfsy mdaurg+-');
  await expect(input).toHaveValue('xlfsy mdaurg+-');
  await input.press('ControlOrMeta+a');
  await expect
    .poll(() => input.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!))
    .toBe('xlfsy mdaurg+-'.length);
  await input.press('Escape');
  await input.press('Escape');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await expect(all).toHaveCount(0);
  for (const key of ['l', 'f', 's', 'g']) await page.keyboard.press(key);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: '筛选照片' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(all).toBeVisible();
  await expect(all).toHaveAttribute('aria-pressed', 'true');
});

test('gallery shortcuts toggle square without resizing and preserve search text on reset', async ({
  page,
}) => {
  await mockApi(page, 5);
  await page.goto('/photos');
  const layout = page.getByRole('button', { name: '照片布局', exact: true });
  await expect(layout).toBeEnabled();
  await layout.hover();
  await expect(page.getByRole('tooltip', { name: '照片布局', exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="tooltip-content"] > kbd')).toHaveText('L');
  await layout.click();
  const panel = page.getByRole('dialog', { name: '照片布局' });
  const fit = panel.getByRole('button', { name: '适应' });
  const size = panel.getByRole('slider', { name: '照片大小' });
  await fit.click();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('g');
  await page.keyboard.press('Shift++');
  await page.keyboard.press('l');
  await expect(panel.getByRole('button', { name: '方形' })).toHaveAttribute('aria-pressed', 'true');
  await expect(size).toHaveAttribute('aria-valuenow', '220');
  await page.reload();
  await expect(layout).toBeEnabled();
  await page.keyboard.press('g');
  await page.keyboard.press('-');
  await page.keyboard.press('l');
  await expect(fit).toHaveAttribute('aria-pressed', 'true');
  await expect(size).toHaveAttribute('aria-valuenow', '220');
  await page.goto('/search?q=img_1&rating=5');
  await expect(page.getByRole('button', { name: '重置筛选', exact: true })).toBeVisible();
  await page.keyboard.press('r');
  await expect(page).toHaveURL(/rating=5/);
  await page.getByRole('button', { name: '重置筛选', exact: true }).click();
  await expect(page).toHaveURL(/\/search\?q=img_1$/);
});

test('sorts from the independent toolbar dialog and selects an entire timeline group', async ({
  page,
}) => {
  await mockApi(page, 5);
  await page.goto('/photos');
  await page.getByRole('button', { name: '排序和分组', exact: true }).click();
  const panel = page.getByRole('dialog', { name: '排序和分组' });
  await panel.getByRole('combobox', { name: '排序依据', exact: true }).click();
  const sorted = page.waitForRequest((request) => request.url().includes('orderBy=createdAt'));
  await page.getByRole('option', { name: '导入时间', exact: true }).click();
  await sorted;
  await panel.getByRole('combobox', { name: '时间分组', exact: true }).click();
  await page.getByRole('option', { name: '月', exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  const heading = page.getByRole('heading', { name: '2026年1月', exact: true });
  const checkbox = page.getByRole('checkbox', { name: '选择分组 2026年1月', exact: true });
  const indicator = checkbox.locator('[data-slot="group-indicator"]');
  const title = heading.getByText('2026年1月', { exact: true });
  await expect(indicator).toHaveCSS('opacity', '0');
  await page.keyboard.press('Tab');
  await checkbox.focus();
  await expect(checkbox).toBeFocused();
  await expect(indicator).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await page.getByRole('heading', { name: '照片', exact: true }).click();
  await expect(indicator).toHaveCSS('opacity', '0');
  const start = (await title.boundingBox())!;
  const photoIndicator = page.locator('[data-slot="photo-selection-indicator"]').first();
  expect(start.x - (await heading.boundingBox())!.x).toBeCloseTo(16, 0);
  const frames = indicator.evaluate(async (box) => {
    const title = box.nextElementSibling!;
    const samples = [];
    const deadline = performance.now() + 2000;
    while (performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      const opacity = Number(getComputedStyle(box).opacity);
      samples.push({ opacity, x: title.getBoundingClientRect().x });
      if (opacity === 1) break;
    }
    return samples;
  });
  await title.hover();
  await expect(indicator).toHaveCSS('opacity', '1');
  await expect(checkbox).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const end = (await title.boundingBox())!;
  expect((await indicator.boundingBox())!.x).toBeCloseTo(
    (await photoIndicator.boundingBox())!.x,
    0,
  );
  expect(
    (await frames).some(({ opacity, x }) => opacity > 0 && opacity < 1 && x > start.x && x < end.x),
  ).toBe(true);
  expect(end.y).toBe(start.y);
  await expect(indicator).toHaveCSS('width', '16px');
  expect(
    await indicator.evaluate((element) => parseFloat(getComputedStyle(element).borderRadius)),
  ).toBeGreaterThanOrEqual(8);
  await title.click();
  await expect(page.getByText('已选择：5', { exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(indicator).toHaveCSS('opacity', '1');
  await expect(checkbox).toBeChecked();
  expect((await indicator.boundingBox())!.x).toBeCloseTo(
    (await photoIndicator.boundingBox())!.x,
    0,
  );
  await expect(checkbox).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await checkbox.getByText('5', { exact: true }).click();
  await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
});

for (const path of ['/photos', '/albums/album001']) {
  test(`selection dialogs follow their toolbar with filters open and closed in ${path}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page, 5);
    await page.goto(path);
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    const initial = (await toolbar.boundingBox())!;
    for (const filtersOpen of [true, false]) {
      await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
      await expect
        .poll(async () => {
          const bounds = (await toolbar.boundingBox())!;
          return initial.x + initial.width - bounds.x - bounds.width;
        })
        .toBeCloseTo(filtersOpen ? 320 : 0, 0);
      await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
      await expect(toolbar.locator('[data-slot="toolbar-surface"]')).toHaveCSS('transform', 'none');
      const bounds = (await toolbar.boundingBox())!;
      const labels =
        path === '/photos'
          ? [filtersOpen ? '加入相册' : '移入回收站']
          : filtersOpen
            ? ['加入相册', '移出相册']
            : ['加入相册'];
      for (const label of labels) {
        const inMenu = path !== '/photos' && label === '加入相册';
        const trigger = toolbar.getByRole('button', {
          name: inMenu ? '更多操作' : label,
          exact: true,
        });
        if (inMenu && !filtersOpen) {
          await page.keyboard.press('a');
        } else {
          await trigger.click();
          if (inMenu) await page.getByRole('menuitem', { name: label, exact: true }).click();
        }
        const dialog = page.getByRole('dialog', { name: label, exact: true });
        await expect(dialog).toHaveAttribute('data-morph-origin', 'toolbar');
        await expect(dialog.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
        const panel = (await dialog.boundingBox())!;
        expect(Math.abs(panel.x + panel.width - bounds.x - bounds.width)).toBeLessThan(1);
        if (label === '加入相册' && path === '/photos') {
          await dialog.getByRole('button', { name: '新建相册', exact: true }).click();
          const create = page.getByRole('dialog', { name: '新建相册', exact: true });
          await expect(create).toBeVisible();
          await expect(create).toHaveAttribute('data-morph-origin', 'toolbar');
          await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(1);
          await create.getByRole('button', { name: '取消', exact: true }).click();
          await expect(create).toHaveCount(0);
          await expect(dialog).toBeVisible();
        }
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(trigger).toBeFocused();
      }
      await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
    }
  });
}

test('person filter morph follows the shifted Shell bar on opening and closing', async ({
  page,
}) => {
  await installMotionClock(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 30);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并启用' }).click();
  await expect(page.getByRole('button', { name: '停用人脸识别' })).toBeVisible();
  await page.goto('/photos');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const trigger = page.getByRole('button', { name: '添加人物', exact: true });
  await expect(trigger).toBeVisible();
  const shell = page.locator('[data-slot="shell-bar"]');
  await expect(page.locator('[data-slot="shell-dock"]')).toHaveCSS('transform', 'none');
  await page.evaluate(() => window.scrollTo(0, 300));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await trigger.scrollIntoViewIfNeeded();
  const bar = (await shell.boundingBox())!;
  const center = bar.x + bar.width / 2;
  expect(center).toBeLessThan(640);
  const selectors = {
    surfaceSelector: '[data-slot="shell-surface"]',
    panelSelector: '[data-shell-panel]',
    contentSelector: '[data-slot="shell-content"]',
  };
  const opening = await sampleSurfaceMorph(page, () => trigger.click(), selectors);
  const dialog = page.getByRole('dialog', { name: '添加人物' });
  const box = (await dialog.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(center, 0);
  const closing = await sampleSurfaceMorph(page, () => page.keyboard.press('Escape'), selectors);
  for (const frames of [opening, closing]) {
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) {
      expect(Math.abs(frame.panelCenterX - center)).toBeLessThan(2);
      expect(Math.abs(frame.panelBottom - bar.y - bar.height)).toBeLessThan(2);
    }
  }
  await expect(trigger).toBeFocused();
});

test('layout and sort dialogs align with the shifted toolbar while filters are open', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 5);
  await page.goto('/photos');
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const initial = (await toolbar.boundingBox())!;
  await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
  await expect(page.getByRole('complementary', { name: '筛选照片' })).toBeVisible();
  await expect
    .poll(async () => {
      const bounds = (await toolbar.boundingBox())!;
      return initial.x + initial.width - bounds.x - bounds.width;
    })
    .toBeCloseTo(320, 0);
  const toolbarBounds = await toolbar.boundingBox();
  expect(toolbarBounds).not.toBeNull();

  for (const label of ['照片布局', '排序和分组']) {
    await toolbar.getByRole('button', { name: label, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: label, exact: true });
    await expect(dialog).toBeVisible();
    const dialogBounds = await dialog.boundingBox();
    expect(dialogBounds).not.toBeNull();
    expect(
      Math.abs(dialogBounds!.x + dialogBounds!.width - (toolbarBounds!.x + toolbarBounds!.width)),
    ).toBeLessThan(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('keeps the dock and top-right layout panel inside a small viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, 12, [1.5, 0.75, 2]);
  await page.goto('/photos');
  await loadAllPhotoPages(page, 12);
  await page.evaluate(() => window.scrollTo(0, 0));
  const navigation = page.getByRole('navigation', { name: '我的图库', exact: true });
  const navBox = await navigation.boundingBox();
  expect(navBox).not.toBeNull();
  expect(navBox!.x).toBeGreaterThanOrEqual(0);
  expect(navBox!.y + navBox!.height).toBeLessThanOrEqual(844);
  const activeLink = navigation.getByRole('link', { name: '照片', exact: true });
  expect((await activeLink.boundingBox())!.width).toBeLessThan(80);
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  const panel = page.getByRole('dialog');
  await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const panelBox = await panel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(panelBox!.width).toBeLessThanOrEqual(390);
  expect(panelBox!.y).toBeGreaterThanOrEqual(0);
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(844);
  expect(panelBox!.y).toBeLessThan(32);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeFocused();
  await page.setViewportSize({ width: 320, height: 640 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const narrowBox = await panel.boundingBox();
  expect(narrowBox).not.toBeNull();
  expect(narrowBox!.x).toBeGreaterThanOrEqual(0);
  expect(narrowBox!.x + narrowBox!.width).toBeLessThanOrEqual(320);
  expect(narrowBox!.y + narrowBox!.height).toBeLessThanOrEqual(640);
});

test('uses matching top-right icon close buttons in photo control panels', async ({ page }) => {
  await mockApi(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos');
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const label of ['照片布局', '排序和分组']) {
      const trigger = page.getByRole('button', { name: label, exact: true });
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      await expect(dialog.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
      const close = dialog.getByRole('button', { name: '关闭', exact: true });
      await expect(close).toBeInViewport({ ratio: 1 });
      await expect(close.locator('svg')).toBeVisible();
      const closeBox = (await close.boundingBox())!;
      const titleRight = await dialog
        .getByRole('heading', { name: label, exact: true })
        .evaluate((heading) => {
          const text = document.createRange();
          text.selectNodeContents(heading);
          return text.getBoundingClientRect().right;
        });
      expect(titleRight).toBeLessThanOrEqual(closeBox.x);
      await close.focus();
      await expect(close).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

test('keeps toolbar panel close buttons anchored throughout opening and scrolling', async ({
  page,
}) => {
  await installMotionClock(page);
  await mockApi(page);
  for (const [width, height, reducedMotion] of [
    [1280, 800, 'no-preference'],
    [390, 320, 'no-preference'],
    [320, 640, 'reduce'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion });
    await page.goto('/photos');
    for (const label of ['照片布局', '排序和分组']) {
      const trigger = page.getByRole('button', { name: label, exact: true });
      await expect(page.locator('[data-slot="toolbar-surface"]')).toHaveCSS('transform', 'none');
      const sample = () =>
        page.evaluate(async () => {
          const frames: { right: number; top: number; scale: number; height: number }[] = [];
          const start = performance.now();
          while (performance.now() - start < 1000) {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            const panel = document.querySelector<HTMLElement>('[data-toolbar-panel]');
            const close = panel
              ?.closest('[role="dialog"]')
              ?.querySelector<HTMLElement>('[data-slot="dialog-close"]');
            if (!panel || !close) continue;
            const panelBox = panel.getBoundingClientRect();
            const closeBox = close.getBoundingClientRect();
            frames.push({
              right: panelBox.right - closeBox.right,
              top: closeBox.top - panelBox.top,
              scale: closeBox.width / close.offsetWidth,
              height: panelBox.height,
            });
          }
          return frames;
        });
      const frames = await sampleMotion(page, sample, () => trigger.click());
      expect(frames.length).toBeGreaterThan(5);
      const resting = frames.at(-1)!;
      if (reducedMotion === 'no-preference') {
        expect(
          frames.some((frame) => frame.height < resting.height - 5),
          `${label} at ${width}px must sample the opening morph`,
        ).toBe(true);
      }
      expect(frames.filter((frame) => Math.abs(frame.right - resting.right) > 2)).toEqual([]);
      expect(frames.filter((frame) => Math.abs(frame.top - resting.top) > 2)).toEqual([]);
      expect(frames.filter((frame) => Math.abs(frame.scale - 1) > 0.05)).toEqual([]);
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      const close = dialog.getByRole('button', { name: '关闭', exact: true });
      const beforeScroll = await close.boundingBox();
      await dialog.locator('[data-slot="toolbar-panel-body"]').evaluate((body) => {
        body.scrollTop = body.scrollHeight;
      });
      expect(await close.boundingBox()).toEqual(beforeScroll);
      await close.click();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
  }
});

for (const language of ['zh', 'en'] as const) {
  test(`reset controls follow changes and preserve other scopes in ${language}`, async ({
    page,
  }) => {
    const labels =
      language === 'zh'
        ? {
            layout: '照片布局',
            resetLayout: '重置布局',
            square: '方形',
            rows: '等高',
            sort: '排序和分组',
            resetSort: '重置排序和分组',
            fields: [
              ['排序依据', '拍摄时间', '导入时间'],
              ['排序方向', '从新到旧', '从旧到新'],
              ['时间分组', '不分组', '月'],
            ],
            filter: '筛选照片',
            resetImage: '重置画面分组',
            reset: '重置',
            portrait: '竖图',
            resetAll: '重置全部筛选',
            close: '关闭',
            empty: '没有匹配的照片',
          }
        : {
            layout: 'Photo layout',
            resetLayout: 'Reset layout',
            square: 'Square',
            rows: 'Justified',
            sort: 'Sort and group',
            resetSort: 'Reset sorting and grouping',
            fields: [
              ['Sort by', 'Date taken', 'Date added'],
              ['Order', 'Newest first', 'Oldest first'],
              ['Timeline', 'No grouping', 'Month'],
            ],
            filter: 'Filter photos',
            resetImage: 'Reset Image filters',
            reset: 'Reset',
            portrait: 'Portrait',
            resetAll: 'Reset all filters',
            close: 'Close',
            empty: 'No matching photos',
          };
    await page.setViewportSize({ width: 320, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((language) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { language }, version: 0 }),
      );
    }, language);
    await mockApi(page);
    await page.goto('/photos');
    const dialog = page.getByRole('dialog');
    const resetLayout = dialog.getByRole('button', { name: labels.resetLayout, exact: true });
    await page.getByRole('button', { name: labels.layout, exact: true }).click();
    await expect(resetLayout).toHaveCount(0);
    for (const slider of await dialog.getByRole('slider').all()) {
      const original = await slider.getAttribute('aria-valuenow');
      await slider.press('ArrowRight');
      await expect(resetLayout).toBeVisible();
      await expect(resetLayout).toHaveAttribute('data-variant', 'ghost');
      await expect(resetLayout.locator('svg.lucide-rotate-ccw')).toBeVisible();
      await resetLayout.click();
      await expect(slider).toHaveAttribute('aria-valuenow', original!);
      await expect(resetLayout).toHaveCount(0);
    }
    await dialog.getByRole('button', { name: labels.square, exact: true }).click();
    await expect(resetLayout).toBeVisible();
    await dialog.getByRole('button', { name: labels.rows, exact: true }).click();
    await expect(resetLayout).toHaveCount(0);
    await dialog.getByRole('button', { name: labels.square, exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: labels.sort, exact: true }).click();
    const resetSort = dialog.getByRole('button', { name: labels.resetSort, exact: true });
    await expect(resetSort).toHaveCount(0);
    for (const [field, original, changed] of labels.fields) {
      const select = dialog.getByRole('combobox', { name: field, exact: true });
      await select.click();
      await page.getByRole('option', { name: changed, exact: true }).click();
      await expect(resetSort).toBeVisible();
      await expect(resetSort).toHaveAttribute('data-variant', 'ghost');
      await expect(resetSort.locator('svg.lucide-rotate-ccw')).toBeVisible();
      const box = (await resetSort.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(
        await resetSort.evaluate((element) => element.scrollWidth <= element.clientWidth),
      ).toBe(true);
      await resetSort.click();
      await expect(select).toHaveText(original);
      await expect(resetSort).toHaveCount(0);
      await select.click();
      await page.getByRole('option', { name: changed, exact: true }).click();
      await select.click();
      await page.getByRole('option', { name: original, exact: true }).click();
      await expect(resetSort).toHaveCount(0);
    }
    await dialog.getByRole('button', { name: labels.close, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: labels.layout, exact: true }).click();
    await expect(dialog.getByRole('button', { name: labels.square, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await resetLayout.click();
    await expect(resetLayout).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: labels.filter, exact: true }).click();
    await expect(dialog.getByRole('button', { name: labels.resetAll, exact: true })).toHaveCount(0);
    await dialog
      .getByRole('button', { name: language === 'zh' ? '画面' : 'Image', exact: true })
      .click();
    await dialog.getByRole('button', { name: labels.portrait, exact: true }).click();
    const resetImage = dialog.getByRole('button', { name: labels.resetImage, exact: true });
    await expect(resetImage).toHaveText(labels.reset);
    await expect(resetImage).toBeInViewport();
    await dialog.getByRole('button', { name: labels.close, exact: true }).click();
    await expect(page.getByText(labels.empty, { exact: true })).toBeVisible();
    const resetEmpty = page.getByRole('button', { name: labels.resetAll, exact: true });
    await expect(resetEmpty).toHaveAttribute('data-variant', 'ghost');
    await expect(resetEmpty.locator('svg.lucide-rotate-ccw')).toBeVisible();
    await resetEmpty.click();
    await expect(resetEmpty).toHaveCount(0);
    await expect(page.locator('[data-photo-id]')).toHaveCount(2);
  });
}

test('scrolls layout and sorting controls inside short toolbar panels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 320 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { arrangement: 'square', order: 'asc' }, version: 0 }),
    );
  });
  await mockApi(page);
  await page.goto('/photos');
  for (const label of ['照片布局', '排序和分组']) {
    await page.getByRole('button', { name: label, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const body = dialog.locator('[data-slot="toolbar-panel-body"]');
    await expect(page.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
    expect(
      await body.evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBeGreaterThan(0);
    await expect(body).toHaveCSS('overflow-y', 'auto');
    const reset = dialog.getByRole('button', {
      name: label === '照片布局' ? '重置布局' : '重置排序和分组',
      exact: true,
    });
    await reset.scrollIntoViewIfNeeded();
    expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const bounds = await reset.boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(320);
    await reset.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: label, exact: true })).toBeFocused();
  }
});

test('keeps shell dialog controls usable in a short viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 320 });
  await mockApi(page);
  await page.goto('/settings/sources');
  const trigger = page.getByRole('button', { name: '新增源', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '新增源', exact: true });
  const panel = dialog.locator('[data-shell-panel]');
  await expect(panel).toHaveCSS('transform', 'none');
  const bounds = (await panel.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(320);
  const body = panel.locator('[data-slot="toolbar-panel-body"]');
  expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  const close = dialog.getByRole('button', { name: '关闭', exact: true });
  const beforeScroll = await close.boundingBox();
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(await close.boundingBox()).toEqual(beforeScroll);
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('morphs the scrolled top-right toolbar into a panel and back without moving navigation', async ({
  page,
}) => {
  await installMotionClock(page);
  await mockApi(page, 60);
  await page.goto('/photos');
  await loadAllPhotoPages(page, 60);
  await page.evaluate(() => window.scrollTo(0, 600));
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const sourceBox = await toolbar.boundingBox();
  const navigation = page.getByRole('navigation');
  const navBox = await navigation.boundingBox();
  expect(sourceBox).not.toBeNull();
  expect(navBox).not.toBeNull();
  const opening = await sampleSurfaceMorph(page, () =>
    page.getByRole('button', { name: '照片布局', exact: true }).click(),
  );
  const panel = page.getByRole('dialog');
  const panelBox = await panel.boundingBox();
  expect(panelBox).not.toBeNull();
  expect(panelBox!.y).toBeCloseTo(sourceBox!.y, 0);
  expect(panelBox!.x + panelBox!.width).toBeCloseTo(sourceBox!.x + sourceBox!.width, 0);
  expect(
    opening.some(
      (frame) =>
        frame.panelHeight > sourceBox!.height + 5 && frame.panelHeight < panelBox!.height - 5,
    ),
  ).toBe(true);
  expect(opening.every((frame) => Math.abs(frame.panelY - sourceBox!.y) < 2)).toBe(true);
  expect(opening.filter((frame) => Math.abs(frame.textScale - 1) > 0.05)).toEqual([]);
  const closing = await sampleSurfaceMorph(page, () => page.keyboard.press('Escape'));
  expect(
    closing.some(
      (frame) => frame.sourceOpacity > 0.1 && frame.sourceHeight > sourceBox!.height + 5,
    ),
  ).toBe(true);
  expect(closing.filter((frame) => Math.abs(frame.sourceScale - 1) > 0.05)).toEqual([]);
  expect(
    closing.some(
      (frame) =>
        frame.sourceHeight > sourceBox!.height + 5 && frame.sourceHeight < panelBox!.height - 5,
    ),
  ).toBe(true);
  await expect(panel).toHaveCount(0);
  await expect(toolbar).toHaveAttribute('data-expanded', 'false');
  await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeFocused();
  expect(await navigation.boundingBox()).toEqual(navBox);
  const restored = await toolbar.boundingBox();
  expect(restored).toEqual(sourceBox);
  for (const label of ['照片布局', '排序和分组']) {
    const trigger = page.getByRole('button', { name: label, exact: true });
    await trigger.click();
    await expect(toolbar).toHaveAttribute('data-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(toolbar).toHaveAttribute('data-expanded', 'false');
    await expect(trigger).toBeFocused();
  }
});

test('morphs viewer album and delete dialogs from its own action toolbar', async ({ page }) => {
  await installMotionClock(page);
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true, includeHidden: true });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  const toolbar = viewer.locator('[data-slot="action-toolbar"]');
  await expect(toolbar).toHaveCount(1);
  const navigation = page.locator('nav');
  const dock = await navigation.boundingBox();
  const sourceSelector = '[role="dialog"] [data-slot="toolbar-surface"]';
  for (const detailsOpen of [true, true, false]) {
    const detailsTrigger = viewer.locator('button[aria-expanded][aria-pressed]');
    if (((await detailsTrigger.getAttribute('aria-expanded')) === 'true') !== detailsOpen) {
      await detailsTrigger.click();
      await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS(
        'width',
        `${page.viewportSize()!.width - (detailsOpen ? 320 : 0)}px`,
      );
    }
    const source = (await toolbar.boundingBox())!;
    for (const label of ['加入相册', '移入回收站']) {
      const trigger = viewer.getByRole('button', { name: label, exact: true });
      const opening = await sampleSurfaceMorph(page, () => trigger.click(), {
        surfaceSelector: sourceSelector,
      });
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      const panel = dialog.locator('[data-toolbar-panel]');
      await expect(panel).toBeVisible();
      await expect(toolbar).toHaveAttribute('data-expanded', 'true');
      const box = (await panel.boundingBox())!;
      expect(box.y).toBeLessThan(32);
      expect(box.x + box.width).toBeCloseTo(source.x + source.width, 0);
      expect(
        Math.max(...opening.map((frame) => Math.abs(frame.panelRight - source.x - source.width))),
      ).toBeLessThan(2);
      expect(
        opening.some(
          (frame) => frame.panelHeight > source.height + 5 && frame.panelHeight < box.height - 5,
        ),
      ).toBe(true);
      expect(opening.every((frame) => frame.panelY < source.y + 2)).toBe(true);
      const closing = await sampleSurfaceMorph(page, () => page.keyboard.press('Escape'), {
        surfaceSelector: sourceSelector,
      });
      expect(
        Math.max(...closing.map((frame) => Math.abs(frame.panelRight - source.x - source.width))),
      ).toBeLessThan(2);
      expect(
        closing.some(
          (frame) => frame.sourceOpacity > 0.1 && frame.sourceHeight > source.height + 5,
        ),
      ).toBe(true);
      expect(closing.filter((frame) => Math.abs(frame.sourceScale - 1) > 0.05)).toEqual([]);
      expect(
        closing.some(
          (frame) => frame.sourceHeight > source.height + 5 && frame.sourceHeight < box.height - 5,
        ),
      ).toBe(true);
      await expect(dialog).toHaveCount(0);
      await expect(toolbar).toHaveAttribute('data-expanded', 'false');
      await expect(trigger).toBeFocused();
      await expect(viewer).toBeVisible();
      await expect(viewer.locator('[data-slot="photo-details-panel"]')).toHaveCount(
        detailsOpen ? 1 : 0,
      );
      expect(await navigation.boundingBox()).toEqual(dock);
      expect(await toolbar.boundingBox()).toEqual(source);
    }
  }
  await expect(viewer.locator('[data-slot="photo-details-panel"]')).toHaveCount(0);
  await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS(
    'width',
    `${page.viewportSize()!.width}px`,
  );
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const bounds = (await picker.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(640);
  const membership = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/albums/album001/photos'),
  );
  await picker.getByRole('button', { name: /Weekend/ }).click();
  expect((await membership).postDataJSON()).toEqual({ photoIds: ['p0000001'] });
  await expect(picker).toHaveCount(0);
  await expect(viewer).toBeVisible();
});

test('respects reduced motion and can repeatedly dismiss toolbar panels outside or with Escape', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/photos');
  for (const label of ['照片布局', '排序和分组']) {
    const trigger = page.getByRole('button', { name: label, exact: true });
    await trigger.click();
    const panel = page.getByRole('dialog');
    const surface = page.locator('[data-toolbar-panel]');
    await expect(surface).toHaveCSS('transform', 'none');
    const box = await panel.boundingBox();
    expect(await surface.boundingBox()).toEqual(box);
    await page.mouse.click(16, 200);
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page.locator('[data-slot="toolbar-content"]')).toHaveCSS('opacity', '1');
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
});
