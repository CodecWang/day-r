import { expect, test } from '@playwright/test';

import { touchTest } from './support/fixtures';
import {
  enterTouchSelection,
  installMotionClock,
  loadAllPhotoPages,
  sampleMotion,
  sampleSurfaceMorph,
  tabKey,
} from './support/helpers';
import { albumDefaults, date, mockApi, photo } from './support/mock-api';

test('album quick actions toggle without opening the album', async ({ page }) => {
  await mockApi(page);
  await page.goto('/albums');
  const album = page.getByRole('link', { name: /Weekend/ });
  const more = page.getByRole('button', { name: '更多操作', exact: true });
  await expect(more.locator('..')).toHaveCSS('opacity', '0');
  await album.hover();
  await expect(more.locator('..')).toHaveCSS('opacity', '1');
  await expect(page.getByRole('button', { name: /置顶|精选/ })).toHaveCount(0);
  await more.click();
  await page.getByRole('menuitem', { name: '设为精选' }).click();
  const unfeature = page.getByRole('button', { name: '取消精选' });
  await expect(unfeature).toBeVisible();
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await page.mouse.move(0, 0);
  await expect(unfeature).toHaveCSS('opacity', '1');
  await album.hover();
  await more.click();
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
  await expect(page.getByRole('region', { name: '已置顶' })).toBeVisible();
  const unpin = page.getByRole('button', { name: '取消置顶', exact: true });
  for (const [button, side] of [
    [unpin, 'left'],
    [unfeature, 'right'],
  ] as const) {
    await expect(button).toHaveCSS('width', '26px');
    await expect(button.locator('svg')).toHaveCSS('width', '12px');
    await expect(button).toHaveCSS(side, '8px');
    await expect(button).toHaveCSS('bottom', '8px');
    await expect
      .poll(() =>
        button.evaluate((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return [x - 2.5, x + width + 2.5].every(
            (point) => document.elementFromPoint(point, y + height / 2) === element,
          );
        }),
      )
      .toBe(true);
  }
  await unpin.press('Enter');
  await expect(unpin).toHaveCount(0);
  await unfeature.click();
  await expect(unfeature).toHaveCount(0);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await expect(page).toHaveURL(/\/albums$/);
});

test('album quick actions let viewers pin but not feature albums', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false, userId: 2, libraryId: 1 },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    }),
  );
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en', material: 'solid' }, version: 0 }),
    );
  });
  await page.goto('/albums');
  await page.getByRole('link', { name: /Weekend/ }).hover();
  await page.getByRole('button', { name: 'More actions', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /Feature album/i })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Pin', exact: true }).click();
  const unpin = page.getByRole('button', { name: 'Unpin' });
  await unpin.hover();
  await expect(page.getByRole('tooltip', { name: 'Unpin' })).toBeVisible();
});

test('first pin and last unpin move the year smoothly without resizing the cover', async ({
  page,
}) => {
  await installMotionClock(page);
  await mockApi(page);
  await page.goto('/albums');
  const year = page.getByRole('heading', { name: '2026', exact: true });
  const pinned = page.getByRole('region', { name: '已置顶' });
  const top = (await year.boundingBox())!.y;
  async function toggle(label: string) {
    await page.getByRole('heading', { name: 'Weekend' }).hover();
    await page.getByRole('button', { name: '更多操作', exact: true }).click();
    const sample = () =>
      year.evaluate(async (heading) => {
        const samples = [];
        const deadline = performance.now() + 1000;
        while (performance.now() < deadline) {
          await new Promise(requestAnimationFrame);
          const row = document.querySelector('section[aria-label="已置顶"]');
          if (!row) {
            if (samples.length) break;
            continue;
          }
          const opacity = Number(getComputedStyle(row).opacity);
          if (opacity > 0 && opacity < 1) {
            const cover = row.querySelector('a')!.getBoundingClientRect();
            samples.push({
              y: heading.getBoundingClientRect().y,
              width: cover.width,
              bottomClipped: cover.bottom > row.getBoundingClientRect().bottom + 1,
            });
          } else if (samples.length) break;
        }
        return samples;
      });
    return sampleMotion(page, sample, () =>
      page.getByRole('menuitem', { name: label, exact: true }).click(),
    );
  }
  const opening = await toggle('置顶');
  await expect(pinned).toHaveCSS('opacity', '1');
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  const expanded = (await year.boundingBox())!.y;
  const width = (await pinned.getByRole('link').boundingBox())!.width;
  const closing = await toggle('取消置顶');
  await expect(pinned).toHaveCount(0);
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await expect.poll(async () => (await year.boundingBox())!.y).toBe(top);
  for (const frames of [opening, closing]) {
    expect(frames.some((frame) => frame.y > top && frame.y < expanded)).toBe(true);
    expect(frames.every((frame) => frame.width === width)).toBe(true);
    expect(frames.every((frame) => !frame.bottomClipped)).toBe(true);
  }
});

touchTest(
  'pinning and featuring leave the grid in place until View and reveal the destination',
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 720 });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await mockApi(page);
    const albums = Array.from({ length: 24 }, (_, index) => ({
      ...albumDefaults,
      albumId: `album${String(index + 1).padStart(3, '0')}`,
      title: `Trip ${index + 1}`,
      coverId: null,
      pinned: index < 3,
      createdAt: date,
      photosCount: 0,
      cover: null,
    }));
    const pins = albums.slice(0, 3);
    await page.route('**/api/v1/albums?**', (route) => {
      const scope = new URL(route.request().url()).searchParams.get('scope');
      const pinned = scope === 'pinned';
      const items = pinned
        ? pins
        : scope === 'featured'
          ? albums.filter((item) => item.featured)
          : albums;
      return route.fulfill({
        json: {
          total: items.length,
          skip: 0,
          take: 100,
          groups: [{ title: pinned ? '' : '2026', albums: items }],
        },
      });
    });
    for (const album of [albums[23], albums[3]]) {
      await page.route(`**/api/v1/albums/${album.albumId}`, (route) => {
        const update = route.request().postDataJSON();
        Object.assign(album, update);
        if (update.pinned) pins.unshift(album);
        const { albumId, title, coverId, pinned, featured } = album;
        return route.fulfill({
          json: { ...albumDefaults, albumId, title, coverId, pinned, featured },
        });
      });
    }
    await page.goto('/albums');
    const row = page.getByRole('region', { name: '已置顶' });
    const more = page.getByRole('button', { name: '更多操作', exact: true });
    const pin = page.getByRole('menuitem', { name: '置顶', exact: true });
    await more.last().scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => scrollY);
    expect(before).toBeGreaterThan(500);
    await more.last().tap();
    await pin.tap();
    const notice = page.locator('[data-sonner-toast]');
    await expect(notice).toContainText('已置顶「Trip 24」');
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await notice.getByRole('button', { name: '查看' }).tap();
    await expect(row.getByRole('link').first()).toBeFocused();
    await expect(row.getByRole('link').first()).toBeInViewport({ ratio: 1 });
    await expect(notice).toHaveCount(0);
    await row.getByRole('link').last().scrollIntoViewIfNeeded();
    await expect(row.getByRole('link').first()).not.toBeInViewport();
    await more.nth(3).tap();
    await pin.tap();
    await expect(row.getByRole('link').first()).toHaveAccessibleName(/^Trip 4 /);
    await expect(row.getByRole('link').first()).toBeInViewport({ ratio: 1 });
    await expect(notice).toHaveCount(0);
    await more.last().scrollIntoViewIfNeeded();
    const scrollBeforeFeature = await page.evaluate(() => scrollY);
    await more.last().tap();
    await page.getByRole('menuitem', { name: '设为精选' }).tap();
    await expect(notice).toContainText('已将「Trip 24」设为精选');
    expect(await page.evaluate(() => scrollY)).toBe(scrollBeforeFeature);
    await notice.getByRole('button', { name: '查看' }).tap();
    const slide = page.getByRole('region', { name: '相册大封面' }).getByRole('link');
    await expect(slide).toHaveAttribute('href', '/albums/album024');
    await expect(slide).toBeFocused();
    await expect(slide).toBeInViewport();
  },
);

