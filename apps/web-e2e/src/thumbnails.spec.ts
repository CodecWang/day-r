import { expect, test } from '@playwright/test';

import { singleDensityTest } from './support/fixtures';
import { albumDefaults, date, mockApi, photo, smallAvif } from './support/mock-api';

test('retries failed thumbnails without adding unsupported API query parameters', async ({
  page,
}) => {
  await mockApi(page);
  const first = photo(1);
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      json: {
        groups: [
          { title: '', photos: [{ ...first, thumbnails: first.thumbnails.slice(0, 1) }, photo(2)] },
        ],
        total: 2,
        skip: 0,
        take: 10,
      },
    }),
  );
  let attempts = 0;
  await page.route('**/api/v1/photos/p0000001/thumbnails?type=md*', async (route) => {
    expect([...new URL(route.request().url()).searchParams.keys()]).toEqual(['type', 'v']);
    attempts += 1;
    if (attempts === 1) return route.fulfill({ status: 404 });
    return route.fallback();
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '重试', exact: true }).click();
  const image = page.getByRole('img', { name: '照片 p0000001', exact: true });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
  expect(attempts).toBe(2);
});

singleDensityTest(
  'upgrades available AVIF tiers without blanking or downgrading on resize',
  async ({ page }) => {
    await mockApi(page, 1);
    const thumbnails = [320, 640, 1280, 2560].map((width, index) => ({
      type: ['sm', 'md', 'lg', 'xl'][index],
      width,
      height: Math.round(width / 1.5),
      size: width,
      format: 'avif',
      version: String(index + 1).repeat(16),
    }));
    const item = { ...photo(1), thumbnails };
    await page.route('**/api/v1/photos?**', (route) =>
      route.fulfill({
        json: { groups: [{ title: '', photos: [item] }], total: 1, skip: 0, take: 10 },
      }),
    );
    const requested: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/photos/p0000001/thumbnails?**', async (route) => {
      const type = new URL(route.request().url()).searchParams.get('type');
      const thumbnail = thumbnails.find((candidate) => candidate.type === type)!;
      requested.push(type!);
      if (type === 'lg') await gate;
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${thumbnail.width}" height="${thumbnail.height}"><rect width="100%" height="100%" fill="green"/></svg>`,
      });
    });
    try {
      await page.goto('/photos');
      const tile = page.locator('[data-photo-id="p0000001"]');
      const image = tile.locator('img');
      await expect(image).toBeVisible();
      const initial = await image.getAttribute('src');
      await image.evaluate((element) => {
        element.dataset['instance'] = 'retained';
      });
      await tile.evaluate((element) => {
        element.style.width = '900px';
        element.style.height = '900px';
      });
      await expect.poll(() => requested.includes('lg')).toBe(true);
      await expect(image).toHaveAttribute('src', initial!);
      await expect(tile.locator('canvas')).toHaveCount(0);
      release();
      await expect(image).toHaveAttribute('src', /type=lg&v=/);
      await expect(image).toHaveAttribute('data-instance', 'retained');
      await tile.evaluate((element) => {
        element.style.width = '100px';
        element.style.height = '100px';
      });
      await expect.poll(() => tile.evaluate((element) => element.clientWidth)).toBe(100);
      await expect(image).toHaveAttribute('src', /type=lg&v=/);
      await page.setViewportSize({ width: 1800, height: 1200 });
      await tile.getByRole('button', { name: /^照片 p/ }).click();
      await expect(page.getByRole('dialog').locator('img[src*="type=xl"]')).toBeVisible();
      expect(requested).toContain('xl');
    } finally {
      release();
    }
  },
);

test('shares the sole small preview between list and fullscreen without an original request', async ({
  page,
}) => {
  await mockApi(page, 1);
  const item = {
    ...photo(1),
    thumbnails: [
      {
        type: 'sm',
        width: 180,
        height: 120,
        size: smallAvif.length,
        format: 'avif',
        version: '1111111111111111',
      },
    ],
  };
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      json: { groups: [{ title: '', photos: [item] }], total: 1, skip: 0, take: 10 },
    }),
  );
  await page.route('**/photos/p0000001/thumbnails?**', (route) =>
    route.fulfill({ contentType: 'image/avif', body: smallAvif }),
  );
  const imageRequests: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'image') imageRequests.push(request.url());
  });
  await page.goto('/photos');
  const tile = page.locator('[data-photo-id="p0000001"]');
  await expect(tile.locator('img')).toBeVisible();
  await expect
    .poll(() => tile.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(180);
  await tile.getByRole('button', { name: /^照片 p/ }).click();
  await expect(page.getByRole('dialog').locator('[data-viewer-image]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  expect(imageRequests.length).toBeGreaterThan(0);
  expect(imageRequests.every((url) => url.includes('/thumbnails?type=sm&v='))).toBe(true);
});

test('loads album cover candidates without an extra photo-details request', async ({ page }) => {
  await mockApi(page);
  const cover = {
    ...photo(1),
    thumbnails: [
      {
        type: 'sm',
        width: 180,
        height: 120,
        size: smallAvif.length,
        format: 'avif',
        version: '1111111111111111',
      },
    ],
  };
  const albumList = (url: URL) =>
    url.pathname === '/api/v1/albums' && !url.searchParams.has('scope');
  await page.route(albumList, (route) =>
    route.fulfill({
      json: {
        groups: [
          {
            title: '',
            albums: [
              {
                albumId: 'album001',
                title: 'Preview album',
                ...albumDefaults,
                coverId: cover.photoId,
                cover,
                pinned: false,
                createdAt: date,
                photosCount: 1,
              },
            ],
          },
        ],
        total: 1,
        skip: 0,
        take: 10,
      },
    }),
  );
  await page.route('**/photos/p0000001/thumbnails?**', (route) =>
    route.fulfill({ contentType: 'image/avif', body: smallAvif }),
  );
  const details: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/photos/p0000001') details.push(request.url());
  });
  await page.goto('/albums');
  const image = page.getByRole('img', { name: '照片 p0000001', exact: true });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(180);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '加入相册', exact: true }).click();
  const picker = page.getByRole('dialog', { name: '加入相册', exact: true });
  await expect(picker.getByRole('button', { name: 'Preview album 1 张照片' })).toBeVisible();
  const preview = picker.getByRole('img', { name: '照片 p0000001' });
  await expect(preview).toBeVisible();
  await expect(picker.locator('[data-toolbar-panel]')).toHaveCSS('transform', 'none');
  const bounds = (await preview.boundingBox())!;
  expect(bounds.width).toBeCloseTo(bounds.height, 0);
  expect(details).toEqual([]);
});
