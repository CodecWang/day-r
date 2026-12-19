import { expect, test, type Locator } from '@playwright/test';

import { expectGlassControlContrast, loadAllPhotoPages } from './support/helpers';
import { mockApi } from './support/mock-api';

test('photo browsing preferences persist without disabling date grouping shortcuts', async ({
  page,
}) => {
  await mockApi(page, 40);
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto('/settings/appearance');
  const browsing = page.getByRole('region', { name: '照片浏览' });
  const timeline = browsing.getByRole('switch', { name: '显示时间轴' });
  for (const name of ['沉浸式浏览', '显示时间轴', '显示日期分组栏']) {
    const toggle = browsing.getByRole('switch', { name, exact: true });
    await expect(toggle).toBeChecked();
    await toggle.click();
  }
  await page.reload();
  await expect(browsing.getByRole('switch', { checked: false })).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const requests: string[] = [];
  await page.route('**/photos/timeline?**', (route) => {
    requests.push(route.request().url());
    return route.fulfill({ json: [{ month: '2026-01', offset: 0 }] });
  });
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.mouse.move(640, 320);
  await page.goto('/photos');
  await expect(page.locator('[data-photo-id]').first()).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight))
    .toBeGreaterThan(150);
  await page.evaluate(() => window.scrollTo(0, 120));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120);
  await expect(page.locator('main header')).toHaveCSS('pointer-events', 'auto');
  await expect(page.locator('[data-slot="shell-dock"]')).toHaveCSS('pointer-events', 'auto');
  await expect(page.getByRole('group', { name: '时间分组' })).toHaveCount(0);
  await page.keyboard.press('m');
  await expect(page.getByRole('heading', { name: '2026年1月' })).toBeVisible();
  await page.keyboard.press('s');
  await expect(page.getByRole('combobox', { name: '时间分组' })).toHaveText('月');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-slot="photo-timeline"]')).toHaveCount(0);
  expect(requests).toEqual([]);

  await page.goto('/settings/appearance');
  await timeline.click();
  await page.goto('/photos');
  await expect(page.locator('[data-slot="photo-timeline"]')).toBeAttached();
  await expect(page.getByRole('group', { name: '时间分组' })).toHaveCount(0);
  expect(requests).toHaveLength(1);
});

test('single-character shortcuts can be disabled without disabling Escape', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/appearance');
  const toggle = page.getByRole('switch', { name: '单字符快捷键' });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await page.goto('/photos');
  const layout = page.getByRole('button', { name: '照片布局', exact: true });
  await expect(layout).toBeEnabled();
  await expect(layout).not.toHaveAttribute('aria-keyshortcuts');
  await layout.hover();
  await expect(page.getByRole('tooltip', { name: '照片布局', exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="tooltip-content"] kbd')).toHaveCount(0);
  await page.keyboard.press('x');
  await expect(layout).toBeVisible();
  await page.keyboard.press('l');
  await page.keyboard.press('Shift+?');
  await page.keyboard.press('/');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('search')).toHaveCount(0);
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await expect(layout).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(layout).toBeVisible();
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer).toBeFocused();
  await expect(viewer).not.toHaveAttribute('aria-keyshortcuts');
  await page.keyboard.press('b');
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await page.goto('/settings/appearance');
  await toggle.click();
  await page.keyboard.press('/');
  await expect(page.getByRole('search').getByRole('textbox')).toBeFocused();
});

test('caps and shrinks material cards without wrapping in narrow content', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/appearance');
  const cards = page.getByRole('group', { name: '材质', exact: true }).locator('label');
  await expect(cards).toHaveCount(2);

  for (const [width, cardWidth] of [
    [1024, 232],
    [1440, 232],
    [542, 232],
    [541, 231.5],
    [480, 201],
    [430, 176],
    [429, 175.5],
    [320, 121],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const [glass, solid] = await cards.evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y, width } = element.getBoundingClientRect();
        return { x, y, width };
      }),
    );
    expect(glass.width).toBe(cardWidth);
    expect(solid.width).toBe(cardWidth);
    expect(solid.y).toBe(glass.y);
    expect(solid.x).toBeGreaterThanOrEqual(glass.x + glass.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
});