test('pinned covers fade while neighbors slide and keep their spacing', async ({ page }) => {
  await installMotionClock(page);
  await mockApi(page);
  const albums = ['Weekend', 'Family', 'Trip'].map((title, index) => ({
    ...albumDefaults,
    albumId: `album00${index + 1}`,
    title,
    coverId: photo(1).photoId,
    cover: photo(1),
    pinned: index > 0,
    createdAt: date,
    photosCount: 1,
  }));
  await page.route('**/api/v1/albums?**', (route) => {
    const pinned = new URL(route.request().url()).searchParams.get('scope') === 'pinned';
    const items = pinned ? albums.filter((album) => album.pinned) : albums;
    return route.fulfill({
      json: {
        total: items.length,
        skip: 0,
        take: 10,
        groups: [{ title: pinned ? '' : '2026', albums: items }],
      },
    });
  });
  await page.route('**/api/v1/albums/album00*', (route) => {
    const album = albums.find((item) => route.request().url().endsWith(item.albumId))!;
    album.pinned = route.request().postDataJSON().pinned;
    const { albumId, title, coverId, pinned } = album;
    return route.fulfill({ json: { ...albumDefaults, albumId, title, coverId, pinned } });
  });
  await page.goto('/albums');
  const row = page.getByRole('region', { name: '已置顶' });
  const card = row.getByRole('link', { name: /^Trip/ });
  await expect(card.locator('img')).toHaveCSS('opacity', '1');
  const start = (await card.boundingBox())!.x;
  const sample = () =>
    row.evaluate(async (region) => {
      const frames = [];
      const deadline = performance.now() + 900;
      while (performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        const cards = Array.from(region.querySelectorAll('[data-return-scroll] > div'));
        const covers = cards.map((card) => card.querySelector('a')!.getBoundingClientRect());
        frames.push({
          last: covers.at(-1)!.x,
          fading: cards.some((card) => {
            const opacity = Number(getComputedStyle(card).opacity);
            return opacity > 0 && opacity < 1 && getComputedStyle(card).clipPath.includes('round');
          }),
          spaced: covers.every(
            (cover, i) => !i || Math.abs(cover.left - covers[i - 1].right - 12) < 1,
          ),
        });
      }
      return frames;
    });
  for (const [index, label] of [
    [0, '置顶'],
    [0, '取消置顶'],
    [0, '置顶'],
    [1, '取消置顶'],
  ] as const) {
    await page.getByRole('heading', { name: albums[index].title }).hover();
    await page.getByRole('button', { name: '更多操作', exact: true }).nth(index).click();
    const frames = await sampleMotion(page, sample, () =>
      page
        .locator('[role="menu"][data-state="open"]')
        .getByRole('menuitem', { name: label, exact: true })
        .click(),
    );
    expect(frames.at(-1)!.spaced).toBe(true);
    expect(
      new Set(frames.filter((frame) => frame.fading).map((frame) => frame.last)).size,
    ).toBeGreaterThan(2);
    if (label === '置顶') expect((await card.boundingBox())!.x).toBeGreaterThan(start);
    else expect((await card.boundingBox())!.x).toBe(start);
  }
});

