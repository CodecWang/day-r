import { expect, test } from '@playwright/test';

import { singleDensityTest } from './support/fixtures';
import { albumDefaults, date, mockApi, photo, smallAvif } from './support/mock-api';

// Two alternating black and white frames, 150 ms each.
const gif = Buffer.from(
  'R0lGODlhCAAIAIAAAExpcQAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQFDwAAACwAAAAACAAIAAACB4yPqcvtXQAAIfkEBQ8AAAAsAAAAAAgACACATGlx////AgeMj6nL7V0AADs=',
  'base64',
);
const webp = Buffer.from(
  'UklGRoQAAABXRUJQVlA4WAoAAAACAAAABwAABwAAQU5JTQYAAAD/////AABBTk1GJgAAAAAAAAAAAAcAAAcAAJYAAAJWUDhMDgAAAC8HwAEABxAR/Q9ERP8DQU5NRioAAAAAAAAAAAAHAAAHAACWAAAAVlA4TBEAAAAvB8ABAAfQ//73v/+BiOh/AAA=',
  'base64',
);
const animation = {
  type: 'an',
  format: 'webp',
  width: 8,
  height: 8,
  size: webp.length,
  version: '3333333333333333',
};

for (const [format, body, reducedMotion] of [
  ['gif', gif, 'no-preference'],
  ['webp', webp, 'reduce'],
] as const) {
  test(`plays ${format} only in the active viewer (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await mockApi(page);
    await page.route('**/api/v1/photos?**', (route) =>
      route.fulfill({
        json: {
          groups: [
            {
              title: '',
              photos: [
                photo(1),
                { ...photo(2, 1), animation: { ...animation, format, size: body.length } },
              ],
            },
          ],
          total: 2,
          skip: 0,
          take: 10,
        },
      }),
    );
    let requests = 0;
    await page.route('**/thumbnails?type=an*', (route) => {
      requests++;
      return route.fulfill({ contentType: `image/${format}`, body });
    });
    await page.goto('/photos');
    const tile = page.locator('[data-photo-id="p0000002"]');
    await expect(tile.getByText('动图')).toBeVisible();
    await expect(tile.locator('img')).toHaveAttribute('src', /type=(md|lg)/);
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog');
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toBeVisible();
    expect(requests).toBe(0);
    await page.keyboard.press('ArrowRight');
    const play = viewer.getByRole('button', { name: '播放动图', exact: true });
    if (reducedMotion === 'reduce') {
      await expect(play).toBeEnabled();
      expect(requests).toBe(0);
      await play.click();
    }
    const motion = viewer.locator('img[src*="type=an"]');
    await expect(motion).toHaveCSS('opacity', '1');
    await expect(motion).toHaveJSProperty('naturalWidth', 8);
    const bounds = (await motion.boundingBox())!;
    const sample = () =>
      page.screenshot({
        clip: {
          x: Math.floor(bounds.x + bounds.width / 2),
          y: Math.floor(bounds.y + bounds.height / 2),
          width: 4,
          height: 4,
        },
      });
    const first = await sample();
    await expect
      .poll(async () => (await sample()).equals(first), { intervals: [50, 100, 150] })
      .toBe(false);
    await viewer.getByRole('button', { name: '停止播放动图' }).click();
    await expect(motion).toHaveCount(0);
    await play.click();
    await expect(motion).toHaveCSS('opacity', '1');
    await page.keyboard.press('ArrowLeft');
    await expect(motion).toHaveCount(0);
  });
}

test('keeps a still preview while an animation fails and can retry playback', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockApi(page, 1);
  const item = { ...photo(1), animation };
  await page.route('**/api/v1/photos?**', (route) =>
    route.fulfill({
      json: { groups: [{ title: '', photos: [item] }], total: 1, skip: 0, take: 10 },
    }),
  );
  await page.route('**/thumbnails?type=an*', (route) =>
    route.fulfill({ contentType: 'image/webp', body: webp }),
  );
  await page.route('**/thumbnails?type=an*', (route) => route.fulfill({ status: 404 }), {
    times: 1,
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog');
  const retry = viewer.getByRole('button', { name: '重试', exact: true });
  await expect(retry).toBeVisible();
  await expect(viewer.getByRole('img', { name: '照片 p0000001' })).toHaveAttribute(
    'src',
    /type=(md|lg)/,
  );
  await retry.click();
  await expect(viewer.locator('img[src*="type=an"]')).toHaveCSS('opacity', '1');
});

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
    if (
      request.resourceType() === 'image' &&
      new URL(request.url()).pathname.startsWith('/api/v1/photos/')
    )
      imageRequests.push(request.url());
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
