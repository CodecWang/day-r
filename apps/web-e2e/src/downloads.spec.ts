import { expect, test, type Page, type Route } from '@playwright/test';

import { touchTest } from './support/fixtures';
import { mockApi } from './support/mock-api';

test.use({ timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' });

const downloadId = 'ab1552b7-f6c7-495d-9f1e-2c632f7c211a';
const file = `**/api/v1/downloads/${downloadId}/file`;
const prepared = {
  downloadId,
  filename: 'original.JPG',
  available: 1,
  unavailable: 1,
  totalBytes: 5,
  expiresAt: '2099-01-01T00:00:00.000Z',
};

async function downloadedName(page: Page) {
  // WebKit does not emit a download event for attachments supplied by route.fulfill.
  if (page.context().browser()?.browserType().name() === 'webkit') {
    const response = await page.waitForResponse(
      (res) => res.request().method() === 'GET' && /\/(download|file)$/.test(res.url()),
    );
    expect(response.status()).toBe(200);
    return response.headers()['content-disposition']?.match(/^attachment; filename="(.+)"$/)?.[1];
  }
  return (await page.waitForEvent('download')).suggestedFilename();
}

function attachment(route: Route, filename = prepared.filename) {
  return route.fulfill({
    headers: { 'Content-Disposition': `attachment; filename="${filename}"` },
    contentType: 'application/octet-stream',
    body: 'bytes',
  });
}

async function member(page: Page, role: 'EDITOR' | 'VIEWER') {
  await mockApi(page, 5);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'member', role, systemAdmin: false },
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      },
    }),
  );
}

test('viewer role can download the displayed original with Shift+D but not in help', async ({
  page,
}) => {
  await member(page, 'VIEWER');
  const requests: string[] = [];
  await page.route('**/api/v1/photos/*/download', (route) => {
    requests.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    return route.request().method() === 'HEAD' ? route.fulfill({ status: 200 }) : attachment(route);
  });
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const button = page.getByRole('button', { name: '下载原图' });
  await expect(button).toHaveAttribute('aria-keyshortcuts', 'Shift+D');
  await expect(button).toBeEnabled();
  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: '键盘快捷键' });
  await expect(help.getByText('Shift+D')).toBeVisible();
  await page.keyboard.press('Shift+D');
  await help.getByRole('button', { name: '关闭' }).click();
  await expect(help).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-viewer-image="p0000002"]')).toBeVisible();
  await expect(button).toBeEnabled();
  const event = downloadedName(page);
  await page.keyboard.press('Shift+D');
  expect(await event).toBe('original.JPG');
  expect(requests).toEqual([
    'HEAD /api/v1/photos/p0000002/download',
    'GET /api/v1/photos/p0000002/download',
  ]);
  await expect(button).toBeVisible();
  await expect(page).toHaveURL(/photo=p0000002/);
});

touchTest('narrow viewer retries failed downloads with shortcuts off', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { keyboardShortcuts: false }, version: 0 }),
    );
  });
  await member(page, 'VIEWER');
  let checks = 0;
  await page.route('**/api/v1/photos/p0000001/download', (route) =>
    route.request().method() === 'HEAD'
      ? route.fulfill({ status: ++checks === 1 ? 404 : 200 })
      : attachment(route),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).tap();
  const button = page.getByRole('button', { name: '下载原图' });
  await expect(button).not.toHaveAttribute('aria-keyshortcuts');
  await expect(button).toBeInViewport();
  await page.keyboard.press('Shift+D');
  await button.tap();
  await expect(page.getByText('没有可供下载的原图。')).toBeVisible();
  const event = downloadedName(page);
  await page.getByRole('button', { name: '重试' }).tap();
  expect(await event).toBe('original.JPG');
  await expect(button).toBeEnabled();
});