test('pinned album shortcuts remain visible when individual album years collapse', async ({
  page,
}) => {
  await mockApi(page);
  const albums = ['Weekend', '旅行', 'Family'].map((title, index) => ({
    albumId: `album00${index + 1}`,
    ...albumDefaults,
    title,
    coverId: index === 0 ? photo(1).photoId : null,
    cover: index === 0 ? photo(1) : null,
    pinned: index < 2,
    createdAt: index === 2 ? '2025-05-01T00:00:00.000Z' : date,
    photosCount: index === 0 ? 12 : 0,
  }));
  await page.route('**/api/v1/albums?**', (route) => {
    if (new URL(route.request().url()).searchParams.get('scope') === 'pinned') {
      return route.fulfill({
        json: {
          total: 2,
          skip: 0,
          take: 100,
          groups: [{ title: '', albums: [albums[1], albums[0]] }],
        },
      });
    }
    return route.fulfill({
      json: {
        total: 3,
        skip: 0,
        take: 10,
        groups: [
          { title: '2026', albums: albums.slice(0, 2) },
          { title: '2025', albums: albums.slice(2) },
        ],
      },
    });
  });
  await page.goto('/albums');
  const pinned = page.getByRole('region', { name: '已置顶' });
  await expect(pinned.getByRole('link').first()).toHaveAccessibleName(/旅行/);
  await expect(pinned.getByRole('heading')).toHaveCount(0);
  await expect(pinned.getByText('Weekend')).toBeVisible();
  await expect(pinned.getByText('12 张照片')).toBeVisible();
  await expect(pinned.getByText('旅行')).toBeVisible();
  await expect(pinned.getByText('0 张照片')).toBeVisible();
  const year = page.getByRole('button', { name: '2026 2 个相册' });
  const content = page.locator('[data-slot="collapsible-content"]').first();
  await expect(content).toHaveCSS('animation-name', 'none');
  const arrow = year.locator('svg');
  await expect(arrow).toBeVisible();
  await expect(arrow).toHaveCSS('rotate', '90deg');
  const heading = page.getByRole('heading', { name: '2026', exact: true });
  const width = (await heading.boundingBox())!.width;
  await heading.click({ position: { x: width - 8, y: 20 } });
  await expect(year).toHaveAttribute('aria-expanded', 'true');
  await year.click();
  await expect(year).toHaveAttribute('aria-expanded', 'false');
  await expect(content).toBeHidden();
  await expect(arrow).toHaveCSS('rotate', 'none');
  await page.reload();
  await expect(year).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('link', { name: /Weekend/ })).toHaveCount(1);
  await expect(pinned.getByText('Weekend')).toBeVisible();
  await expect(page.getByRole('link', { name: /Family/ })).toBeVisible();
  await year.press('Space');
  await expect(content).toHaveCSS('animation-duration', '0.2s');
  await page.reload();
  await expect(year).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: /Weekend/ })).toHaveCount(2);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(arrow).toHaveCSS('transition-property', 'none');
  await year.click();
  await expect(content).toBeHidden();
  await expect(content).toHaveCSS('animation-name', 'none');
  const lastPin = pinned.getByRole('link').last();
  await lastPin.scrollIntoViewIfNeeded();
  await expect(lastPin).toBeInViewport({ ratio: 1 });
  const clearance = await lastPin.evaluate((link) => {
    const scroller = link.closest('.overflow-x-auto')!;
    return (
      scroller.getBoundingClientRect().top +
      scroller.clientHeight -
      link.getBoundingClientRect().bottom
    );
  });
  expect(clearance).toBeCloseTo(20, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('album lead covers alternate across full years without shifting on collapse', async ({
  page,
}) => {
  await mockApi(page);
  const groups = [3, 1, 3, 3].map((count, index) => ({
    title: String(2026 - index),
    albums: Array.from({ length: count }, (_, item) => ({
      albumId: `album0${index}${item}`,
      ...albumDefaults,
      title: `Year ${2026 - index} album ${item}`,
      createdAt: `${2026 - index}-01-02T00:00:00.000Z`,
      photosCount: 0,
      pinned: false,
      coverId: null,
      cover: null,
    })),
  }));
  await page.route('**/api/v1/albums?**groupBy=year**', (route) =>
    route.fulfill({
      json: { groups, total: 10, skip: 0, take: 10 },
    }),
  );
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/albums');
  const lead = (year: number) =>
    page.getByRole('region', { name: '相册大封面' }).filter({ hasText: `Year ${year} album 0` });
  const left = (await lead(2026).boundingBox())!;
  const right = (await lead(2024).boundingBox())!;
  expect(right.x + right.width).toBeCloseTo(375 - left.x, 0);
  expect(right.x).toBeGreaterThan(left.x);
  expect((await lead(2023).boundingBox())!.x).toBeCloseTo(left.x, 0);
  await page.getByRole('button', { name: /^2026 / }).click();
  await expect(lead(2026)).toBeHidden();
  expect((await lead(2024).boundingBox())!.x).toBeCloseTo(right.x, 0);
  await page.setViewportSize({ width: 1280, height: 800 });
  const lastSmall = page.getByRole('link', { name: /^Year 2024 album 2/ });
  await expect
    .poll(async () => {
      const small = (await lastSmall.boundingBox())!;
      return (await lead(2024).boundingBox())!.x - small.x - small.width;
    })
    .toBeCloseTo(12, 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect
    .poll(async () => (await lead(2024).boundingBox())!.width)
    .toBeCloseTo(320 - 2 * left.x, 0);
});

test('a new feature takes over a manually selected slide without moving grid cards', async ({
  page,
}) => {
  await mockApi(page);
  const albums = [1, 2, 3].map((id) => ({
    ...albumDefaults,
    albumId: `album00${id}`,
    title: `Trip ${id}`,
    featured: id !== 3,
    coverId: null,
    cover: null,
    pinned: false,
    createdAt: date,
    photosCount: 0,
  }));
  await page.route('**/api/v1/albums?**', (route) => {
    const scope = new URL(route.request().url()).searchParams.get('scope');
    if (scope === 'pinned') return route.fallback();
    const items = scope === 'featured' ? albums.filter((item) => item.featured).reverse() : albums;
    return route.fulfill({
      json: { total: items.length, skip: 0, take: 10, groups: [{ title: '2026', albums: items }] },
    });
  });
  await page.route('**/api/v1/albums/album003', (route) => {
    const { albumId, title, pinned, coverId } = albums[2];
    albums[2].featured = route.request().postDataJSON().featured;
    return route.fulfill({
      json: { ...albumDefaults, albumId, title, pinned, coverId, featured: albums[2].featured },
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/albums');
  const slide = page.getByRole('region', { name: '相册大封面' }).getByRole('link');
  await expect(slide).toHaveAttribute('href', '/albums/album002');
  await slide.press('ArrowRight');
  await expect(slide).toHaveAttribute('href', '/albums/album001');
  const cards = page.getByRole('link', { name: /^Trip / });
  await cards.last().hover();
  await page.getByRole('button', { name: '更多操作', exact: true }).last().click();
  await page.getByRole('menuitem', { name: '设为精选' }).click();
  await expect(slide).toHaveAttribute('href', '/albums/album003');
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await expect(cards).toHaveText([/^Trip 1/, /^Trip 2/, /^Trip 3/]);
  await slide.press('ArrowRight');
  await expect(slide).toHaveAttribute('href', '/albums/album002');
});

test('one manual showcase switches albums without moving any normal cards', async ({ page }) => {
  await mockApi(page);
  const albums = [0, 3, 2, 1, 4, 5].map((id, i) => ({
    albumId: `album00${id}`,
    title: `Travel ${i}`,
    coverId: null,
    cover: null,
    pinned: false,
    featured: i >= 1 && i <= 3,
    createdAt: date,
    photosCount: 0,
    startDate: '2020-02-01',
    endDate: '2020-02-09',
  }));
  await page.route('**/api/v1/albums?**groupBy=year**', (route) => {
    const items =
      new URL(route.request().url()).searchParams.get('scope') === 'featured'
        ? albums.filter((item) => item.featured)
        : albums;
    return route.fulfill({
      json: {
        total: items.length,
        skip: 0,
        take: 10,
        groups: [{ title: '2020', albums: items }],
      },
    });
  });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/albums');
  const link = (i: number) => page.getByRole('link', { name: new RegExp(`^Travel ${i} `) });
  await expect(page.getByRole('link', { name: /精选相册/ })).toHaveCount(3);
  const showcase = page.getByRole('region', { name: '相册大封面' });
  const current = showcase.getByRole('link');
  await expect(current).toHaveAttribute('href', '/albums/album003');
  await expect(page.getByRole('link', { name: /^Travel / })).toHaveCount(6);
  const initial = await link(1).boundingBox();
  const next = showcase.getByRole('button', { name: '下一个相册' });
  await expect(next).toHaveCSS('opacity', '0');
  await showcase.hover();
  await expect(next).toHaveCSS('opacity', '1');
  const motion = await next.evaluate(async (button) => {
    const frame = button.closest('[data-slot="album-showcase"]')!;
    const bounds = frame.getBoundingClientRect();
    const offsets: number[] = [];
    for (let turn = 0; turn < 3; turn++) {
      (button as HTMLButtonElement).click();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const active = frame.querySelector('[data-slot="album-slide"]:not([inert])')!;
      offsets.push((active.getBoundingClientRect().left - bounds.left) / bounds.width);
    }
    return offsets;
  });
  expect(motion.every((offset) => offset > 0)).toBe(true);
  await expect(showcase.locator('[data-slot="album-slide"]')).toHaveCount(1);
  await expect(current).toHaveAttribute('href', '/albums/album003');
  await next.click();
  await expect(current).toHaveAttribute('href', '/albums/album002');
  await current.press('ArrowLeft');
  await expect(current).toHaveAttribute('href', '/albums/album003');
  await showcase.getByRole('button', { name: '展示「Travel 3」' }).click();
  await expect(current).toHaveAttribute('href', '/albums/album001');
  expect(await link(1).boundingBox()).toEqual(initial);
  await current.press('ArrowRight');
  await expect(current).toHaveAttribute('href', '/albums/album003');
  await current.press('ArrowLeft');
  await expect(current).toHaveAttribute('href', '/albums/album001');
  await current.click();
  await expect(page).toHaveURL(/\/albums\/album001$/);
  await page.goBack();
  await expect(current).toHaveAttribute('href', '/albums/album001');
  await expect(current).toBeFocused();
});

touchTest(
  'ungrouped showcase swipes through featured albums beyond the loaded page',
  async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 375, height: 620 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() =>
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { albumGroupBy: 'none' }, version: 0 }),
      ),
    );
    const albums = Array.from({ length: 16 }, (_, index) => ({
      ...albumDefaults,
      albumId: `album${String(index).padStart(3, '0')}`,
      title: `Test ${index}`,
      featured: index >= 10,
      coverId: null,
      cover: null,
      pinned: false,
      createdAt: date,
      photosCount: 0,
    }));
    await page.route('**/api/v1/albums?**', (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get('scope') === 'pinned') return route.fallback();
      const items =
        params.get('scope') === 'featured' ? albums.filter((item) => item.featured) : albums;
      const skip = Number(params.get('skip'));
      const take = Number(params.get('take'));
      return route.fulfill({
        json: {
          skip,
          take,
          total: items.length,
          groups: [{ title: '', albums: items.slice(skip, skip + take) }],
        },
      });
    });
    await page.goto('/albums');
    const showcase = page.getByRole('region', { name: '相册大封面' });
    await expect(showcase.getByText('1 / 6', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Test / })).toHaveCount(10);
    const current = showcase.getByRole('link');
    await expect(current).toHaveAttribute('href', '/albums/album010');
    await current.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 165,
      clientY: 100,
    });
    await current.dispatchEvent('pointerup', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: 40,
      clientY: 104,
    });
    await current.dispatchEvent('click', { detail: 1, cancelable: true });
    await expect(current).toHaveAttribute('href', '/albums/album011');
    await expect(showcase.getByText('2 / 6', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/albums$/);
  },
);

