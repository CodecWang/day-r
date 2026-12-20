import { expect, test } from '@playwright/test';

import { installMotionClock, sampleMotion } from './support/helpers';
import { mockApi } from './support/mock-api';

test('selected layout and orientation remain distinct from hovering another choice', async ({
  page,
}) => {
  await mockApi(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  const layout = page.getByRole('dialog').locator('fieldset');
  const selected = layout.locator('button[aria-pressed=true]');
  const layoutColor = await selected.evaluate((el) => getComputedStyle(el).backgroundColor);
  await selected.hover();
  await expect(selected).toHaveCSS('background-color', layoutColor);
  const other = layout.locator('button[aria-pressed=false]').first();
  await other.hover();
  await expect(other).not.toHaveCSS('background-color', layoutColor);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const panel = page.getByRole('complementary');
  await panel.getByRole('button', { name: '画面', exact: true }).click();
  const landscape = panel.getByRole('button', { name: '横图', exact: true });
  const portrait = panel.getByRole('button', { name: '竖图', exact: true });
  await landscape.click();
  await portrait.hover();
  const hover = await portrait.evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect(landscape).not.toHaveCSS('background-color', hover);
  await page.mouse.down();
  await expect(portrait).not.toHaveCSS('background-color', hover);
  await page.mouse.up();
  await expect(portrait).toHaveAttribute('aria-pressed', 'true');
  await expect(landscape).toHaveAttribute('aria-pressed', 'true');
});

test('filter sheet and backdrop respect changes to the motion preference', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/photos');
  const trigger = page.getByRole('button', { name: '筛选照片', exact: true });
  const panel = page.getByRole('dialog', { name: '筛选照片', exact: true });
  const starts = await page.evaluateHandle(() => {
    const events: string[] = [];
    document.addEventListener('animationstart', (event) => {
      const el = event.target;
      if (!(el instanceof HTMLElement) || !el.dataset['slot']?.startsWith('sheet-')) return;
      events.push(
        `${el.dataset['slot']}:${el.dataset['state']}:${getComputedStyle(el).animationDuration}`,
      );
    });
    return events;
  });
  await trigger.click();
  await expect(panel).toHaveCSS('transform', 'none');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  expect(await starts.jsonValue()).toEqual(
    expect.arrayContaining(['sheet-content:open:0.3s', 'sheet-content:closed:0.2s']),
  );

  await starts.evaluate((events) => events.splice(0));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await trigger.click();
  await expect(panel).toHaveCSS('animation-name', 'none');
  await expect(page.locator('[data-slot="sheet-overlay"]')).toHaveCSS('animation-name', 'none');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await starts.jsonValue()).toEqual([]);
});