touchTest(
  'small album toolbar confirms partial availability and keeps selection',
  async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      localStorage.setItem('theme', 'dark');
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { language: 'en', material: 'solid' }, version: 0 }),
      );
    });
    await member(page, 'EDITOR');
    const files: string[] = [];
    await page.route(file, (route) => {
      files.push(route.request().method());
      return attachment(route);
    });
    await page.route('**/api/v1/downloads', (route) => route.fulfill({ json: prepared }));
    await page.goto('/albums/album001');
    const button = page.getByRole('button', { name: 'More actions', exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await button.tap();
    await page.getByRole('menuitem', { name: 'Select', exact: true }).tap();
    for (const id of ['p0000002', 'p0000001']) {
      await page.getByRole('button', { name: `Select ${id}`, exact: true }).tap();
    }
    const download = page.getByRole('menuitem', { name: 'Download', exact: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    const post = page.waitForRequest('**/api/v1/downloads');
    await button.tap();
    await expect(download).not.toHaveAttribute('aria-keyshortcuts');
    await download.tap();
    expect((await post).postDataJSON()).toEqual({
      albumId: 'album001',
      photoIds: ['p0000002', 'p0000001'],
      timestamp: expect.stringMatching(/^\d{8}-\d{6}$/),
    });
    const dialog = page.getByRole('dialog', { name: 'Download available photos' });
    await expect(dialog).toContainText('1 original is unavailable. 1 photo is available');
    await dialog.getByRole('button', { name: 'Cancel' }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    expect(files).toEqual([]);
    await page.keyboard.press('Enter');
    await download.tap();
    const event = downloadedName(page);
    await dialog.getByRole('button', { name: 'Download available photos' }).tap();
    expect(await event).toBe('original.JPG');
    expect(files).toEqual(['GET']);
    await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  },
);

test('search downloads one ZIP without a dialog or search text in the request', async ({
  page,
}) => {
  await member(page, 'VIEWER');
  const filename = 'DayR-Photos-20260801-091234.zip';
  await page.clock.setFixedTime(new Date('2026-08-01T01:12:34Z'));
  await page.route('**/api/v1/downloads', (route) =>
    route.fulfill({ json: { ...prepared, filename, available: 2, unavailable: 0 } }),
  );
  await page.route(file, (route) => attachment(route, filename));
  await page.goto('/search?q=img');
  for (const id of ['p0000001', 'p0000002']) {
    await page.getByRole('button', { name: `选择 ${id}` }).click();
  }
  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: '下载', exact: true })).toBeEnabled();
  const post = page.waitForRequest('**/api/v1/downloads');
  const event = downloadedName(page);
  await page.getByRole('menuitem', { name: '下载', exact: true }).click();
  expect((await post).postDataJSON()).toEqual({
    photoIds: ['p0000001', 'p0000002'],
    timestamp: '20260801-091234',
  });
  expect(await event).toBe(filename);
  await expect(page.getByText('已选择：2')).toBeVisible();
  await expect(page).toHaveURL(/search\?q=img/);
});

test('gallery keeps selection and scroll while checking originals and reporting limits', async ({
  page,
}) => {
  await mockApi(page, 40);
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001' }).click();
  const button = page.getByRole('button', { name: '更多操作', exact: true });
  const download = page.getByRole('menuitem', { name: '下载', exact: true });
  await expect(page.locator('[data-slot="toolbar-surface"]')).toHaveCSS('transform', 'none');
  await page.evaluate(() => window.scrollTo(0, 300));
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(0);
  const activate = async () => {
    await button.evaluate((element) => element.focus({ preventScroll: true }));
    await page.keyboard.press('Enter');
    await download.focus();
    await page.keyboard.press('Enter');
    await expect(download).toHaveCount(0);
  };
  const check = new Promise<Route>((resolve) => {
    void page.route('**/api/v1/photos/p0000001/download', (route) => resolve(route));
  });
  await activate();
  const head = await check;
  expect(head.request().method()).toBe('HEAD');
  await expect(button).toHaveAttribute('aria-busy', 'true');
  await head.fulfill({ status: 404 });
  await expect(page.getByText('没有可供下载的原图。')).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
  await page.route('**/api/v1/photos/p0000001/download', (route) =>
    route.request().method() === 'HEAD' ? route.fulfill({ status: 200 }) : attachment(route),
  );
  const event = downloadedName(page);
  await activate();
  expect(await event).toBe('original.JPG');
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
  await expect(page.getByText('已选择：1')).toBeVisible();
  await page.route('**/api/v1/downloads', (route) => route.fulfill({ status: 413 }));
  await page.getByRole('button', { name: '选择 p0000002' }).click();
  await activate();
  await expect(page.getByText(/请分批下载/)).toBeVisible();
  const notice = page.locator('[data-sonner-toast]');
  await expect(notice).toHaveAttribute('data-type', 'warning');
  await page.route('**/api/v1/downloads', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await activate();
  await expect(notice).toHaveAttribute('data-type', 'error');
  await expect(notice).toContainText('服务暂时不可用');
  await activate();
  await expect(notice).toHaveAttribute('data-type', 'warning');
  await expect(notice).not.toContainText('服务暂时不可用');
  await expect(button).toBeEnabled();
  await expect(page.getByText('已选择：2')).toBeVisible();
});