test('album editor keeps keyboard focus rings inside the scrolling panel', async ({
  page,
  browserName,
}) => {
  await mockApi(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/albums');
  await page.getByRole('button', { name: '新建相册', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const title = dialog.getByLabel('相册名称');
  await title.fill('Weekend trip');
  const tab = tabKey(browserName);
  for (const control of [
    title,
    dialog.getByRole('button', { name: /^日期范围/ }),
    dialog.getByRole('button', { name: '取消', exact: true }),
    dialog.getByRole('button', { name: '保存', exact: true }),
  ]) {
    if (control !== title) await page.keyboard.press(tab);
    await expect(control).toBeFocused();
    const clearance = await control.evaluate((element) => {
      const body = element.closest('[data-slot="toolbar-panel-body"]')!;
      const bounds = body.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return Math.min(
        box.left - bounds.left,
        bounds.right - box.right,
        box.top - bounds.top,
        bounds.bottom - box.bottom,
      );
    });
    expect(clearance).toBeGreaterThanOrEqual(3);
  }
});

test('album editor preserves duplicate drafts, validates ranges and fills capture dates on request', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto('/albums');
  await page.getByRole('button', { name: '新建相册' }).click();
  const dialog = page.getByRole('dialog');
  const save = dialog.getByRole('button', { name: '保存', exact: true });
  const start = dialog.getByLabel('开始日期', { exact: true });
  const end = dialog.getByLabel('结束日期', { exact: true });
  const dates = dialog.getByRole('button', { name: /^日期范围（选填）/ });
  await expect(dialog).toHaveAccessibleDescription('');
  const checkDates = async () => {
    await dates.click();
    await expect(start).toBeVisible();
    await expect(dates.locator('svg')).toHaveCSS('transition-duration', '0.2s');
    await expect(dialog.locator('[data-slot="collapsible-content"]')).toHaveCSS(
      'animation-duration',
      '0.2s',
    );
    await expect
      .poll(() =>
        dates.evaluate((trigger) => {
          const content = document.getElementById(trigger.getAttribute('aria-controls')!)!;
          const header = trigger.getBoundingClientRect();
          const title = trigger.querySelector('span')!.getBoundingClientRect();
          const hint = content.querySelector('p')!.getBoundingClientRect();
          return (
            Math.abs(hint.left - title.left) < 1 &&
            Math.abs(hint.top - header.bottom - 12) < 1 &&
            Array.from(content.querySelectorAll('p, input, button, fieldset')).every((item) => {
              const bounds = item.getBoundingClientRect();
              return bounds.left >= title.left - 1 && bounds.right <= header.right - 11;
            })
          );
        }),
      )
      .toBe(true);
  };
  await expect(dates).toHaveAttribute('aria-expanded', 'false');
  await expect(start).toBeHidden();
  await expect(end).toBeHidden();
  await dialog.getByLabel('相册名称').fill(' Weekend ');
  await checkDates();
  await end.fill('2020-05-01');
  await expect(start).toHaveAccessibleDescription(/请填写开始日期/);
  await expect(end).toHaveAttribute('aria-invalid', 'false');
  await start.fill('0999-01-01');
  await expect(start).toHaveAccessibleDescription(/1000 年至 9999 年/);
  await expect(save).toBeDisabled();
  await start.fill('2020-05-04');
  await expect(start).toHaveAttribute('aria-invalid', 'false');
  await expect(end).toHaveAccessibleDescription(/结束日期不能早于开始日期/);
  await expect(save).toBeDisabled();
  await dates.click();
  await expect(dialog.getByRole('alert')).toContainText('结束日期不能早于开始日期');
  await dates.press('Enter');
  await end.fill('2020-05-06');
  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('已存在');
  await expect(dialog.getByLabel('相册名称')).toBeFocused();
  await dialog.getByLabel('相册名称').fill('Weekend');
  await expect(save).toBeDisabled();
  await expect(start).toHaveValue('2020-05-04');
  await dialog.getByRole('button', { name: '取消' }).click();
  const more = page.getByRole('button', { name: '更多操作' });
  await page.getByRole('link', { name: /Weekend/ }).hover();
  await more.click();
  await page.getByRole('menuitem', { name: '设为精选' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Weekend.*精选相册/ })).toBeVisible();
  await more.click();
  await page.getByRole('menuitem', { name: '编辑相册' }).click();
  const fill = dialog.getByRole('button', { name: '按照片拍摄日期填写' });
  await expect(fill).toBeHidden();
  await checkDates();
  await expect(fill).toHaveAttribute('data-variant', 'ghost');
  await fill.click();
  await expect(start).toHaveValue('2018-12-30');
  await expect(end).toHaveValue('2019-01-01');
  await dates.click();
  await expect(dates).toContainText(/2018.*2019/);
  await expect(start).toBeHidden();
  const update = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/albums/album001'),
  );
  await save.click();
  expect((await update).postDataJSON()).toEqual({
    title: 'Weekend',
    startDate: '2018-12-30',
    endDate: '2019-01-01',
  });
  await expect(dialog).toHaveCount(0);
  await page.getByRole('link', { name: /Weekend/ }).click();
  await expect(page.locator('h1 + p')).toContainText('2018');
  await expect(page.locator('h1 + p')).toContainText('2019');
  await more.click();
  await page.getByRole('menuitem', { name: '编辑相册' }).click();
  await expect(dates).toHaveAttribute('aria-expanded', 'false');
  await expect(dates).toContainText(/2018.*2019/);
  await dates.click();
  await expect(start).toHaveValue('2018-12-30');
  await expect(end).toHaveValue('2019-01-01');
});

