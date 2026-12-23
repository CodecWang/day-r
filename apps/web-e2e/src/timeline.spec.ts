import { expect, test, type Page } from '@playwright/test';

import { touchTest } from './support/fixtures';
import { enterTouchSelection } from './support/helpers';
import { mockApi, photo } from './support/mock-api';

test('continues a gallery by cursor without requiring a second count', async ({ page }) => {
  await mockApi(page);
  const cursor = 'after|2026-02-01T00:30:00.000Z|p0000010';
  const requests: string[] = [];
  await page.route('**/api/v1/photos?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params.get('cursor') ?? '');
    const skip = Number(params.get('skip'));
    const take = Number(params.get('take'));
    const photos = Array.from({ length: skip ? 1 : take }, (_, i) => photo(skip + i + 1));
    return route.fulfill({
      json: {
        skip,
        take,
        ...(!skip && { total: take + 1 }),
        nextCursor: skip ? null : cursor,
        groups: [{ title: '', photos }],
      },
    });
  });
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(11);
  expect(requests).toEqual(['start', cursor]);
});

test('stops automatic pagination when the total exactly fills the first page', async ({ page }) => {
  const pagination = await mockApi(page, (take) => take);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(pagination.pageSize);
  await expect(page.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  await expect(page.getByRole('slider', { name: /照片时间轴/ })).toHaveCount(0);
});

test('timeline targets dates sharing a row and follows its first group after scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 440 });
  await mockApi(page, 10);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { timeline: 'month', arrangement: 'grid', photoSize: 220 },
        version: 0,
      }),
    );
  });
  const months = [
    { month: '2026-01', offset: 0 },
    { month: '2012-12', offset: 3 },
    { month: '2010-05', offset: 4 },
    { month: '2009-03', offset: 5 },
    { month: '2008-01', offset: 6 },
  ];
  await page.route('**/api/v1/photos/timeline?**', (route) => route.fulfill({ json: months }));
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      json: {
        skip: 0,
        take: 10,
        total: 10,
        groups: months.map(({ month, offset }, index) => ({
          title: month,
          photos: Array.from({ length: (months[index + 1]?.offset ?? 10) - offset }, (_, i) =>
            photo(offset + i + 1),
          ),
        })),
      },
    }),
  );
  await page.goto('/photos');
  const rail = page.locator('[data-slot="photo-timeline"]');
  const slider = rail.getByRole('slider');
  await expect(slider).toHaveAttribute('aria-valuetext', '2026年1月');
  const bounds = (await rail.boundingBox())!;
  await page.mouse.click(bounds.x + 4, bounds.y + bounds.height / 2);
  const middle = page.getByRole('heading', { name: '2010年5月' });
  await expect.poll(async () => (await middle.boundingBox())!.y).toBeCloseTo(56, 0);
  await page.mouse.move(400, 200);
  await expect(slider).toHaveAttribute('aria-valuetext', '2010年5月');
  const position = await page.evaluate(() => window.scrollY);
  await slider.press('ArrowDown');
  await expect(slider).toHaveAttribute('aria-valuetext', '2009年3月');
  expect(await page.evaluate(() => window.scrollY)).toBe(position);
  await page.evaluate(() => window.scrollBy(0, 170));
  await expect(slider).toHaveAttribute('aria-valuetext', '2012年12月');
});

async function mockTimeline(page: Page) {
  await mockApi(page);
  const months = [
    { month: '2026-01', offset: 0 },
    { month: '2024-06', offset: 20 },
    { month: '2021-08', offset: 50 },
  ];
  const descendingOffsets = [...months].reverse();
  await page.route('**/api/v1/photos/timeline?**', (route) => route.fulfill({ json: months }));
  const offsets: number[] = [];
  await page.route('**/api/v1/photos?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const skip = Number(params.get('skip'));
    const take = Number(params.get('take'));
    offsets.push(skip);
    const photos = Array.from({ length: Math.min(take, 60 - skip) }, (_, index) => {
      const position = skip + index;
      const period = descendingOffsets.find((month) => month.offset <= position)!;
      return { ...photo(position + 1), timelineAt: `${period.month}-15T00:00:00Z` };
    });
    return route.fulfill({ json: { skip, take, total: 60, groups: [{ title: '', photos }] } });
  });
  return offsets;
}