test('previews and persists unified bar materials while keeping the header immersive', async ({
  page,
}, testInfo) => {
  await mockApi(page, 60);
  await page.goto('/settings/appearance');
  const materials = page.getByRole('group', { name: '材质', exact: true });
  const glass = materials.getByRole('radio', { name: '磨砂玻璃', exact: true });
  const solid = materials.getByRole('radio', { name: '纯色', exact: true });
  await expect(glass).toBeChecked();
  await expect(materials.locator('[data-material="glass"] .glass')).toHaveCSS(
    'backdrop-filter',
    'blur(24px)',
  );
  await expect(materials.locator('[data-material="solid"] .glass')).toHaveCSS(
    'backdrop-filter',
    'none',
  );
  await solid.check();
  await expect(page.locator('html')).toHaveAttribute('data-material', 'solid');
  const cards = materials.locator('label');
  await expect(cards.last()).toHaveCSS(
    'border-color',
    await cards.first().evaluate((card) => getComputedStyle(card).borderColor),
  );
  await expect(cards.last()).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(materials.locator('[data-material="glass"] .glass')).toHaveCSS(
    'backdrop-filter',
    'blur(24px)',
  );
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await materials.screenshot({ path: testInfo.outputPath('material-previews.png') });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  await expect(solid).toBeChecked();
  await page.getByRole('combobox', { name: '主题', exact: true }).click();
  await page.getByRole('option', { name: '深色', exact: true }).click();
  await page.getByRole('link', { name: '照片', exact: true }).click();
  await loadAllPhotoPages(page, 60);
  await page.evaluate(() => window.scrollTo(0, 400));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const header = page.locator('header');
  await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(header).toHaveCSS('backdrop-filter', 'none');
  expect((await header.boundingBox())!.y).toBe(0);
  const surfaces = page.locator(
    '[data-slot="shell-surface"], header fieldset.glass, [data-slot="toolbar-surface"]',
  );
  await expect(surfaces).toHaveCount(3);
  const readSurfaces = () =>
    surfaces.evaluateAll((elements) =>
      elements.map((element) => {
        const style = getComputedStyle(element);
        return {
          background: style.backgroundColor,
          border: style.borderColor,
          backdrop: style.backdropFilter,
          height: element.getBoundingClientRect().height,
          shadow: style.boxShadow,
        };
      }),
    );
  const solidSurfaces = await readSurfaces();
  expect(new Set(solidSurfaces.map((surface) => JSON.stringify(surface))).size).toBe(1);
  expect(solidSurfaces[0].backdrop).toBe('none');
  expect(solidSurfaces[0].height).toBe(44);
  expect(solidSurfaces[0].border).toBe('rgba(255, 255, 255, 0.12)');
  expect(solidSurfaces[0].shadow).toBe('none');
  expect(solidSurfaces[0].background).toBe(
    await page.locator('body').evaluate((element) => getComputedStyle(element).backgroundColor),
  );
  await page.screenshot({ path: testInfo.outputPath('solid-bars.png') });
  await page.getByRole('link', { name: '设置', exact: true }).click();
  await solid.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(glass).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-material', 'glass');
  await page.getByRole('combobox', { name: '主题', exact: true }).click();
  await page.getByRole('option', { name: '浅色', exact: true }).click();
  await page.getByRole('link', { name: '照片', exact: true }).click();
  await expect(page.getByRole('img', { name: '照片 p0000001', exact: true })).toHaveCSS(
    'opacity',
    '1',
  );
  await page.evaluate(() => window.scrollTo(0, 400));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const glassSurfaces = await readSurfaces();
  expect(new Set(glassSurfaces.map((surface) => JSON.stringify(surface))).size).toBe(1);
  expect(glassSurfaces[0].backdrop).toBe('blur(24px)');
  expect(glassSurfaces[0].height).toBe(44);
  expect(glassSurfaces[0].border).toBe('rgba(0, 0, 0, 0.08)');
  expect(glassSurfaces[0].shadow).toBe('none');
  await expect(header).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(header).toHaveCSS('backdrop-filter', 'none');
  await page.screenshot({ path: testInfo.outputPath('glass-bars.png') });
});

test('light glass keeps account, album and date fields distinct from the panel', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/settings/account');
  const dialog = page.getByRole('dialog');
  for (const name of ['修改用户名', '修改密码']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(dialog).toBeVisible();
    const password = dialog.getByLabel('当前密码', { exact: true });
    await dialog.getByRole('button', { name: '取消', exact: true }).focus();
    await expectGlassControlContrast(password);
    const idle = await password.evaluate((el) => getComputedStyle(el).borderColor);
    await password.focus();
    await expect(password).not.toHaveCSS('border-color', idle);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  await page.goto('/albums');
  await page.getByRole('button', { name: '新建相册' }).click();
  await dialog.getByRole('button', { name: /^日期范围/ }).click();
  for (const name of ['相册名称', '开始日期', '结束日期']) {
    await expectGlassControlContrast(dialog.getByLabel(name, { exact: true }));
  }
});