test('remembers album grouping across reloads in both directions', async ({ page }) => {
  await mockApi(page);
  await page.goto('/albums');
  const grouping = page.getByRole('combobox', { name: '相册分组' });
  const year = page.getByRole('heading', { name: '2026', exact: true });
  await expect(year).toBeVisible();
  await grouping.click();
  await page.getByRole('option', { name: '不分组' }).click();
  await expect(year).toHaveCount(0);
  await page.reload();
  await expect(grouping).toHaveText('不分组');
  await expect(page.getByRole('link', { name: /Weekend/ })).toBeVisible();
  await expect(year).toHaveCount(0);
  await grouping.click();
  await page.getByRole('option', { name: '年', exact: true }).click();
  await expect(year).toBeVisible();
  await page.reload();
  await expect(year).toBeVisible();
});

test('paginates albums using the response total and merges boundary groups', async ({ page }) => {
  await mockApi(page);
  const createAlbums = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      albumId: `a${String(index + 1).padStart(7, '0')}`,
      ...albumDefaults,
      title: `Album ${String(index + 1).padStart(3, '0')}`,
      coverId: null,
      pinned: false,
      createdAt: date,
      photosCount: 0,
      cover: null,
    }));
  let albums = createAlbums(0);
  await page.route('**/api/v1/albums?**', (route) => {
    const url = new URL(route.request().url());
    const skip = Number(url.searchParams.get('skip'));
    const take = Number(url.searchParams.get('take'));
    if (url.searchParams.has('scope'))
      return route.fulfill({ json: { total: 0, skip, take, groups: [] } });
    if (!albums.length) albums = createAlbums(take + 1);
    return route.fulfill({
      json: {
        total: albums.length,
        skip,
        take,
        groups: [{ title: '2026', albums: albums.slice(skip, skip + take) }],
      },
    });
  });
  await page.goto('/albums');
  const links = page.getByRole('link', { name: /^Album \d{3} 0 张照片$/ });
  await expect(links.first()).toBeVisible();
  await expect(page.getByRole('combobox', { name: '相册分组' })).toBeEnabled();
  for (const [width, columns] of [
    [320, 2],
    [375, 3],
    [1280, 7],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    const cards = await links.evaluateAll((items) =>
      items.map((item) => {
        const { top, bottom, left, right, width, height } = item.getBoundingClientRect();
        const cover = item.firstElementChild!.getBoundingClientRect();
        return {
          top,
          bottom,
          left,
          right,
          width,
          height,
          coverWidth: cover.width,
          coverHeight: cover.height,
        };
      }),
    );
    const lead = await page.locator('[data-slot="album-showcase"]').evaluate((element) => {
      const { top, bottom, right, width, height } = element.getBoundingClientRect();
      return { top, bottom, right, width, height };
    });
    const [small] = cards;
    expect(cards.filter((card) => card.top === lead.top)).toHaveLength(columns - 2);
    expect(lead.width).toBeCloseTo(2 * small.width + 12, 0);
    expect(small.coverHeight).toBeCloseTo(small.coverWidth, 0);
    if (columns === 2) {
      expect(small.top - lead.bottom).toBeCloseTo(12, 0);
      expect(lead.height).toBeLessThan(lead.width);
    } else {
      expect(small.left - lead.right).toBeCloseTo(12, 0);
      expect(lead.height).toBeCloseTo(2 * small.height + 12, 0);
      expect(cards[columns - 2].bottom).toBeCloseTo(lead.bottom, 0);
      expect(cards[columns - 2].top - small.bottom).toBeCloseTo(12, 0);
    }
  }
  await links.last().scrollIntoViewIfNeeded();
  await expect(links).toHaveCount(albums.length);
  await expect(page.getByRole('heading', { name: '2026', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: `2026 ${albums.length} 个相册` })).toBeVisible();
  await expect(page.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);

  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  const choices = picker.getByRole('button', { name: /^Album \d{3}/ });
  await expect(choices.first()).toBeVisible();
  const create = picker.getByRole('button', { name: '新建相册', exact: true });
  for (const [width, height, columns] of [
    [1280, 800, 3],
    [375, 720, 3],
    [320, 400, 2],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(picker).toHaveCSS('width', `${Math.min(width - 24, 480)}px`);
    await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
    await expect
      .poll(() =>
        picker.evaluate((dialog) => {
          const items = Array.from(dialog.querySelectorAll('button[title^="Album "]'));
          return items.filter(
            (item) => item.getBoundingClientRect().top === items[0].getBoundingClientRect().top,
          ).length;
        }),
      )
      .toBe(columns);
    await expect(create).toBeInViewport();
    await expect(choices.first()).toBeInViewport();
    const first = (await choices.first().boundingBox())!;
    const second = (await choices.nth(1).boundingBox())!;
    expect(second.x - first.x - first.width).toBeCloseTo(12, 0);
  }
  const createTop = (await create.boundingBox())!.y;
  await choices.last().scrollIntoViewIfNeeded();
  await expect(choices).toHaveCount(albums.length);
  await expect(picker.locator('[data-slot="infinite-scroll"]')).toHaveCount(0);
  await expect(create).toBeInViewport();
  expect((await create.boundingBox())!.y).toBeCloseTo(createTop, 0);
});