for (const language of ['zh', 'en']) {
  test(`enlarged ${language} filters fit the phone without horizontal scrolling`, async ({
    page,
  }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((language) => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { language }, version: 0 }),
      );
    }, language);
    await page.goto('/photos');
    await page
      .getByRole('button', { name: language === 'zh' ? '筛选照片' : 'Filter photos', exact: true })
      .click();
    const panel = page.getByRole('dialog');
    const triggers = panel.locator('[data-slot="collapsible"] button[aria-expanded]');
    for (let i = 1; i < 5; i++) await triggers.nth(i).click();
    const direction = panel.getByRole('toolbar', {
      name: language === 'zh' ? '画面方向' : 'Orientation',
    });
    const last = direction.getByRole('button').last();
    await expect(last).toHaveCSS('border-left-width', '0px');
    await panel.getByRole('button', { name: '旅行', exact: true }).click();
    await panel.getByRole('button', { name: '风景', exact: true }).click();
    const matchAll = panel.getByRole('radio', {
      name: language === 'zh' ? '匹配全部' : 'Match all',
    });
    await expect(matchAll).toBeVisible();
    for (const size of [20, 24]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`;
      }, size);
      await expect(last).toHaveCSS('border-left-width', '1px');
      await expect(last).not.toHaveCSS('border-top-left-radius', '0px');
      const groupTitle = triggers.first();
      expect(await groupTitle.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      const scroll = panel.locator('.overflow-y-auto').first();
      expect(await scroll.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      const stars = panel
        .getByRole('radiogroup', { name: language === 'zh' ? '星级' : 'Rating' })
        .getByRole('radio');
      await expect(stars).toHaveCount(5);
      expect(
        await stars.evaluateAll(
          (items) => new Set(items.map((el) => el.getBoundingClientRect().top)).size,
        ),
      ).toBe(1);
    }
    await matchAll.click();
    await expect(matchAll).toHaveAttribute('aria-checked', 'true');
  });
}

test('search opens active filter groups and persists an administrative area', async ({ page }) => {
  await mockApi(page);
  await page.goto('/search?cameraMake=Canon&timelineFrom=2026-01-01');
  const trigger = page.locator('header').getByRole('button', { name: /^筛选照片/ });
  const panel = page.locator('[data-slot="photo-filter-panel"]');
  await trigger.click();
  await expect(panel.getByRole('button', { name: '整理', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(panel.getByRole('button', { name: '拍摄设备', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(panel.getByRole('button', { name: '时间', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await panel.getByRole('button', { name: '地图', exact: true }).click();
  const region = panel.getByRole('searchbox', { name: '行政区域' });
  const request = page.waitForRequest((req) => {
    const url = new URL(req.url());
    return url.pathname === '/api/v1/photos' && url.searchParams.get('region') === '西湖区';
  });
  await region.fill('西湖区');
  await request;
  await expect(page).toHaveURL(/region=/);
  await page.reload();
  await trigger.click();
  await expect(region).toHaveValue('西湖区');
  await panel.getByRole('button', { name: '重置地图分组' }).click();
  await expect(page).not.toHaveURL(/region=/);
  await expect(page).toHaveURL(/cameraMake=Canon/);
});

for (const path of ['/photos', '/albums/album001', '/search?q=img']) {
  test(`filter motion: dock follows both directions and reversals in ${path}`, async ({ page }) => {
    await installMotionClock(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await mockApi(page);
    await page.goto(path);
    await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
    const trigger = page.locator('[data-slot="action-toolbar"]').getByRole('button', {
      name: '筛选照片',
    });
    const sample = (reverse: boolean) =>
      trigger.evaluate(async (button, reverse) => {
        if (!(button instanceof HTMLButtonElement)) throw new Error('Expected filter button');
        const dock = document.querySelector('[data-slot="shell-dock"]')!;
        const center = () => {
          const rect = dock.getBoundingClientRect();
          return rect.left + rect.width / 2;
        };
        const positions = [center()];
        for (let i = 0; i < 45; i++) {
          await new Promise(requestAnimationFrame);
          positions.push(center());
          if (reverse && i === 6) button.click();
        }
        return positions;
      }, reverse);
    for (const [reverse, end] of [
      [false, 480],
      [false, 640],
      [true, 640],
    ] as const) {
      const positions = await sampleMotion(
        page,
        () => sample(reverse),
        () => trigger.click(),
      );
      expect(positions.at(-1)).toBeCloseTo(end, 0);
      expect(positions.filter((x) => x > 482 && x < 638).length).toBeGreaterThan(3);
      const steps = positions.slice(1).map((x, i) => Math.abs(x - positions[i]));
      expect(Math.max(...steps)).toBeLessThan(80);
    }
  });
}

for (const appearance of [
  { width: 1280, theme: 'light', material: 'glass', album: false },
  { width: 640, theme: 'light', material: 'glass', album: true },
  { width: 390, theme: 'dark', material: 'solid', album: true },
  { width: 320, theme: 'light', material: 'glass', album: false },
]) {
  test(`photo filters apply, count and reset on ${appearance.width}px ${appearance.material}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: appearance.width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(({ theme, material }) => {
      localStorage.setItem('theme', theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { material }, version: 0 }),
      );
    }, appearance);
    await mockApi(page, 30, [1.5, 0.75, 1]);
    const path = appearance.album ? '/albums/album001/photos' : '/photos';
    const requests: URL[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === `/api/v1${path}` || url.pathname === `/api/v1${path}/timeline`)
        requests.push(url);
    });
    await page.goto(appearance.album ? '/albums/album001' : '/photos');
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    if (appearance.width >= 1024) {
      await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
      await expect(toolbar.getByText('已选择：1', { exact: true })).toBeVisible();
      await expect(toolbar.getByRole('button', { name: /^筛选照片/ })).toHaveCount(0);
      await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
    }
    const trigger = toolbar.getByRole('button', { name: /^筛选照片/, includeHidden: true });
    await trigger.click();
    const panel = page.getByRole(appearance.width >= 1024 ? 'complementary' : 'dialog', {
      name: '筛选照片',
      exact: true,
    });
    await expect(panel).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.getByRole('button', { name: /^重置.+分组$/ })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: '重置全部筛选', exact: true })).toHaveCount(0);
    const groups = panel.locator('[data-slot="collapsible"]');
    await expect(groups).toHaveCount(5);
    await expect(groups.locator(':scope > [data-slot="separator"]')).toHaveCount(4);
    await expect(groups.last().locator('[data-slot="separator"]')).toHaveCount(0);
    const groupTriggers = groups.locator('button[aria-expanded]');
    await expect(groupTriggers).toHaveText(['整理', '拍摄设备', '画面', '时间', '地图']);
    for (let index = 0; index < 5; index++) {
      await expect(groupTriggers.nth(index)).toHaveAttribute('aria-expanded', String(index === 0));
    }
    await expect(groups.first().locator('[data-slot="collapsible-content"]')).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('photo-filters-default.png'),
      animations: 'disabled',
    });
    for (let index = 1; index < 5; index++) {
      await groupTriggers.nth(index).focus();
      await groupTriggers.nth(index).press('Enter');
    }
    const mutedLabelColor = await panel
      .locator('output.text-muted-foreground')
      .first()
      .evaluate((element) => getComputedStyle(element).color);
    const groupLayouts = await panel.evaluate((element) =>
      Array.from(element.querySelectorAll('[data-slot="collapsible"]'), (group) => {
        const trigger = group.querySelector('button[aria-expanded]')!;
        const title = trigger.querySelector('span')!;
        const content = group.querySelector('[data-slot="collapsible-content"]')!;
        const label = content.querySelector('[data-slot="field-label"]')!;
        const fields = Array.from(content.querySelectorAll('[data-slot="field"]'));
        const separator = group.querySelector('[data-slot="separator"]');
        return {
          titleSize: getComputedStyle(title).fontSize,
          labelColor: getComputedStyle(label).color,
          contentSizes: Array.from(
            content.querySelectorAll('button,input[type=date],label,p,output,[role=alert]'),
            (element) => getComputedStyle(element).fontSize,
          ),
          aligned:
            Math.abs(label.getBoundingClientRect().left - title.getBoundingClientRect().left) < 1,
          contained: fields.every(
            (field) =>
              field.getBoundingClientRect().left >= title.getBoundingClientRect().left &&
              field.getBoundingClientRect().right <= trigger.getBoundingClientRect().right - 12,
          ),
          separatorGap: separator
            ? separator.getBoundingClientRect().top - content.getBoundingClientRect().bottom
            : null,
        };
      }),
    );
    await expect(panel.getByRole('searchbox', { name: '行政区域' })).toHaveCSS(
      'font-size',
      appearance.width < 768 ? '16px' : '14px',
    );
    for (const layout of groupLayouts) {
      expect(layout.titleSize).toBe('14px');
      expect(layout.labelColor).toBe(mutedLabelColor);
      expect(layout.contentSizes.length).toBeGreaterThan(0);
      expect([...new Set(layout.contentSizes)]).toEqual(['14px']);
      expect(layout.aligned).toBe(true);
      expect(layout.contained).toBe(true);
      if (layout.separatorGap !== null) expect(layout.separatorGap).toBeGreaterThanOrEqual(12);
    }
    await expect
      .poll(async () => {
        const bounds = await panel.boundingBox();
        return bounds ? bounds.x + bounds.width : Infinity;
      })
      .toBeLessThanOrEqual(appearance.width);
    const panelBounds = (await panel.boundingBox())!;
    expect(panelBounds.y).toBeCloseTo(0, 0);
    expect(panelBounds.height).toBeCloseTo(800, 0);
    if (appearance.width < 640) {
      expect(panelBounds.x).toBeCloseTo(0, 0);
      expect(panelBounds.width).toBeCloseTo(appearance.width, 0);
    } else if (appearance.width < 1024) {
      expect(panelBounds.width).toBeCloseTo(384, 0);
      expect(panelBounds.x).toBeCloseTo(appearance.width - 384, 0);
    }
    await expect(panel.getByRole('button', { name: '时间', exact: true })).toBeVisible();
    await expect(panel.locator('input[type="date"]')).toHaveCount(2);
    const dates = await panel.evaluate((element) =>
      Array.from(element.querySelectorAll('input[type="date"]'), (input) => ({
        y: input.getBoundingClientRect().y,
        right: input.getBoundingClientRect().right,
      })),
    );
    expect(dates[0].y).toBe(dates[1].y);
    expect(dates[1].right).toBeLessThanOrEqual(appearance.width);
    await expect(panel.getByRole('button', { name: /^(元数据|文件与归属)$/ })).toHaveCount(0);
    await expect(panel.getByRole('textbox', { name: /相机/ })).toHaveCount(0);
    const orientation = panel.getByRole('toolbar', { name: '画面方向', exact: true });
    const directionWidth = await orientation.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      available: element.parentElement!.getBoundingClientRect().width,
    }));
    expect(directionWidth.width).toBeLessThan(directionWidth.available - 16);
    await orientation.getByRole('button', { name: '竖图', exact: true }).click();
    await expect(panel.getByRole('status')).toHaveText('匹配 10 张照片');
    await expect(toolbar.getByText(/^已选择/)).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（1 组条件）');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.pathname.endsWith('/timeline') &&
            url.searchParams.get('orientation') === 'portrait',
        ),
      )
      .toBe(true);
    expect(
      [...requests]
        .reverse()
        .find((url) => url.pathname === `/api/v1${path}`)
        ?.searchParams.get('skip'),
    ).toBe('0');
    await orientation.getByRole('button', { name: '横图', exact: true }).click();
    await expect(orientation.getByRole('button', { pressed: true })).toHaveCount(2);
    await expect(panel.getByRole('status')).toHaveText('匹配 20 张照片');
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（1 组条件）');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.pathname.endsWith('/timeline') &&
            url.searchParams.getAll('orientation').join(',') === 'landscape,portrait',
        ),
      )
      .toBe(true);
    await orientation.getByRole('button', { name: '横图', exact: true }).click();
    await panel.getByRole('button', { name: '画面', exact: true }).click();
    await expect(orientation).toBeHidden();
    const collapsedSpacing = await groups.nth(2).evaluate((group) => {
      const trigger = group.querySelector('button[aria-expanded]')!.getBoundingClientRect();
      const separator = group.querySelector('[data-slot="separator"]')!.getBoundingClientRect();
      const nextTrigger = group
        .nextElementSibling!.querySelector('button[aria-expanded]')!
        .getBoundingClientRect();
      return { above: separator.top - trigger.bottom, below: nextTrigger.top - separator.bottom };
    });
    expect(collapsedSpacing.above).toBeGreaterThanOrEqual(12);
    expect(collapsedSpacing.below).toBeGreaterThanOrEqual(12);
    const resetImage = panel.getByRole('button', { name: '重置画面分组', exact: true });
    await expect(resetImage).toBeVisible();
    await expect(resetImage).toHaveText('重置');
    await expect(resetImage).toHaveAttribute('data-variant', 'ghost');
    await expect(resetImage.locator('svg.lucide-rotate-ccw')).toBeVisible();
    await panel.getByRole('button', { name: '画面', exact: true }).click();
    const makes = panel.getByRole('toolbar', { name: '相机品牌', exact: true });
    const models = panel.getByRole('toolbar', { name: '相机型号', exact: true });
    await expect(models).toHaveCount(0);
    await makes.getByRole('button', { name: 'Canon', exact: true }).click();
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（2 组条件）');
    await expect(panel.getByRole('status')).toHaveText('匹配 5 张照片');
    await expect(models.getByRole('button', { name: 'Z 6', exact: true })).toHaveCount(0);
    await models.getByRole('button', { name: 'EOS', exact: true }).click();
    await makes.getByRole('button', { name: 'Nikon', exact: true }).click();
    await expect(models.getByRole('button', { name: 'EOS', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await models.getByRole('button', { name: 'Z 6', exact: true }).click();
    await expect(makes.getByRole('button', { pressed: true })).toHaveCount(2);
    await expect(models.getByRole('button', { pressed: true })).toHaveCount(2);
    await expect(panel.getByRole('status')).toHaveText('匹配 10 张照片');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.searchParams.getAll('cameraMake').join(',') === 'Canon,Nikon' &&
            url.searchParams.getAll('cameraModel').join(',') === 'EOS,Z 6',
        ),
      )
      .toBe(true);
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（2 组条件）');
    await makes.getByRole('button', { name: 'Canon', exact: true }).click();
    await expect(models.getByRole('button', { name: 'EOS', exact: true })).toHaveCount(0);
    await expect(models.getByRole('button', { name: 'Z 6', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(panel.getByRole('status')).toHaveText('匹配 5 张照片');
    await expect
      .poll(() =>
        [...requests]
          .reverse()
          .find((url) => url.pathname === `/api/v1${path}`)
          ?.searchParams.getAll('cameraModel'),
      )
      .toEqual(['Z 6']);
    await makes.getByRole('button', { name: 'Nikon', exact: true }).click();
    await expect(models).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（1 组条件）');
    await expect(panel.getByRole('status')).toHaveText('匹配 10 张照片');
    await makes.getByRole('button', { name: 'Canon', exact: true }).click();
    await expect(models.getByRole('button', { pressed: true })).toHaveCount(0);
    await models.getByRole('button', { name: 'EOS', exact: true }).click();
    await panel.getByRole('button', { name: '重置拍摄设备分组', exact: true }).click();
    await expect(models).toHaveCount(0);
    await expect(makes.getByRole('button', { pressed: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: '重置拍摄设备分组', exact: true })).toHaveCount(
      0,
    );
    await expect(panel.getByRole('status')).toHaveText('匹配 10 张照片');
    const shutterMin = panel.getByRole('slider', { name: '快门 起始', exact: true });
    const shutterMax = panel.getByRole('slider', { name: '快门 截止', exact: true });
    for (const name of ['ISO', '快门', '光圈']) {
      const field = panel.getByRole('group', { name, exact: true });
      await expect(field.locator('p[id$="-range"]')).toHaveText('不限');
      const labelBox = (await field.locator('[data-slot="field-label"]').boundingBox())!;
      const valueBox = (await field.locator('p[id$="-range"]').boundingBox())!;
      expect(labelBox.x + labelBox.width).toBeLessThan(valueBox.x);
      expect(
        Math.abs(labelBox.y + labelBox.height / 2 - valueBox.y - valueBox.height / 2),
      ).toBeLessThanOrEqual(1);
      await expect(field.locator('[data-slot="slider-track"]')).toHaveCSS('height', '4px');
      for (const thumb of await field.getByRole('slider').all()) {
        await expect(thumb).toHaveCSS('width', '12px');
        await expect(thumb).toHaveCSS('height', '12px');
      }
    }
    const exposureBoxes = await Promise.all(
      ['ISO', '快门', '光圈'].map((name) =>
        panel.getByRole('group', { name, exact: true }).boundingBox(),
      ),
    );
    for (let index = 1; index < exposureBoxes.length; index++) {
      const previous = exposureBoxes[index - 1]!;
      expect(exposureBoxes[index]!.y - previous.y - previous.height).toBeCloseTo(28);
    }
    await expect(panel.locator('[id$="-exposureTimeMin-hint"]')).toHaveCount(0);
    await shutterMax.press('ArrowLeft');
    await expect(shutterMax).toBeFocused();
    await expect(shutterMax).toHaveAttribute('aria-valuetext', '1 s');
    await expect
      .poll(() => requests.some((url) => url.searchParams.get('exposureTimeMax') === '1'))
      .toBe(true);
    await shutterMax.press('ArrowRight');
    await shutterMin.press('ArrowRight');
    await shutterMax.press('ArrowLeft');
    await shutterMin.press('ArrowRight');
    await shutterMax.press('ArrowLeft');
    await panel.getByRole('slider', { name: '光圈 起始', exact: true }).press('ArrowRight');
    await panel.getByRole('slider', { name: '光圈 起始', exact: true }).press('ArrowRight');
    await expect(shutterMin).toHaveAttribute('aria-valuetext', '1/1000 s');
    await expect(shutterMax).toHaveAttribute('aria-valuetext', '1/125 s');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.searchParams.get('exposureTimeMin') === '0.001' &&
            url.searchParams.get('exposureTimeMax') === '0.008' &&
            url.searchParams.get('fNumberMin') === '2.8',
        ),
      )
      .toBe(true);
    await shutterMin.press('ArrowLeft');
    await shutterMax.press('ArrowRight');
    await shutterMin.press('ArrowLeft');
    await shutterMax.press('ArrowRight');
    await panel.getByRole('slider', { name: '光圈 起始', exact: true }).press('ArrowLeft');
    await panel.getByRole('slider', { name: '光圈 起始', exact: true }).press('ArrowLeft');
    await expect(panel.getByRole('button', { name: '重置拍摄设备分组', exact: true })).toHaveCount(
      0,
    );
    const isoMin = panel.getByRole('slider', { name: 'ISO 起始', exact: true });
    const isoMax = panel.getByRole('slider', { name: 'ISO 截止', exact: true });
    const isoRange = panel.locator('p[id$="-isoMin-range"]');
    await expect(isoRange).toHaveText('不限');
    await expect(panel.getByText('不限', { exact: true })).toHaveCount(3);
    await isoMin.scrollIntoViewIfNeeded();
    const minBox = (await isoMin.boundingBox())!;
    const maxBox = (await isoMax.boundingBox())!;
    const requestCountBeforeDrag = requests.filter(
      (url) => url.pathname === `/api/v1${path}`,
    ).length;
    await page.mouse.move(minBox.x + minBox.width / 2, minBox.y - 4);
    await page.mouse.down();
    await page.mouse.move(
      minBox.x + minBox.width / 2 + (maxBox.x - minBox.x) / 3,
      minBox.y + minBox.height / 2,
      { steps: 5 },
    );
    await expect(isoMin).toHaveAttribute('aria-valuetext', '160');
    await expect(isoRange).toHaveText('160 - 不限');
    expect(requests.filter((url) => url.pathname === `/api/v1${path}`)).toHaveLength(
      requestCountBeforeDrag,
    );
    await page.mouse.up();
    await expect(isoMin).toHaveAttribute('aria-valuetext', '160');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.searchParams.get('isoMin') === '160' &&
            !url.searchParams.has('exposureTimeMin') &&
            !url.searchParams.has('exposureTimeMax') &&
            !url.searchParams.has('fNumberMin'),
        ),
      )
      .toBe(true);
    await isoMax.press('ArrowLeft');
    await isoMax.press('ArrowLeft');
    await expect(isoMax).toHaveAttribute('aria-valuetext', '800');
    await expect(isoMax).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片（2 组条件）');
    await isoMax.press('ArrowLeft');
    await expect(isoRange).toHaveText('160');
    await expect
      .poll(() =>
        requests.some(
          (url) =>
            url.searchParams.get('isoMin') === '160' && url.searchParams.get('isoMax') === '160',
        ),
      )
      .toBe(true);
    await panel.getByRole('button', { name: '重置拍摄设备分组', exact: true }).click();
    await expect(isoMin).toHaveAttribute('aria-valuetext', '不限');
    await expect(isoMax).toHaveAttribute('aria-valuetext', '不限');
    await expect(isoRange).toHaveText('不限');
    await expect(panel.getByRole('alert')).toHaveCount(0);
    if (appearance.width >= 1024) await trigger.click();
    else await panel.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(panel).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-pressed', 'false');
    await expect(trigger).toHaveAccessibleName('筛选照片（1 组条件）');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      appearance.width,
    );
    await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(10);
    await trigger.click();
    await expect(panel).toBeVisible();
    await expect(orientation).toBeVisible();
    await expect(groupTriggers.first()).toHaveAttribute('aria-expanded', 'false');
    await orientation.getByRole('button', { name: '竖图', exact: true }).click();
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片');
    await expect(panel.getByRole('button', { name: '重置全部筛选', exact: true })).toHaveCount(0);
    await orientation.getByRole('button', { name: '横图', exact: true }).click();
    const resetAll = panel.getByRole('button', { name: '重置全部筛选', exact: true });
    await expect(resetAll).toHaveAttribute('data-variant', 'ghost');
    await expect(resetAll.locator('svg.lucide-rotate-ccw')).toBeVisible();
    await resetAll.click();
    await expect(trigger).toHaveAttribute('aria-label', '筛选照片');
    await expect(panel.getByRole('status')).toHaveText('匹配 30 张照片');
    await expect(resetAll).toHaveCount(0);
    const box = await panel.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(appearance.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      appearance.width,
    );
    await page.screenshot({ path: testInfo.outputPath('photo-filters.png') });
    if (appearance.width >= 1024) {
      await page.setViewportSize({ width: 390, height: 800 });
      await expect(page.getByRole('dialog', { name: '筛选照片', exact: true })).toBeVisible();
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(panel).toBeVisible();
    }
    await panel.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(trigger).toBeFocused();
  });
}