test('applies the selected material to layout dialog and filter sidebar', async ({ page }) => {
  await mockApi(page);
  for (const [material, backdrop] of [
    ['磨砂玻璃', 'blur(24px)'],
    ['纯色', 'none'],
  ]) {
    await page.goto('/settings/appearance');
    await page.getByRole('radio', { name: material, exact: true }).check();
    await page.getByRole('link', { name: '照片', exact: true }).click();
    const expectedSurface = await panelMaterial(page.locator('[data-slot="shell-surface"]'));
    for (const label of ['照片布局', '排序和分组', '筛选照片']) {
      await page.getByRole('button', { name: label, exact: true }).click();
      const dialog = page.getByRole(label === '筛选照片' ? 'complementary' : 'dialog', {
        name: label,
        exact: true,
      });
      const surface = label === '筛选照片' ? dialog : dialog.locator('[data-toolbar-panel]');
      await expect(surface).toHaveCSS('transform', 'none');
      await expect(surface).toHaveCSS('backdrop-filter', backdrop);
      await expect(surface).toHaveCSS('background-color', expectedSurface.background);
      await expect(surface).toHaveCSS('border-color', expectedSurface.border);
      if (label === '排序和分组') {
        const select = dialog.getByRole('combobox').last();
        if (material === '磨砂玻璃') await expectGlassControlContrast(select);
        else {
          const pageInput = await page
            .locator('html')
            .evaluate((el) => getComputedStyle(el).getPropertyValue('--input'));
          expect(
            await select.evaluate((el) => getComputedStyle(el).getPropertyValue('--input')),
          ).toBe(pageInput);
        }
      }
      if (label === '筛选照片') {
        await expect(surface).toHaveCSS('box-shadow', 'none');
      } else {
        await expect(surface).toHaveCSS('border-width', '1px');
        await expect(surface).toHaveCSS('box-shadow', /0px 1px 3px/);
        await expect(surface).toHaveCSS('box-shadow', /0px 0px 0px 1px/);
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole('button', { name: label, exact: true })).toBeFocused();
    }
  }
});

async function panelMaterial(bar: Locator) {
  return bar.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      border: style.borderColor,
      backdrop: style.backdropFilter,
    };
  });
}