test('keeps album selection actions in the toolbar without shifting its background when scrolled', async ({
  page,
}) => {
  await mockApi(page, 60);
  await page.goto('/albums/album001');
  await loadAllPhotoPages(page, 60);
  await page.evaluate(() => window.scrollTo(0, 600));
  const visibleIds = await page.locator('[data-photo-id]').evaluateAll((tiles) =>
    tiles
      .filter((tile) => {
        const box = tile.getBoundingClientRect();
        return box.top > 80 && box.bottom < window.innerHeight;
      })
      .map((tile) => tile.getAttribute('data-photo-id')!),
  );
  expect(visibleIds.length).toBeGreaterThanOrEqual(2);
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const cover = toolbar.getByRole('button', { name: '设为封面', exact: true });
  const initialScroll = await page.evaluate(() => window.scrollY);
  for (const selecting of [true, false]) {
    const samples = page.evaluate(async () => {
      const frames: { offsetY: number; scrollY: number }[] = [];
      const start = performance.now();
      while (performance.now() - start < 800) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const toolbar = document.querySelector('[data-slot="action-toolbar"]')!;
        const surface = toolbar.querySelector('[data-slot="toolbar-surface"]')!;
        frames.push({
          offsetY: surface.getBoundingClientRect().y - toolbar.getBoundingClientRect().y,
          scrollY: window.scrollY,
        });
      }
      return frames;
    });
    if (selecting) {
      await page.getByRole('button', { name: `选择 ${visibleIds[0]}`, exact: true }).click();
    } else {
      await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
    }
    const frames = await samples;
    expect(frames.length).toBeGreaterThan(5);
    expect(frames.filter((frame) => Math.abs(frame.offsetY - 1) > 1)).toEqual([]);
    expect(frames.filter((frame) => Math.abs(frame.scrollY - initialScroll) > 1)).toEqual([]);
    if (selecting) {
      await expect(cover).toBeVisible();
      await expect(page.getByRole('button', { name: '设为封面', exact: true })).toHaveCount(1);
      await cover.hover();
      await expect(page.getByRole('tooltip', { name: '设为封面', exact: true })).toBeVisible();
      await page.getByRole('button', { name: `选择 ${visibleIds[1]}`, exact: true }).click();
      await expect(cover).toHaveCount(0);
      await page.getByRole('button', { name: `选择 ${visibleIds[1]}`, exact: true }).click();
      await expect(cover).toBeVisible();
    }
  }
});

test('keeps album selection actions reachable at 320px and disables cover while saving', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockApi(page);
  let releaseCover: (() => void) | undefined;
  const coverResponse = new Promise<void>((resolve) => {
    releaseCover = resolve;
  });
  await page.route('**/albums/album001/cover', async (route) => {
    await coverResponse;
    await route.fallback();
  });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  const toolbar = page.locator('[data-slot="action-toolbar"]');
  const more = toolbar.getByRole('button', { name: '更多操作', exact: true });
  const bounds = (await toolbar.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(
    (await page.getByRole('link', { name: '返回', exact: true }).boundingBox())!.x,
  ).toBeGreaterThanOrEqual(0);
  await expect(toolbar.getByRole('button', { name: '移出相册' })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: '加入相册' })).toHaveCount(0);
  for (const label of ['加入相册', '移入回收站']) {
    await more.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: label, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: label, exact: true });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(more).toBeFocused();
  }
  await more.click();
  await page.getByRole('menuitem', { name: '选择已加载照片', exact: true }).click();
  await expect(toolbar.getByText('已选择：2', { exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCount(0);
  await more.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: '设为封面', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await toolbar.getByRole('button', { name: '取消选择', exact: true }).click();
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  try {
    await more.click();
    const saving = page.waitForRequest(
      (request) => request.method() === 'PUT' && request.url().endsWith('/albums/album001/cover'),
    );
    await page.getByRole('menuitem', { name: '设为封面', exact: true }).click();
    expect((await saving).postDataJSON()).toEqual({ photoId: 'p0000001' });
    await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCount(0);
    await more.click();
    await expect(page.getByRole('menuitem', { name: '设为封面', exact: true })).toBeDisabled();
  } finally {
    releaseCover?.();
  }
  const saved = page.locator('[data-sonner-toast]').filter({ hasText: '已设为相册封面' });
  await expect(saved).toBeVisible();
  const dock = (await page.locator('[data-slot="shell-dock"]').boundingBox())!;
  await expect
    .poll(async () => {
      const toast = (await saved.boundingBox())!;
      return (
        Math.abs(toast.x + toast.width / 2 - (dock.x + dock.width / 2)) < 1 &&
        Math.abs(dock.y - toast.y - toast.height - 12) < 1 &&
        toast.width < 250 &&
        toast.height >= 44 &&
        toast.height <= 48
      );
    })
    .toBe(true);
  await expect(saved.getByRole('button')).toHaveCount(0);
  await page.keyboard.press('Alt+t');
  await page.keyboard.press('Escape');
  await expect(saved).toHaveCount(0);
  await expect(toolbar.getByText(/^已选择/)).toHaveCount(0);
  await expect(toolbar.getByRole('button', { name: '照片布局', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await toolbar.getByRole('button', { name: '移出相册', exact: true }).click();
  const removed = page.waitForRequest(
    (request) => request.method() === 'DELETE' && request.url().endsWith('/albums/album001/photos'),
  );
  const confirmation = page.getByRole('dialog', { name: '移出相册', exact: true });
  await confirmation.getByRole('button', { name: '移出相册', exact: true }).click();
  expect((await removed).postDataJSON()).toEqual({ photoIds: ['p0000001'] });
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await expect(toolbar.getByText(/^已选择/)).toHaveCount(0);
  const undo = page.waitForRequest(
    (request) => request.method() === 'PATCH' && request.url().endsWith('/albums/album001/photos'),
  );
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  expect((await undo).postDataJSON()).toEqual({ addPhotoIds: ['p0000001'], removePhotoIds: [] });
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
});

test('album details confirm pin and feature changes without a View action', async ({ page }) => {
  await mockApi(page);
  await page.goto('/albums/album001');
  await expect(page.locator('[data-photo-id]').first()).toBeVisible();
  const refetches: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/v1/albums/album001/photos')) refetches.push(pathname);
  });
  for (const [action, message] of [
    ['置顶', '已置顶「Weekend」'],
    ['取消置顶', '已取消置顶「Weekend」'],
    ['设为精选', '已将「Weekend」设为精选'],
    ['取消精选', '已取消「Weekend」的精选'],
  ]) {
    await page.getByRole('button', { name: '更多操作', exact: true }).click();
    await page.getByRole('menuitem', { name: action, exact: true }).click();
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '查看', exact: true })).toHaveCount(0);
  }
  expect(refetches).toEqual([]);
});