test('photo filter camera options use the album scope and recover from loading errors', async ({
  page,
}) => {
  await mockApi(page, 3);
  let failed = true;
  const paths: string[] = [];
  await page.route('**/photos/filter-options', (route) => {
    paths.push(new URL(route.request().url()).pathname);
    return route.fulfill(
      failed
        ? { status: 500, json: { error: { message: 'Camera options unavailable' } } }
        : {
            json: {
              cameras: [{ make: 'Album only', models: [] }],
              iso: [160],
              exposureTime: [],
              fNumber: [],
            },
          },
    );
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '筛选照片', exact: true }).click();
  const panel = page.getByRole('complementary', { name: '筛选照片', exact: true });
  await panel.getByRole('button', { name: '拍摄设备', exact: true }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByText('当前范围暂无相机信息。')).toHaveCount(0);
  failed = false;
  await panel.getByRole('button', { name: '重试', exact: true }).click();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(
    panel.getByRole('toolbar', { name: '相机品牌' }).getByRole('button', { name: 'Album only' }),
  ).toBeVisible();
  await expect(panel.getByRole('toolbar', { name: '相机型号' })).toHaveCount(0);
  await expect(panel.getByText('不限', { exact: true })).toHaveCount(1);
  const isoMin = panel.getByRole('slider', { name: 'ISO 起始', exact: true });
  const isoMax = panel.getByRole('slider', { name: 'ISO 截止', exact: true });
  await expect(isoMin).toHaveAttribute('aria-valuetext', '不限');
  await expect(isoMax).toHaveAttribute('aria-valuetext', '不限');
  await isoMin.press('ArrowRight');
  await expect(isoMin).toHaveAttribute('aria-valuetext', '160');
  await expect(panel.getByText('当前范围暂无此拍摄参数。')).toHaveCount(2);
  await panel
    .getByRole('toolbar', { name: '相机品牌' })
    .getByRole('button', { name: 'Album only' })
    .click();
  await expect(panel.getByText('当前范围暂无相机信息。')).toHaveCount(1);
  expect(new Set(paths)).toEqual(new Set(['/api/v1/albums/album001/photos/filter-options']));
});