touchTest('phone timeline defaults off and remembers an explicit opt-in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await mockTimeline(page);
  await page.goto('/settings/appearance');
  const timeline = page.getByRole('switch', { name: '显示时间轴' });
  await expect(timeline).not.toBeChecked();
  await timeline.click();
  await page.goto('/photos');
  await expect(page.locator('[data-slot="photo-timeline"]')).toBeAttached();
});

async function enableTouchTimeline(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { showPhotoTimeline: true, photoSize: 220 }, version: 0 }),
    );
  });
}

touchTest(
  'touch timeline only captures the visible thumb and keeps the date clear of the finger',
  async ({ page }) => {
    await enableTouchTimeline(page);
    await page.setViewportSize({ width: 390, height: 700 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockTimeline(page);
    await page.goto('/photos');
    const rail = page.locator('[data-slot="photo-timeline"]');
    const thumb = rail.getByRole('slider');
    const label = rail.locator('[data-slot="photo-timeline-label"]');
    await expect(rail).toHaveAttribute('data-visible', 'false');
    const hit = (x: number, y: number) =>
      page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-slot="photo-timeline"]'),
        [x, y],
      );
    const initial = (await thumb.boundingBox())!;
    expect(await hit(380, initial.y + 5)).toBe(false);
    await page.evaluate(() => scrollBy(0, 40));
    await expect(rail).toHaveAttribute('data-visible', 'true');
    const rect = (await thumb.boundingBox())!;
    const y = rect.y + rect.height / 2;
    expect(await hit(355, y)).toBe(true);
    expect(await hit(378, y + 60)).toBe(false);
    expect(await hit(355, y + 60)).toBe(false);
    await page.touchscreen.tap(355, y);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rail).toHaveAttribute('data-visible', 'false');
    expect(await hit(355, y)).toBe(false);
    await page.touchscreen.tap(355, 170);
    await expect(page.getByRole('dialog', { name: '照片信息' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.evaluate(() => scrollBy(0, 40));
    await expect(rail).toHaveAttribute('data-visible', 'true');
    const center = (await thumb.boundingBox())!;
    const position = await label.evaluateHandle((el) => {
      const sample = { right: Infinity, bottom: Infinity };
      window.addEventListener(
        'pointerup',
        () => {
          const rect = el.getBoundingClientRect();
          sample.right = rect.right;
          sample.bottom = rect.bottom;
        },
        { once: true, capture: true },
      );
      return sample;
    });
    await page.touchscreen.tap(370, center.y + center.height / 2);
    const bubble = await position.jsonValue();
    expect(bubble.right).toBeLessThanOrEqual(326);
    expect(bubble.bottom).toBeLessThanOrEqual(center.y + center.height / 2 + 1);
  },
);

touchTest(
  'rightmost selection preview takes priority over the timeline hit area',
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { arrangement: 'grid', photoSize: 220, showPhotoTimeline: true },
          version: 0,
        }),
      );
    });
    await mockTimeline(page);
    await page.goto('/photos');
    await enterTouchSelection(page);
    await page.getByRole('button', { name: '选择 p0000001' }).click();
    const rail = page.locator('[data-slot="photo-timeline"]');
    const preview = page.getByRole('button', { name: '预览照片 p0000002' });
    await expect(preview).toBeInViewport();
    const bounds = (await rail.boundingBox())!;
    const button = (await preview.boundingBox())!;
    const x = button.x + button.width / 2;
    const y = button.y + button.height / 2;
    expect(x).toBeGreaterThan(bounds.x);
    expect(x).toBeLessThan(bounds.x + bounds.width);
    expect(y).toBeGreaterThan(bounds.y);
    expect(y).toBeLessThan(bounds.y + bounds.height);
    const slider = rail.getByRole('slider');
    await page.mouse.move(x, y - button.height);
    await expect(rail).toHaveAttribute('data-visible', 'true');
    await page.mouse.down();
    const start = Number(await slider.getAttribute('aria-valuenow'));
    await page.mouse.move(x, y);
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeGreaterThan(start);
    await page.mouse.move(x, bounds.y);
    await page.mouse.up();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await preview.hover();
    await page.touchscreen.tap(x, y);
    await expect(page.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  },
);