test('creates an album and manages membership and covers', async ({ page }) => {
  await mockApi(page);
  await page.goto('/albums');
  await page.getByRole('button', { name: '新建相册', exact: true }).click();
  await page.getByLabel('相册名称', { exact: true }).fill('Trip');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(/\/albums\/album002$/);
  await expect(page.getByRole('heading', { name: 'Trip', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/albums$/);
  await page.getByRole('link', { name: /Weekend/ }).click();
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '设为封面', exact: true }).click();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '清除封面', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '移出相册', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '移出相册', exact: true }).click();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(1);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(2);
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Weekend/ })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page
    .locator('[data-sonner-toast]')
    .filter({ hasText: '已加入「Weekend」' })
    .getByRole('button', { name: '查看' })
    .click();
  await expect(page).toHaveURL(/\/albums\/album001$/);
  await page.goto('/albums/album002');
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '编辑相册', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveAttribute('data-morph-origin', 'toolbar');
  await page.getByLabel('相册名称', { exact: true }).fill('Journey');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Journey', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click();
  await expect(page.getByText('已置顶「Journey」')).toBeVisible();
  await expect(page.getByRole('button', { name: '查看', exact: true })).toHaveCount(0);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '取消置顶', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: '删除', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: '删除相册', exact: true }).click();
  await expect(page).toHaveURL(/\/albums$/);
  await expect(page.getByRole('heading', { name: 'Journey', exact: true })).toHaveCount(0);
});

for (const entry of ['selection', 'viewer']) {
  touchTest(
    `add to album from ${entry} keeps a single row stable on first open`,
    async ({ page }) => {
      await page.setViewportSize({ width: entry === 'selection' ? 390 : 320, height: 844 });
      await installMotionClock(page);
      await mockApi(page);
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/v1/albums?**', async (route) => {
        await pending;
        await route.fallback();
      });
      await page.goto('/photos');
      if (entry === 'selection') await enterTouchSelection(page);
      await page
        .getByRole('button', {
          name: entry === 'selection' ? '选择 p0000001' : '照片 p0000001',
          exact: true,
        })
        .tap();
      const add = page.getByRole('button', { name: '加入相册', exact: true });
      if (entry === 'viewer')
        await expect(page.locator('[data-viewer-image]')).toHaveAttribute('data-fitted', 'true');
      const picker = page.getByRole('dialog', { name: '加入相册' });
      const panel = picker.locator('[data-toolbar-panel]');
      const height = () => panel.evaluate((el) => el.getBoundingClientRect().height);
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
      try {
        await add.tap();
        await page.clock.runFor(entry === 'selection' ? 120 : 800);
        const reserved = await panel.evaluate((el: HTMLElement) => el.offsetHeight);
        const response = page.waitForResponse('**/api/v1/albums?**');
        release();
        await (await response).finished();
        await expect
          .poll(async () => {
            await page.clock.runFor(16);
            return picker.getByRole('button', { name: /Weekend/ }).count();
          })
          .toBe(1);
        const heights = [];
        for (let i = 0; i < 45; i++) {
          await page.clock.runFor(16);
          heights.push(await height());
        }
        await page.clock.runFor(800);
        const compact = await height();
        expect(Math.abs(reserved - compact)).toBeLessThanOrEqual(1);
        expect(Math.max(...heights)).toBeLessThanOrEqual(compact + 1);
        await page.keyboard.press('Escape');
        await page.clock.runFor(850);
        await add.tap();
        await page.clock.runFor(150);
        expect(await panel.evaluate((el: HTMLElement) => el.offsetHeight)).toBeCloseTo(compact, 0);
      } finally {
        release();
        await page.clock.resume();
      }
    },
  );
}

test('adding to an album blocks dismissal until failure and allows retry', async ({ page }) => {
  await mockApi(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/albums/album001/photos',
    async (route) => {
      await pending;
      await route.fulfill({ status: 400, json: { error: { code: 'BAD_REQUEST' } } });
    },
    { times: 1 },
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册' });
  const close = picker.getByRole('button', { name: '关闭' });
  const album = picker.getByRole('button', { name: /Weekend/ });
  try {
    await album.click();
    await expect(close).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.mouse.click(8, 300);
  } finally {
    release();
  }
  await expect(picker.getByRole('alert')).toContainText('请求无效');
  await expect(close).toBeEnabled();
  await album.click();
  await expect(picker).toHaveCount(0);
});

test('sets the album cover from the viewer and disables the current cover', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const more = page.getByRole('dialog').getByRole('button', { name: '更多操作', exact: true });
  await expect(more).toBeInViewport();
  await expect(
    page.locator('[data-slot="viewer-header"]').getByRole('button').last(),
  ).toHaveAccessibleName('更多操作');
  await more.click();
  const update = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/albums/album001/cover'),
  );
  await page.getByRole('menuitem', { name: '设为封面' }).click();
  expect((await update).postDataJSON()).toEqual({ photoId: 'p0000001' });
  await more.click();
  await expect(page.getByRole('menuitem', { name: '当前封面' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/photo=p0000002/);
  await more.click();
  await expect(page.getByRole('menuitem', { name: '设为封面' })).toBeEnabled();
});

test('creates an album in the same picker and adds selected photos immediately', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '选择 p0000002', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  const pickerId = await picker.evaluate((element) => element.id);
  const trigger = picker.getByRole('button', { name: '新建相册', exact: true });
  await trigger.click();
  const create = page.getByRole('dialog', { name: '新建相册', exact: true });
  await expect(create).toHaveId(pickerId);
  await create.getByLabel('相册名称').fill('Holidays');
  const add = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/albums/album002/photos'),
  );
  await create.getByRole('button', { name: '保存并加入', exact: true }).click();
  expect((await add).postDataJSON()).toEqual({ photoIds: ['p0000001', 'p0000002'] });
  await expect(page.getByText('已新建「Holidays」并加入照片', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/photos$/);
  await page.getByRole('button', { name: '查看', exact: true }).click();
  await expect(page).toHaveURL(/\/albums\/album002$/);
});