test('photo filter sidebar moves the header and gallery together without scaling controls', async ({
  page,
}) => {
  await installMotionClock(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page, 30, [1.5, 0.75, 1]);
  await page.goto('/photos');
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const trigger = toolbar.getByRole('button', { name: /^筛选照片/ });
  await expect(page.locator('[data-photo-id]').first()).toBeVisible();
  const before = (await toolbar.boundingBox())!;
  const sample = () =>
    page.evaluate(async () => {
      const frames: { headerRight: number; galleryRight: number; buttonWidth: number }[] = [];
      const start = performance.now();
      while (performance.now() - start < 1000) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const header = document.querySelector('main header')!.getBoundingClientRect();
        const gallery = document
          .querySelector('[data-slot="photo-gallery"]')!
          .getBoundingClientRect();
        const button = document
          .querySelector('[data-slot="action-toolbar"] button')!
          .getBoundingClientRect();
        frames.push({
          headerRight: header.right,
          galleryRight: gallery.right,
          buttonWidth: button.width,
        });
      }
      return frames;
    });
  const frames = await sampleMotion(page, sample, () => trigger.click());
  const panel = page.getByRole('complementary', { name: '筛选照片' });
  const after = (await toolbar.boundingBox())!;
  const bounds = (await panel.boundingBox())!;
  expect(before.x - after.x).toBeCloseTo(320, 0);
  expect(bounds.y).toBeCloseTo(0, 0);
  expect(bounds.height).toBeCloseTo(800, 0);
  expect(
    frames.filter((frame) => frame.galleryRight > 965 && frame.galleryRight < 1275).length,
  ).toBeGreaterThan(3);
  expect(
    Math.max(...frames.map((frame) => Math.abs(frame.headerRight - frame.galleryRight))),
  ).toBeLessThan(1);
  expect(
    Math.max(...frames.map((frame) => frame.buttonWidth)) -
      Math.min(...frames.map((frame) => frame.buttonWidth)),
  ).toBeLessThan(1);
  await panel.getByRole('button', { name: '画面', exact: true }).click();
  await panel
    .getByRole('toolbar', { name: '画面方向', exact: true })
    .getByRole('button', { name: '横图' })
    .click();
  const count = trigger.locator('span[aria-hidden="true"]');
  await expect(count).toHaveText('1');
  expect(await count.evaluate((element) => getComputedStyle(element).position)).toBe('static');
  await panel.getByRole('button', { name: '时间', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 300));
  expect((await page.locator('main header').boundingBox())!.y).toBeCloseTo(0, 0);
  await trigger.click();
  await expect(panel).toHaveCount(0);
  await expect
    .poll(async () => (await page.locator('main header').boundingBox())!.width)
    .toBeCloseTo(1280, 0);
});