touchTest(
  'photo timeline previews a drag and jumps directly to an unloaded month',
  async ({ page }) => {
    await enableTouchTimeline(page);
    await page.setViewportSize({ width: 390, height: 700 });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    const offsets = await mockTimeline(page);
    await page.goto('/photos');
    const slider = page.getByRole('slider', { name: /照片时间轴/ });
    await expect(slider).toHaveAttribute('aria-valuetext', '2026年1月');
    const rail = slider.locator('xpath=ancestor::aside');
    await expect(rail).toHaveCSS('opacity', '0');
    const gallery = page.locator('[data-slot="photo-gallery"]');
    const galleryWidth = (await gallery.boundingBox())!.width;
    expect(await gallery.evaluate((element) => getComputedStyle(element).paddingRight)).toBe('4px');
    const bounds = (await rail.boundingBox())!;
    expect(bounds.width).toBe(64);
    expect(bounds.x + bounds.width).toBe(
      await page.evaluate(() => document.documentElement.clientWidth),
    );
    const x = bounds.x + 4;
    const dateLabel = rail.locator('[data-slot="photo-timeline-label"]');
    await expect(dateLabel).toHaveCSS('backdrop-filter', 'blur(24px)');
    await expect(dateLabel).toHaveCSS('border-color', 'rgba(255, 255, 255, 0.12)');
    await expect(rail.locator('[data-slot="photo-timeline-track"]')).toHaveCSS(
      'box-shadow',
      'none',
    );
    const labelRight = () => dateLabel.evaluate((element) => element.getBoundingClientRect().right);
    const restingLabelRight = await labelRight();
    await page.mouse.move(x, bounds.y + bounds.height * 0.4);
    await expect(rail).toHaveCSS('opacity', '1');
    expect((await rail.boundingBox())!.width).toBe(bounds.width);
    expect(Math.abs((await labelRight()) - restingLabelRight)).toBeLessThan(1);
    const track = (await rail.locator('[data-slot="photo-timeline-track"]').boundingBox())!;
    expect(track.x - (await labelRight())).toBeGreaterThan(6);
    expect(track.x - (await labelRight())).toBeLessThan(20);
    expect((await gallery.boundingBox())!.width).toBe(galleryWidth);
    await expect(rail.getByText('2024', { exact: true })).toBeVisible();
    await expect(rail.getByText('2024年6月')).toBeVisible();
    await page.mouse.down();
    await page.mouse.move(x, bounds.y + bounds.height * 0.45);
    const firstPosition = Number(await slider.getAttribute('aria-valuenow'));
    await page.mouse.move(x, bounds.y + bounds.height * 0.6);
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeGreaterThan(firstPosition + 5);
    await expect(slider).toHaveAttribute('aria-valuetext', '2024年6月');
    await page.mouse.move(x, bounds.y + bounds.height * 0.9);
    await expect(rail.getByText('2021年8月')).toBeVisible();
    expect(offsets).not.toContain(40);
    await page.mouse.up();

    await expect(page.getByRole('button', { name: '照片 p0000054' })).toBeInViewport();
    await expect(page.getByRole('button', { name: '照片 p0000001' })).toHaveCount(0);
    await expect(slider).toHaveAttribute('aria-valuetext', '2021年8月');
    expect(offsets).toContain(40);
    expect(offsets).not.toContain(30);
    await expect(page.getByText(/从 .* 开始浏览|返回列表开头/)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    await page.mouse.move(150, 100);
    await expect(rail).toHaveCSS('opacity', '0');
    await page.evaluate(async () => {
      const scrolled = new Promise<void>((resolve) => {
        window.addEventListener('scroll', () => resolve(), { once: true });
      });
      window.scrollBy({ top: -72, behavior: 'instant' });
      await scrolled;
    });
    await expect(rail).toHaveAttribute('data-visible', 'false');
    await page.mouse.wheel(0, -900);
    await expect(rail).toHaveAttribute('data-visible', 'true');
    expect(Math.abs((await labelRight()) - restingLabelRight)).toBeLessThan(1);
    await expect(rail).toHaveCSS('opacity', '0');
    expect((await rail.boundingBox())!.width).toBe(bounds.width);
    expect(Math.abs((await labelRight()) - restingLabelRight)).toBeLessThan(1);

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(page.locator('[data-photo-id="p0000031"]')).toBeAttached();
    await page.locator('[data-photo-id="p0000041"]').scrollIntoViewIfNeeded();
    await expect(slider).toHaveAttribute('aria-valuetext', '2024年6月');
    await page.locator('[data-photo-id="p0000060"]').scrollIntoViewIfNeeded();
    await expect(slider).toHaveAttribute('aria-valuetext', '2021年8月');

    await slider.press('Home');
    await expect(page.getByRole('button', { name: '照片 p0000001' })).toBeVisible();
    await expect(slider).toHaveAttribute('aria-valuetext', '2026年1月');

    await page.locator('[data-photo-id="p0000010"]').scrollIntoViewIfNeeded();
    await page.locator('[data-photo-id="p0000020"]').scrollIntoViewIfNeeded();
    await page
      .locator('[data-photo-id="p0000021"]')
      .evaluate((tile) => tile.scrollIntoView({ block: 'start' }));
    await expect(slider).toHaveAttribute('aria-valuetext', '2024年6月');

    await page.mouse.click(x, bounds.y);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(slider).toHaveAttribute('aria-valuetext', '2026年1月');
    await expect(page.getByRole('button', { name: '照片 p0000001' })).toBeInViewport();
  },
);

test('photo timeline keeps the visible photo anchored when loading earlier pages', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.emulateMedia({ colorScheme: 'light' });
  await mockTimeline(page);
  let releasePrevious: (() => void) | undefined;
  const previousResponse = new Promise<void>((resolve) => {
    releasePrevious = resolve;
  });
  let holdPrevious = false;
  let attempts = 0;
  let failPrevious = false;
  await page.route('**/api/v1/photos?**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (holdPrevious && params.get('take') === '10' && params.get('skip') === '30') {
      attempts++;
      if (failPrevious) {
        return route.fulfill({
          status: 400,
          json: { error: { code: 'BAD_REQUEST', message: 'Previous page unavailable' } },
        });
      }
      await previousResponse;
    }
    return route.fallback();
  });
  await page.goto('/photos');
  const rail = page.locator('[data-slot="photo-timeline"]');
  const slider = rail.getByRole('slider');
  await expect(rail).toHaveCSS('opacity', '0');
  expect(
    await page
      .locator('[data-slot="photo-gallery"]')
      .evaluate((element) => getComputedStyle(element).paddingRight),
  ).toBe('0px');
  const bounds = (await rail.boundingBox())!;
  expect(bounds.width).toBe(64);
  expect(bounds.x + bounds.width).toBe(
    await page.evaluate(() => document.documentElement.clientWidth),
  );
  const dateLabel = rail.locator('[data-slot="photo-timeline-label"]');
  const labelRight = await dateLabel.evaluate((element) => element.getBoundingClientRect().right);
  const track = rail.locator('[data-slot="photo-timeline-track"]');
  await expect(track).toHaveCSS('box-shadow', 'none');
  await expect(track).toHaveCSS('background-color', /0\.45\)$/);
  await page.mouse.move(bounds.x + 4, bounds.y + bounds.height * 0.9);
  await expect(rail).toHaveCSS('opacity', '1');
  expect((await rail.boundingBox())!.width).toBe(bounds.width);
  expect(
    Math.abs(
      (await dateLabel.evaluate((element) => element.getBoundingClientRect().right)) - labelRight,
    ),
  ).toBeLessThan(1);
  await page.mouse.click(bounds.x + 4, bounds.y + bounds.height * 0.9);
  await expect(page.locator('[data-photo-id="p0000054"]')).toBeInViewport();
  await expect(slider).toHaveAttribute('aria-valuetext', '2021年8月');
  holdPrevious = true;
  failPrevious = true;
  await page.mouse.move(600, 300);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  const error = page.locator('[data-slot="previous-photos"]').getByRole('alert');
  await expect(error).toContainText('请求无效');
  expect(attempts).toBe(1);
  await expect(page.locator('[data-photo-id="p0000054"]')).toBeAttached();
  await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  expect(attempts).toBe(1);

  failPrevious = false;
  await error.getByRole('button', { name: '重试', exact: true }).click({ trial: true });
  const anchor = page.locator('[data-photo-id="p0000041"]');
  const before = (await anchor.boundingBox())!.y;
  await error.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.locator('[data-slot="previous-photos"]').getByRole('status')).toBeVisible();
  releasePrevious?.();
  await expect(page.locator('[data-photo-id="p0000031"]')).toBeAttached();
  await expect
    .poll(() =>
      page.evaluate(async (before) => {
        let largestShift = 0;
        for (let frame = 0; frame < 5; frame++) {
          await new Promise(requestAnimationFrame);
          const tile = document.querySelector('[data-photo-id="p0000041"]');
          largestShift = Math.max(
            largestShift,
            tile ? Math.abs(tile.getBoundingClientRect().top - before) : Infinity,
          );
        }
        return largestShift;
      }, before),
    )
    .toBeLessThan(2);
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  );
  await expect(page.locator('[data-photo-id="p0000060"]')).toBeInViewport();
  await expect(slider).toHaveAttribute('aria-valuetext', '2021年8月');
  await expect(rail).toHaveCSS('opacity', '0');
  expect(
    Math.abs(
      (await dateLabel.evaluate((element) => element.getBoundingClientRect().right)) - labelRight,
    ),
  ).toBeLessThan(1);
});