for (const [material, label] of [
  ['glass', '磨砂玻璃'],
  ['solid', '纯色'],
] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`floating bars share geometry and interaction states in ${theme} ${material}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await mockApi(page);
      await page.goto('/settings/appearance');
      await page.getByRole('radio', { name: label, exact: true }).check();
      await page.getByRole('link', { name: '照片', exact: true }).click();
      const timeline = page.locator('header fieldset.glass');
      const toolbar = page.locator('header [data-slot="toolbar-content"]');
      const shell = page.locator('[data-slot="shell-content"]');
      await expect(timeline).toBeVisible();
      const dark = theme === 'dark';
      const ink = dark ? '255, 255, 255' : '0, 0, 0';
      const selected = `rgba(${ink}, ${dark ? 0.12 : 0.08})`;
      for (const surface of [
        timeline,
        page.locator('[data-slot="shell-surface"]'),
        page.locator('header [data-slot="toolbar-surface"]'),
      ]) {
        await expect(surface).toHaveCSS('height', '44px');
        await expect(surface).toHaveCSS('border-color', selected);
        await expect(surface).toHaveCSS('box-shadow', 'none');
      }
      for (const group of [timeline, toolbar, shell]) {
        await expect(group).toHaveCSS('column-gap', '4px');
        const item = group.locator('button:enabled:not([aria-pressed="true"])').first();
        await expect(item).toHaveCSS('height', '36px');
        await item.hover();
        await expect(item).toHaveCSS('background-color', `rgba(${ink}, ${dark ? 0.06 : 0.04})`);
      }
      for (const active of [
        timeline.locator('[aria-pressed="true"]'),
        shell.locator('[aria-current="page"]'),
      ]) {
        await active.hover();
        await expect(active).toHaveCSS('font-weight', '500');
        await expect(active).toHaveCSS('background-color', selected);
        await page.mouse.down();
        await expect(active).toHaveCSS('background-color', `rgba(${ink}, ${dark ? 0.16 : 0.12})`);
        await page.mouse.move(0, 0);
        await page.mouse.up();
      }
    });
  }

  test(`shares ${material} material across albums, menus and viewer overlays`, async ({ page }) => {
    await mockApi(page);
    await page.goto('/settings/appearance');
    await page.getByRole('radio', { name: label, exact: true }).check();
    await expect(page.locator('html')).toHaveAttribute('data-material', material);
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: '深色', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    const navigation = page.getByRole('navigation', { name: '我的图库', exact: true });
    const bar = page.locator('[data-slot="shell-surface"]');
    const expected = await panelMaterial(bar);
    const expectMaterial = async (surface: Locator) => {
      await expect(surface).toHaveCSS('background-color', expected.background);
      await expect(surface).toHaveCSS('border-color', expected.border);
      await expect(surface).toHaveCSS('backdrop-filter', expected.backdrop);
    };
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await expectMaterial(page.getByRole('listbox'));
    await page.keyboard.press('Escape');
    await navigation.getByRole('link', { name: '相册', exact: true }).click();
    await page.getByRole('button', { name: '新建相册', exact: true }).click();
    await expectMaterial(page.getByRole('dialog').locator('[data-toolbar-panel]'));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const more = page.getByRole('button', { name: '更多操作', exact: true });
    await more.click();
    await expectMaterial(page.getByRole('menu'));
    await page.getByRole('menuitem', { name: '编辑相册', exact: true }).click();
    const shellPanel = page
      .getByRole('dialog', { name: '编辑相册', exact: true })
      .locator('[data-shell-panel]');
    await expectMaterial(shellPanel);
    await expect(shellPanel).toHaveCSS('box-shadow', /0px 0px 0px 1px/);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await more.click();
    await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
    await expectMaterial(page.locator('span[aria-label="已置顶"]'));
    await navigation.getByRole('link', { name: '照片', exact: true }).click();
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await expect(viewer).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(viewer).toHaveCSS('backdrop-filter', 'none');
    await expectMaterial(viewer.locator('[data-slot="toolbar-surface"]'));
    await expectMaterial(viewer.getByRole('button', { name: '返回', exact: true }));
    await expectMaterial(viewer.locator('[data-slot="viewer-counter"]'));
    await viewer.getByRole('button', { name: '照片信息', exact: true }).click();
    await expectMaterial(viewer.getByRole('complementary', { name: '照片信息', exact: true }));
    await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
    const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
    await expectMaterial(picker.locator('[data-toolbar-panel]'));
    await picker.getByRole('button', { name: '新建相册', exact: true }).click();
    const nested = page.getByRole('dialog', { name: '新建相册', exact: true });
    await expectMaterial(nested.locator('[data-toolbar-panel]'));
    await expect(nested).toHaveCSS('opacity', '1');
    await expect(nested.getByLabel('相册名称')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(nested).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '新建相册', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: '加入相册', exact: true })).toBeFocused();
    await viewer.getByRole('button', { name: '隐藏信息', exact: true }).click();
    const next = viewer.getByRole('button', { name: '下一张', exact: true });
    const viewport = page.viewportSize()!;
    await page.mouse.move(viewport.width - 40, viewport.height / 2);
    await next.hover();
    const tooltip = page.locator('[data-slot="tooltip-content"]').filter({ hasText: '下一张' });
    await expectMaterial(tooltip);
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
  });

  test(`keeps the light app unchanged while the ${material} viewer and nested dialogs stay dark`, async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto('/settings/appearance');
    await page.getByRole('radio', { name: label, exact: true }).check();
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: '深色', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    const darkBackground = await page
      .locator('body')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    const themeColor = page.locator('head meta[name="theme-color"]');
    const colorScheme = page.locator('head meta[name="color-scheme"]');
    const darkThemeColor = await page
      .locator('html')
      .evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--background-dark').trim(),
      );
    const darkSurface = await page.locator('[data-slot="shell-surface"]').evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        color: style.color,
        border: style.borderColor,
        backdrop: style.backdropFilter,
      };
    });
    await page.getByRole('combobox', { name: '主题', exact: true }).click();
    await page.getByRole('option', { name: '浅色', exact: true }).click();
    await expect(page.locator('html')).toHaveClass(/light/);
    const lightThemeColor = await page
      .locator('html')
      .evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--background-light').trim(),
      );
    await expect(themeColor).toHaveCount(1);
    await expect(themeColor).toHaveAttribute('content', lightThemeColor);
    await expect(colorScheme).toHaveCount(1);
    await expect(colorScheme).toHaveAttribute('content', 'light');
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    const lightBackground = await page
      .locator('body')
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.getByRole('link', { name: '照片', exact: true }).click();
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    await expect(viewer).toHaveCSS('color-scheme', 'dark');
    await expect(viewer).toHaveCSS('color', darkSurface.color);
    await expect(viewer.locator('[data-viewer-backdrop]')).toHaveCSS(
      'background-color',
      darkBackground,
    );
    const bars = viewer.locator('[data-slot="toolbar-surface"]');
    await expect(bars).toHaveCSS('background-color', darkSurface.background);
    await expect(bars).toHaveCSS('border-color', darkSurface.border);
    await expect(bars).toHaveCSS('backdrop-filter', darkSurface.backdrop);
    await expect(page.locator('html')).toHaveClass(/light/);
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
    await expect(themeColor).toHaveAttribute('content', darkThemeColor);
    await expect(colorScheme).toHaveAttribute('content', 'dark');
    await viewer.getByRole('button', { name: '加入相册', exact: true }).click();
    const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
    await expect(picker).toHaveCSS('color-scheme', 'dark');
    await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS(
      'background-color',
      darkSurface.background,
    );
    await picker.getByRole('button', { name: '新建相册', exact: true }).click();
    const nested = page.getByRole('dialog', { name: '新建相册', exact: true });
    await expect(nested).toHaveCSS('color-scheme', 'dark');
    await expect(nested.locator('[data-toolbar-panel]')).toHaveCSS(
      'background-color',
      darkSurface.background,
    );
    await expect(nested.getByLabel('相册名称')).toHaveCSS('color-scheme', 'dark');
    await expect(nested).toHaveCSS('opacity', '1');
    await expect(nested.getByLabel('相册名称')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(nested).toHaveCount(0);
    await expect(picker.getByRole('button', { name: '新建相册', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: '加入相册', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(page.locator('html')).toHaveClass(/light/);
    await expect(page.locator('body')).toHaveCSS('background-color', lightBackground);
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await expect(themeColor).toHaveAttribute('content', lightThemeColor);
    await expect(colorScheme).toHaveAttribute('content', 'light');
    expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');
  });
}

test('keeps browser hints dark through viewer exit and restores the latest system theme', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await mockApi(page);
  await page.goto('/photos');
  const root = page.locator('html');
  const themeColor = page.locator('head meta[name="theme-color"]');
  const colorScheme = page.locator('head meta[name="color-scheme"]');
  const expectBrowserTheme = async (mode: 'light' | 'dark') => {
    const color = await root.evaluate(
      (element, mode) => getComputedStyle(element).getPropertyValue(`--background-${mode}`).trim(),
      mode,
    );
    await expect(root).toHaveCSS('color-scheme', mode);
    await expect(themeColor).toHaveCount(1);
    await expect(themeColor).toHaveAttribute('content', color);
    await expect(colorScheme).toHaveCount(1);
    await expect(colorScheme).toHaveAttribute('content', mode);
    return color;
  };
  await expectBrowserTheme('light');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expectBrowserTheme('dark');
  await expect(root).toHaveClass(/light/);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveClass(/dark/);
  await expectBrowserTheme('dark');
  await viewer.getByRole('button', { name: '返回', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  await expectBrowserTheme('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expectBrowserTheme('light');
  await page.goto('/photos?photo=p0000001');
  const darkColor = await expectBrowserTheme('dark');
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  const closing = page.evaluate(async () => {
    const frames: { mounted: boolean; scheme: string; color: string | null }[] = [];
    const start = performance.now();
    while (performance.now() - start < 700) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      frames.push({
        mounted: !!document.querySelector('[data-viewer-backdrop]'),
        scheme: getComputedStyle(document.documentElement).colorScheme,
        color: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null,
      });
    }
    return frames;
  });
  await viewer.getByRole('button', { name: '返回', exact: true }).click();
  const frames = await closing;
  expect(frames.some((frame) => frame.mounted)).toBe(true);
  expect(
    frames
      .filter((frame) => frame.mounted)
      .every((frame) => frame.scheme === 'dark' && frame.color === darkColor),
  ).toBe(true);
  await expect(viewer).toHaveCount(0);
  await expectBrowserTheme('light');
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBeNull();
  await page.getByRole('link', { name: '相册', exact: true }).click();
  await expectBrowserTheme('light');
});
