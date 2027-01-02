import { expect, test, type Page } from '@playwright/test';

import { loadAllPhotoPages, tabKey } from './support/helpers';
import { mockApi, savedSource, smallAvif } from './support/mock-api';

test.use({ reducedMotion: 'reduce' });

async function dispatchFileDrag(
  page: Page,
  position: { x: number; y: number },
  type: 'dragenter' | 'dragover' | 'dragleave' | 'drop',
  file: { name: string; mimeType: string; base64: string },
) {
  return page.evaluate(
    (payload) => {
      const { x, y } = payload.position;
      const element = document.elementFromPoint(x, y);
      if (!element) throw new Error(`No drag target at ${x}, ${y}`);
      const binary = atob(payload.base64);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([bytes], payload.name, { type: payload.mimeType }));
      const event = new DragEvent(payload.type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        dataTransfer,
      });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    },
    { ...file, position, type },
  );
}

test('submits multipart uploads and follows completion', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/v1/photos/upload/preflight', (route) => {
    const { targetDir, names } = route.request().postDataJSON();
    expect(names).toEqual(['test.png']);
    return route.fulfill({ json: { conflicts: targetDir === '/photos' ? [0] : [] } });
  });
  await page.route('**/api/v1/content-sources', (route) =>
    route.fulfill({
      json: {
        sources: [
          savedSource('/photos', 1),
          savedSource('/family & friends', 2),
          { ...savedSource('/disabled', 3), enabled: false },
        ],
      },
    }),
  );
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: '照片 p0000001', exact: true })).toBeVisible();
  const uploadButton = page.getByRole('button', { name: '上传照片', exact: true });
  await expect(uploadButton).toBeEnabled();
  const cancelledChooser = page.waitForEvent('filechooser');
  await uploadButton.press('u');
  await (await cancelledChooser).setFiles([]);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await (
    await chooser
  ).setFiles({
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  const dialog = page.getByRole('dialog', { name: '上传照片', exact: true });
  await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
  await expect(dialog.getByText('上传 1 张照片', { exact: true }).first()).toBeVisible();
  const destination = dialog.getByRole('combobox', { name: '保存位置' });
  const submit = dialog.getByRole('button', { name: '上传 1 张照片' });
  await expect(destination).toHaveText('选择保存位置');
  await expect(submit).toBeDisabled();
  await destination.click();
  await expect(page.getByRole('option', { name: '/disabled' })).toHaveCount(0);
  await page.getByRole('option', { name: 'photos', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('发现 1 个重名文件。');
  await dialog.getByRole('button', { name: '查看重名文件' }).click();
  await expect(dialog.getByText('test.png')).toBeVisible();
  await expect(submit).toBeEnabled();
  await destination.click();
  await page.getByRole('option', { name: 'family & friends', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  const upload = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/photos/upload'),
  );
  await submit.click();
  const request = await upload;
  expect(request.headers()['content-type']).toContain('multipart/form-data; boundary=');
  const payload = request.postDataBuffer();
  if (!payload) throw new Error('Missing multipart upload body');
  const fields = await new Response(new Uint8Array(payload), {
    headers: { 'content-type': request.headers()['content-type'] },
  }).formData();
  expect(fields.get('targetDir')).toBe('/family & friends');
  expect(fields.getAll('files')).toHaveLength(1);
  expect(fields.has('albumIds')).toBe(false);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-slot="task-bar"]')).toBeVisible();
  await expect(page.getByRole('button', { name: /^照片 p/ })).toHaveCount(3);
  await expect(page.getByText(/上传照片 · task0001 · 已完成/)).toHaveCount(0);
  await page.goto('/settings/tasks');
  await expect(
    page.locator('[data-task-type="upload"]').getByText('新增 1 张', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await expect(page.getByRole('link', { name: /上传照片 · task0001 · 已完成/ })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await expect(page.getByRole('link', { name: /上传照片 · task0001 · 已完成/ })).toBeVisible();
  await expect(
    page.locator('[data-task-type="upload"]').getByText('100%', { exact: true }).first(),
  ).toBeVisible();
  await expect(page.locator('[data-slot="task-bar"]')).toHaveAttribute(
    'data-task-status',
    'completed',
  );
  await page.getByRole('link', { name: /上传照片 · task0001 · 已完成/ }).click();
  await expect(page).toHaveURL(/\/settings\/tasks\/task0001$/);
  await expect(page.getByRole('heading', { name: '任务详情' })).toBeVisible();
  await expect(page.getByText('创建时间', { exact: true })).toBeVisible();
  await expect(page.getByText('其中自动改名的文件')).toBeVisible();
  await expect(page.locator('[data-slot="task-bar"]')).toHaveCount(0);
});

test('upload selection opens the destination dialog and handles settings failures or missing sources', async ({
  page,
}) => {
  await mockApi(page, 0, undefined, []);
  let settingsFail = true;
  let uploads = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/photos/upload')) uploads++;
  });
  await page.route('**/api/v1/content-sources', async (route) => {
    if (settingsFail) {
      await route.fulfill({
        status: 503,
        json: { error: { code: 'UNAVAILABLE', message: 'Settings unavailable' } },
      });
    } else await route.fallback();
  });
  await page.goto('/photos');
  await expect(page.getByRole('heading', { name: '还没有照片', exact: true })).toBeVisible();
  await expect(page.getByText('上传照片或在「设置」中配置照片源后扫描。')).toBeVisible();
  await expect(page.locator('a[href="/settings/sources"]')).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传照片', exact: true }).last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await (await chooser).setFiles({ name: 'test.avif', mimeType: 'image/avif', buffer: smallAvif });
  const dialog = page.getByRole('dialog', { name: '上传照片', exact: true });
  await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
  await expect(dialog.getByText(/服务暂时不可用/)).toBeVisible();
  settingsFail = false;
  await dialog.getByRole('button', { name: '重试', exact: true }).click();
  await expect(dialog.getByText('请先添加或启用照片源，再上传照片。')).toBeVisible();
  await dialog.getByRole('link', { name: '源', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/sources$/);
  expect(uploads).toBe(0);
});

test('accepts HEIC drops when the browser supplies no media type', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  await dispatchFileDrag(page, { x: 8, y: 8 }, 'drop', {
    name: 'IMG_1234.HEIC',
    mimeType: '',
    base64: Buffer.from('ftypheic').toString('base64'),
  });
  await expect(page.getByRole('dialog', { name: '上传照片', exact: true })).toBeVisible();
});

test('rejects non-image file drops without opening an upload dialog', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: /^照片 p/ }).first()).toBeVisible();
  expect(
    await dispatchFileDrag(page, { x: 8, y: 8 }, 'drop', {
      name: 'notes.txt',
      mimeType: 'text/plain',
      base64: Buffer.from('not an image').toString('base64'),
    }),
  ).toBe(true);
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: '请仅拖入图片文件' });
  await expect(toast).toBeVisible();
  await dispatchFileDrag(page, { x: 8, y: 8 }, 'drop', {
    name: 'notes.txt',
    mimeType: 'text/plain',
    base64: Buffer.from('not an image').toString('base64'),
  });
  await expect(toast).toHaveCount(1);
  await toast.getByRole('button', { name: '关闭' }).click();
  await expect(toast).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('compact notifications skip hidden tab stops and preserve a covered drop warning', async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page);
  await page.route('**/api/v1/photos/p0000001/download', (route) => route.fulfill({ status: 503 }));
  await page.goto('/photos');
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await dispatchFileDrag(page, { x: 8, y: 8 }, 'drop', {
    name: 'notes.txt',
    mimeType: 'text/plain',
    base64: Buffer.from('text').toString('base64'),
  });
  const stack = page.locator('[data-sonner-toast]');
  await expect(stack).toHaveAttribute('data-type', 'warning');
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '下载', exact: true }).click();
  await page.mouse.move(1, 1);
  const front = page.locator('[data-sonner-toast][data-front="true"]');
  await expect(front).toHaveAttribute('data-type', 'error');
  const covered = stack.filter({ hasText: '请仅拖入图片文件' });
  await expect(covered).toBeHidden();
  const tab = tabKey(browserName);
  await page.keyboard.press('Alt+t');
  await expect(covered).toBeVisible();
  await page.keyboard.press(tab);
  await expect(front).toBeFocused();
  await page.keyboard.press(tab);
  await expect(front.getByRole('button', { name: '关闭' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(covered).toBeHidden();
  await page.keyboard.press(tab);
  await expect(page.locator('[data-visible="false"]:focus-within')).toHaveCount(0);
  await expect(front).toHaveAttribute('data-type', 'warning', { timeout: 10000 });
  await expect(front).toContainText('请仅拖入图片文件');
  const close = front.getByRole('button', { name: '关闭' });
  const box = (await close.boundingBox())!;
  const card = (await front.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(32);
  expect(box.height).toBeGreaterThanOrEqual(32);
  expect(box.x + box.width).toBeLessThan(card.x + card.width);
  expect(box.x).toBeGreaterThan(card.x + card.width / 2);
  await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
  await expect(stack).toHaveCount(0);
});

test('suppresses full-screen upload when a dialog or photo viewer is open', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  const file = { name: 'test.avif', mimeType: 'image/avif', base64: smallAvif.toString('base64') };
  const position = { x: 8, y: 8 };
  const uploadDialog = page.getByRole('dialog', { name: '上传照片', exact: true });
  const hint = page.getByText('松开鼠标以上传照片', { exact: true });
  const layout = page.getByRole('dialog', { name: '照片布局', exact: true });
  await page.getByRole('button', { name: '照片布局', exact: true }).click();
  await expect(layout).toBeVisible();
  for (const dialog of [layout, page.getByRole('dialog', { name: '照片信息', exact: true })]) {
    if (dialog !== layout)
      await page
        .getByRole('button', { name: /^照片 p/ })
        .first()
        .click();
    await expect(dialog).toBeVisible();
    await dispatchFileDrag(page, position, 'dragenter', file);
    await expect(hint).toHaveCount(0);
    expect(await dispatchFileDrag(page, position, 'drop', file)).toBe(true);
    await expect(uploadDialog).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

for (const appearance of [
  { theme: 'dark', material: 'solid', width: 1280, reducedMotion: 'no-preference', count: 60 },
  { theme: 'light', material: 'glass', width: 360, reducedMotion: 'reduce', count: 0 },
] as const) {
  test(`album upload keeps destination and album on retry: ${appearance.width}`, async ({
    page,
  }) => {
    const viewport = { width: appearance.width, height: 720 };
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: appearance.reducedMotion });
    await page.addInitScript(({ theme, material }) => {
      localStorage.setItem('theme', theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({ state: { material }, version: 0 }),
      );
    }, appearance);
    await mockApi(page, appearance.count);
    let fail = true;
    await page.route('**/api/v1/photos/upload', async (route) => {
      if (fail) {
        await route.fulfill({
          status: 400,
          json: { error: { code: 'BAD_REQUEST', message: 'Destination is not writable' } },
        });
      } else await route.fallback();
    });
    await page.goto('/albums/album001');
    if (appearance.count === 0) {
      await expect(page.getByRole('heading', { name: '还没有照片', exact: true })).toBeVisible();
    } else {
      await loadAllPhotoPages(page, appearance.count);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(viewport.height);
    }
    const gallery = page.locator('[data-slot="photo-gallery"]');
    const scrollY = await page.evaluate(() => window.scrollY);
    const position = { x: 8, y: viewport.height - 8 };
    const droppedFile = {
      name: 'test.avif',
      mimeType: 'image/avif',
      base64: smallAvif.toString('base64'),
    };
    const hint = page.getByRole('status').filter({ hasText: '松开鼠标以上传照片' });
    await dispatchFileDrag(page, position, 'dragenter', droppedFile);
    await expect(hint).toBeVisible();
    const viewportBounds = await page.evaluate(() => ({
      x: 0,
      y: 0,
      width: document.documentElement.clientWidth,
      height: document.documentElement.clientHeight,
    }));
    expect(await hint.boundingBox()).toEqual(viewportBounds);
    const label = await hint.getByText('松开鼠标以上传照片', { exact: true }).boundingBox();
    expect(label!.y + label!.height / 2).toBeCloseTo(viewport.height / 2, 0);
    await dispatchFileDrag(page, position, 'dragleave', droppedFile);
    await expect(hint).toHaveCount(0);
    expect(await dispatchFileDrag(page, { x: 8, y: 8 }, 'dragover', droppedFile)).toBe(true);
    await expect(hint).toBeVisible();
    expect(await dispatchFileDrag(page, position, 'drop', droppedFile)).toBe(true);
    await expect(hint).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: '上传照片', exact: true });
    await expect(dialog).toHaveAttribute('data-morph-origin', 'shell');
    const select = dialog.getByRole('combobox', { name: '保存位置' });
    await expect(select).toHaveText('photos');
    await dialog.getByRole('button', { name: '上传 1 张照片' }).click();
    await expect(dialog.getByText(/请求无效/)).toBeVisible();
    await expect(select).toHaveText('photos');
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    fail = false;
    const upload = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/photos/upload'),
    );
    await dialog.getByRole('button', { name: '上传 1 张照片' }).click();
    const request = await upload;
    const payload = request.postDataBuffer();
    if (!payload) throw new Error('Missing multipart upload body');
    const fields = await new Response(new Uint8Array(payload), {
      headers: { 'content-type': request.headers()['content-type'] },
    }).formData();
    expect(fields.get('targetDir')).toBe('/photos');
    expect(JSON.parse(String(fields.get('albumIds')))).toEqual(['album001']);
    expect(fields.getAll('files')).toHaveLength(1);
    await expect(dialog).toHaveCount(0);
    await expect(gallery).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });
}

test('rejects uploads exceeding the API file count before submission', async ({ page }) => {
  await mockApi(page);
  await page.goto('/photos');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await (
    await chooser
  ).setFiles(
    Array.from({ length: 11 }, (_, index) => ({
      name: `${index}.png`,
      mimeType: 'image/png',
      buffer: Buffer.from('image'),
    })),
  );
  const dialog = page.getByRole('dialog', { name: '上传照片', exact: true });
  await expect(dialog.getByRole('button', { name: '上传 11 张照片' })).toBeDisabled();
  await expect(page.getByRole('alert').filter({ hasText: '1-10' })).toBeVisible();
  await expect(page.getByText(/上传照片 · task0001/)).toHaveCount(0);
});