test('paginates without duplicating timeline groups and changes grouping', async ({ page }) => {
  const pagination = await mockApi(page, (take) => take + 1);
  let releaseNextPage: (() => void) | undefined;
  const nextPage = new Promise<void>((resolve) => {
    releaseNextPage = resolve;
  });
  let requests = 0;
  await page.route('**/api/v1/photos?**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (Number(params.get('skip')) > 0 && params.get('timeline') === 'month') {
      requests += 1;
      await nextPage;
    }
    await route.fallback();
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '月', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(pagination.pageSize);
  const month = page.getByRole('heading', { name: '2026年1月', exact: true });
  try {
    await expect(month.getByText(`已加载 ${pagination.pageSize}`, { exact: true })).toBeVisible();
    await page
      .getByRole('button', { name: `照片 ${photo(pagination.pageSize).photoId}`, exact: true })
      .scrollIntoViewIfNeeded();
    const loading = page.locator('[data-slot="infinite-scroll"]').getByRole('status');
    await expect(loading).toContainText('加载中');
    await expect(page.getByRole('button', { name: '照片布局', exact: true })).toBeEnabled();
    await page.mouse.wheel(0, 200);
    await expect(loading).toBeVisible();
    expect(requests).toBe(1);
  } finally {
    releaseNextPage?.();
  }
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(pagination.pageSize + 1);
  await expect(page.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  await expect(month).toHaveCount(1);
  await expect(month.getByText(String(pagination.pageSize + 1), { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '日', exact: true }).click();
  await expect(page.getByRole('heading', { name: '2026年1月2日', exact: true })).toBeVisible();
});

test('automatically fills a tall viewport until all photo pages are loaded', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 6000 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { arrangement: 'grid', photoSize: 100 },
        version: 0,
      }),
    );
  });
  const pagination = await mockApi(page, (take) => take * 2 + 1);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(
    pagination.pageSize * 2 + 1,
  );
  await expect(page.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('keeps loaded photos after a next-page error and waits for an explicit retry', async ({
  page,
}) => {
  const fixture = await mockApi(page, (take) => take + 1);
  let attempts = 0;
  await page.route('**/api/v1/photos?**', async (route) => {
    if (Number(new URL(route.request().url()).searchParams.get('skip')) > 0) {
      attempts += 1;
      if (attempts === 1) {
        return route.fulfill({
          status: 400,
          json: { error: { code: 'UNAVAILABLE', message: 'Next page unavailable' } },
        });
      }
    }
    return route.fallback();
  });
  await page.goto('/photos');
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos.first()).toBeVisible();
  await expect(photos).toHaveCount(fixture.pageSize);
  await photos.last().scrollIntoViewIfNeeded();
  const pagination = page.locator('[data-slot="infinite-scroll"]');
  await expect(pagination.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(photos).toHaveCount(fixture.pageSize);
  await photos.first().scrollIntoViewIfNeeded();
  await photos.last().scrollIntoViewIfNeeded();
  await expect(pagination.getByRole('alert')).toBeVisible();
  expect(attempts).toBe(1);
  await pagination.getByRole('button', { name: '重试', exact: true }).click();
  await expect(photos).toHaveCount(fixture.pageSize + 1);
  await expect(pagination).toHaveCount(0);
  expect(attempts).toBe(2);
});

test.describe('localized timeline calendar dates', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('preserves group dates and precision when switching languages', async ({ page }) => {
    await mockApi(page);
    await page.goto('/photos');
    for (const [label, title] of [
      ['年', '2026年'],
      ['月', '2026年1月'],
      ['日', '2026年1月2日'],
    ]) {
      await page.getByRole('button', { name: label, exact: true }).click();
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    }
    await page.getByRole('link', { name: '设置', exact: true }).click();
    await page.getByRole('combobox', { name: '语言', exact: true }).click();
    await page.getByRole('option', { name: 'English', exact: true }).click();
    await page.getByRole('link', { name: 'Photos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Jan 2, 2026', exact: true })).toBeVisible();
  });
});