test('retries a failed add without creating the album twice', async ({ page }) => {
  await mockApi(page);
  await page.route(
    '**/api/v1/albums/album002/photos',
    (route) => route.fulfill({ status: 400, json: { error: { code: 'BAD_REQUEST' } } }),
    { times: 1 },
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '新建相册' }).click();
  await dialog.getByLabel('相册名称').fill('Holidays');
  await dialog.getByRole('button', { name: '保存并加入' }).click();
  await expect(dialog.getByRole('alert')).toContainText('请求无效');
  await expect(dialog.getByRole('button', { name: /Holidays/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
});

test('morphs album-list rename and delete dialogs from the shell', async ({ page }) => {
  await installMotionClock(page);
  await mockApi(page);
  await page.goto('/albums');
  const shell = page.locator('[data-slot="shell-bar"]');
  const content = page.locator('[data-slot="shell-content"]');
  const trigger = page.getByRole('button', { name: '更多操作', exact: true });

  const card = page.getByRole('link', { name: /Weekend/ });
  await page.mouse.move(0, 0);
  await expect(trigger).toHaveCSS('pointer-events', 'none');
  await card.focus();
  await expect(trigger).toHaveCSS('pointer-events', 'auto');
  await expect(trigger.locator('../..')).toHaveCSS('opacity', '1');
  await trigger.click();
  await page.mouse.move(0, 0);
  await expect(trigger.locator('../..')).toHaveCSS('opacity', '1');
  await page.getByRole('menuitem', { name: '编辑相册', exact: true }).click();
  const renameDialog = page.getByRole('dialog', { name: '编辑相册', exact: true });
  await expect(renameDialog).toHaveAttribute('data-morph-origin', 'shell');
  await expect(shell).toHaveAttribute('data-expanded', 'true');
  await expect(content).toHaveJSProperty('inert', true);
  await renameDialog.getByLabel('相册名称', { exact: true }).fill('Trip');
  await renameDialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(renameDialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  const source = page.locator('[data-slot="shell-surface"]');
  await expect(source).toHaveCSS('transform', 'none');
  const sourceHeight = (await source.boundingBox())!.height;
  await trigger.click();
  await page.getByRole('menuitem', { name: '删除', exact: true }).click();
  const deleteDialog = page.getByRole('dialog', { name: '删除相册', exact: true });
  await expect(deleteDialog).toHaveAccessibleDescription(
    '删除后，相册「Weekend」将无法恢复。相册中的照片仍会保留在图库中。',
  );
  await expect(deleteDialog).toHaveAttribute('data-morph-origin', 'shell');
  const panel = deleteDialog.locator('[data-shell-panel]');
  await expect(panel).toHaveCSS('transform', 'none');
  const panelHeight = (await panel.boundingBox())!.height;
  const closing = await sampleSurfaceMorph(
    page,
    () => deleteDialog.getByRole('button', { name: '删除相册', exact: true }).click(),
    {
      surfaceSelector: '[data-slot="shell-surface"]',
      panelSelector: '[data-shell-panel]',
      contentSelector: '[data-slot="shell-content"]',
    },
  );
  expect(
    closing.some(
      (frame) => frame.panelHeight > sourceHeight + 5 && frame.panelHeight < panelHeight - 5,
    ),
  ).toBe(true);
  await expect(page.getByRole('link', { name: /Weekend/ })).toHaveCount(0);
  await expect(shell).toHaveAttribute('data-expanded', 'false');
  await expect(content).toHaveJSProperty('inert', false);
});

test('a failed cover update keeps selection and replaces the error toast on success', async ({
  page,
}) => {
  await mockApi(page);
  await page.route(
    '**/albums/album001/cover',
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto('/albums/album001');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  const cover = page.getByRole('button', { name: '设为封面', exact: true });
  await cover.click();
  const toast = page.locator('[data-sonner-toast]');
  await expect(toast).toContainText('无法更新相册封面');
  await expect(toast).toContainText('服务暂时不可用');
  await cover.click();
  await expect(toast).toContainText('已设为相册封面');
  await expect(toast).not.toContainText('服务暂时不可用');
  await expect(cover).toHaveCount(0);
});

for (const [action, label, title] of [
  ['edit', '编辑相册', '编辑相册'],
  ['delete', '删除', '删除相册'],
] as const) {
  test(`album ${action} dialog follows its toolbar with filters open and closed`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 800 });
    await mockApi(page, 5);
    await page.goto('/albums/album001');
    const toolbar = page.locator('[data-slot="action-toolbar"]');
    const trigger = toolbar.getByRole('button', { name: '更多操作', exact: true });
    await expect(trigger).toBeVisible();
    const initial = (await toolbar.boundingBox())!;

    for (const filtersOpen of [true, false]) {
      await toolbar.getByRole('button', { name: '筛选照片', exact: true }).click();
      await expect
        .poll(async () => {
          const bounds = (await toolbar.boundingBox())!;
          return initial.x + initial.width - (bounds.x + bounds.width);
        })
        .toBeCloseTo(filtersOpen ? 320 : 0, 0);
      const bounds = (await toolbar.boundingBox())!;

      await trigger.click();
      await page.getByRole('menuitem', { name: label, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      await expect(dialog).toHaveAttribute('data-morph-origin', 'toolbar');
      await expect(dialog.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
      const panel = (await dialog.boundingBox())!;
      expect(Math.abs(panel.x + panel.width - (bounds.x + bounds.width))).toBeLessThan(1);
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toolbar).toHaveAttribute('data-expanded', 'false');
      await expect(trigger).toBeFocused();
    }
  });
}
