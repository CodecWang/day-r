import { expect, test, type Route } from '@playwright/test';

import { expectCenteredIllustration } from './support/helpers';
import { mockApi } from './support/mock-api';

test('AI models: compact tabs and model switching fit long labels', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'dark');
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({ state: { language: 'en', material: 'solid' }, version: 0 }),
    );
  });
  await mockApi(page);
  await page.goto('/settings/people');
  const semantic = page.getByRole('tab', { name: 'Semantic understanding' });
  const background = () => semantic.evaluate((tab) => getComputedStyle(tab).backgroundColor);
  const resting = await background();
  await semantic.hover();
  await expect.poll(background).not.toBe(resting);
  await page.getByRole('button', { name: 'Offline setup' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('link')).toHaveCount(2);
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  const panel = page.getByRole('tabpanel', { name: 'Face recognition' });
  const overflow = () => panel.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(await overflow()).toBe(0);
  await panel.getByRole('button', { name: 'Download and enable' }).click();
  await expect(panel.getByText(/Active model: SFace \(Standard\)/)).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Offline setup' })).toHaveCount(0);
  const light = panel.getByRole('radio', { name: 'Light' });
  await light.click();
  await expect(light.locator('[aria-hidden="true"]').first()).toHaveCSS(
    'transition-duration',
    '0s',
  );
  await expect(panel.getByRole('button', { name: 'Offline setup' })).toBeVisible();
  expect(await overflow()).toBe(0);
  await panel.getByRole('button', { name: 'Download and switch model' }).click();
  await expect(panel.getByText(/Active model: SFace INT8/)).toBeVisible();
  await semantic.click();
  const content = page.getByRole('tabpanel', { name: 'Semantic understanding' });
  await expect(content.locator('[data-illustration="ai"]')).toBeVisible();
  await content.getByRole('button', { name: 'Offline setup' }).click();
  await expect(dialog.getByRole('link')).toHaveCount(3);
  await expect(dialog.getByRole('link', { name: /image\.onnx/ })).toHaveAttribute(
    'href',
    /model-rn50-v1\/image.onnx$/,
  );
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  expect(await content.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test('AI models: missing installed files offer explicit download or offline repair', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/settings/people');
  const panel = page.getByRole('tabpanel');
  const download = panel.getByRole('button', { name: '下载并启用' });
  const offline = panel.getByRole('button', { name: '离线安装' });
  await expect(download).toBeVisible();
  await expect(offline).toBeVisible();
  await download.click();
  await panel.getByRole('button', { name: '停用人脸识别' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '停用人脸识别' }).click();
  const enable = panel.getByRole('button', { name: '启用所选模型' });
  await expect(enable).toBeVisible();
  await expect(offline).toHaveCount(0);
  await page.route(
    '**/people/settings',
    (route) => {
      expect(route.request().postDataJSON()).toEqual({
        action: 'enable',
        model: 'standard',
        download: false,
      });
      return route.fulfill({
        status: 400,
        json: { error: { code: 'INVALID_FACE_MODEL', message: 'Missing model' } },
      });
    },
    { times: 1 },
  );
  await enable.click();
  await expect(panel.getByText(/模型文件缺失或校验失败/)).toBeVisible();
  await expect(panel.getByText(/已停用/)).toBeVisible();
  const repair = panel.getByRole('button', { name: '重新下载模型' });
  await expect(repair).toBeVisible();
  await offline.click();
  await page.keyboard.press('Escape');
  await panel.getByRole('radio', { name: /INT8/ }).click();
  await expect(download).toBeVisible();
  await panel.getByRole('radio', { name: /标准/ }).click();
  const request = page.waitForRequest('**/people/settings');
  await repair.click();
  expect((await request).postDataJSON()).toEqual({
    action: 'enable',
    model: 'standard',
    download: true,
  });
  await expect(panel.getByRole('button', { name: '停用人脸识别' })).toBeVisible();
  await expect(offline).toHaveCount(0);
});

test('AI models: extra categories wrap without clipping on resize', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/people');
  const tabs = page.getByRole('tablist', { name: 'AI 模型' });
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  // Stress the layout without exposing placeholder features in the application.
  await tabs.evaluate((list) => {
    for (const label of ['场景分类', '文字识别', 'Image captioning', 'Object detection']) {
      const tab = list.lastElementChild!.cloneNode(false) as HTMLElement;
      tab.removeAttribute('id');
      tab.textContent = label;
      list.append(tab);
    }
  });
  for (const width of [1280, 640, 320]) {
    await page.setViewportSize({ width, height: 720 });
    const rows = await tabs.evaluate((list) => {
      const bounds = list.getBoundingClientRect();
      return Array.from(list.children, (tab) => {
        const rect = tab.getBoundingClientRect();
        return {
          top: rect.top,
          fits:
            rect.left >= bounds.left &&
            rect.right <= bounds.right &&
            rect.bottom <= bounds.bottom &&
            tab.scrollWidth <= tab.clientWidth,
        };
      });
    });
    expect(rows).toHaveLength(6);
    expect(rows.every((row) => row.fits)).toBe(true);
    if (width === 320) expect(new Set(rows.map((row) => row.top)).size).toBeGreaterThan(1);
  }
});

test('AI models: preparation and scanning use text instead of task progress bars', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/settings/people');
  const download = page.getByRole('button', { name: '下载并启用' });
  await expect(download).toBeVisible();
  let installed = false;
  await page.route('**/people/settings', (route) =>
    route.fulfill({
      json: {
        enabled: true,
        busy: true,
        model: 'standard',
        error: null,
        installed: installed ? ['standard'] : [],
        active: installed ? 'standard' : null,
        processed: installed ? 3 : 0,
        total: 10,
        empty: 0,
        failed: 0,
      },
    }),
  );
  await download.click();
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText(/正在准备 SFace/)).toBeVisible();
  await expect(panel.getByRole('progressbar')).toHaveCount(0);
  installed = true;
  await expect(panel.getByText(/已处理 3 \/ 10/)).toBeVisible({ timeout: 8000 });
  await expect(panel.getByRole('progressbar')).toHaveCount(0);
});

test('AI models: uninstall keeps the index until face data is cleared', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/people');
  const panel = page.getByRole('tabpanel');
  const setup = panel.getByRole('heading', { name: '尚未启用人脸识别' });
  const clear = panel.getByRole('button', { name: '清空人脸数据' });
  await expect(setup).toBeVisible();
  await expect(clear).toHaveCount(0);
  await panel.getByRole('button', { name: '下载并启用' }).click();
  await panel.getByRole('button', { name: '停用人脸识别' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(panel.getByText(/当前模型：SFace/)).toBeVisible();
  await panel.getByRole('button', { name: '停用人脸识别' }).click();
  await dialog.getByRole('button', { name: '停用人脸识别' }).click();
  await panel.getByRole('button', { name: '卸载模型' }).click();
  await dialog.getByRole('button', { name: '卸载模型' }).click();
  await expect(panel.getByRole('button', { name: '下载并启用' })).toBeVisible();
  await expect(setup).toHaveCount(0);
  await panel.getByRole('radio', { name: /INT8/ }).click();
  await expect(panel.getByText(/切换模型将在后台重建索引/)).toBeVisible();
  await clear.click();
  await expect(dialog.getByText(/4 张人脸，2 个人物/)).toBeVisible();
  const input = dialog.getByRole('textbox', { name: '请输入「DELETE」以确认' });
  const submit = dialog.getByRole('button', { name: '清空人脸数据' });
  await expect(submit).toBeDisabled();
  await input.fill('「DELETE」');
  await expect(submit).toBeDisabled();
  await input.fill('delete');
  await expect(submit).toBeDisabled();
  await input.fill('DELETE ');
  await expect(submit).toBeDisabled();
  await input.fill('DELETE');
  await expect(submit).toBeEnabled();
  await input.press('Escape');
  await expect(dialog).not.toBeVisible();
  await clear.click();
  await expect(input).toHaveValue('');
  await expect(submit).toBeDisabled();
  await input.fill('DELETE');
  await submit.click();
  await expect(setup).toBeVisible();
  await expect(clear).toHaveCount(0);
  await expect(panel.getByText(/切换模型将在后台重建索引/)).toHaveCount(0);
});

for (const enabled of [false, true]) {
  test(`AI models: offline verification failure preserves ${enabled ? 'active model' : 'empty state'}`, async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto('/settings/people');
    if (enabled) {
      await page.getByRole('button', { name: '下载并启用' }).click();
      await expect(page.getByText(/当前模型：SFace（标准）/)).toBeVisible();
    }
    await page.getByRole('radio', { name: /INT8/ }).click();
    await page.getByRole('button', { name: '离线安装' }).click();
    const dialog = page.getByRole('dialog');
    const verify = dialog.getByRole('button', { name: '校验离线文件并启用' });
    let release!: () => void;
    const response = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      '**/people/settings',
      async (route) => {
        await response;
        await route.fulfill({
          status: 400,
          json: { error: { code: 'INVALID_FACE_MODEL', message: 'Missing model' } },
        });
      },
      { times: 1 },
    );
    await verify.click();
    await expect(verify).toHaveAttribute('aria-busy', 'true');
    await expect(verify).toBeDisabled();
    release();
    await expect(dialog.getByText(/模型文件缺失或校验失败/)).toBeVisible();
    await expect(verify).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('radio', { name: /INT8/ })).toBeChecked();
    await expect(
      page.getByText(enabled ? /当前模型：SFace（标准）/ : '尚未启用人脸识别'),
    ).toBeVisible();
  });
}

test('people: offline activation, person details, suggestion links, viewer names and disable', async ({
  page,
}) => {
  await mockApi(page, 3);
  await page.goto('/settings');
  await page.getByRole('link', { name: 'AI 模型' }).click();
  const models = page.getByRole('region', { name: 'AI 模型' });
  const recognition = models.getByRole('tabpanel', { name: '人脸识别' });
  await expect(recognition.locator('[data-illustration="ai"]')).toBeVisible();
  const manual = recognition.getByRole('button', { name: '离线安装' });
  await manual.click();
  const modelLink = page.getByRole('dialog').getByRole('link', { name: /face_recognition_sface/ });
  await expect(modelLink).toHaveAttribute('href', /\/face_recognition_sface_2021dec\.onnx$/);
  await page.keyboard.press('Escape');
  const light = recognition.getByRole('radio', { name: '轻量' });
  const check = light.locator('span[aria-hidden="true"]');
  const measure = () =>
    light.evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      const label = button.querySelector('span:last-child')!.getBoundingClientRect();
      return {
        width: bounds.width,
        inset: label.left - bounds.left,
        right: bounds.right - label.right,
      };
    });
  await expect(check).toHaveCSS('width', '0px');
  const before = await measure();
  expect(before.inset).toBeCloseTo(before.right, 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await light.click();
  await expect(check).not.toHaveCSS('transition-duration', '0s');
  await expect(check).toHaveCSS('opacity', '1');
  const after = await measure();
  expect(after.inset).toBeGreaterThan(before.inset);
  expect(after.width - before.width).toBeCloseTo(after.inset - before.inset, 0);
  await expect(light).toBeChecked();
  const semantic = models.getByRole('tab', { name: '语义理解' });
  await semantic.click();
  await expect(recognition).toBeHidden();
  await expect(models.getByRole('button', { name: '离线安装' })).toBeVisible();
  await semantic.press('ArrowLeft');
  await expect(light).toBeChecked();
  await manual.click();
  await expect(modelLink).toHaveAttribute('href', /\/face_recognition_sface_2021dec_int8\.onnx$/);
  const install = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/people/settings'),
  );
  await page.getByRole('button', { name: '校验离线文件并启用' }).click();
  expect((await install).postDataJSON()).toEqual({
    action: 'enable',
    model: 'light',
    download: false,
  });
  await expect(page.getByText(/当前模型：SFace INT8/)).toBeVisible();
  await page.goto('/explore');
  await page.getByRole('link', { name: /林/ }).first().click();
  await expect(page).toHaveURL(/\/people\/person01$/);
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos).toHaveCount(2);
  await expect(page.getByRole('button', { name: '照片 p0000002' })).toBeVisible();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '合并人物' }).click();
  await expect(page.locator('[data-toolbar-panel]')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'DayR · AI 中心', exact: true }).click();
  const search = page.getByRole('search', { name: '搜索照片' });
  await search.getByRole('textbox').fill('林');
  const suggestions = search.getByRole('button', { name: '林 人物' });
  await expect(suggestions).toHaveCount(2);
  await suggestions.last().click();
  await expect(page).toHaveURL(/\/people\/person02$/);
  await expect(photos).toHaveCount(2);
  await expect(page.getByRole('button', { name: '照片 p0000003' })).toBeVisible();
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/people\/person01$/);
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '照片信息', exact: true }).click();
  await expect(page.getByRole('link', { name: '林', exact: true })).toHaveCount(2);
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await viewer.focus();
  await page.keyboard.press('Space');
  await expect(viewer.getByRole('link', { name: '林', exact: true })).toHaveCount(0);
  await expect(viewer.getByText('林', { exact: true })).toHaveCount(2);
  await page.keyboard.press('Space');
  await page.getByRole('link', { name: '林', exact: true }).last().click();
  await expect(page).toHaveURL(/\/people\/person02$/);
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/people\/person01\?photo=p0000001$/);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '停用人脸识别' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '停用人脸识别' }).click();
  await expect(page.getByRole('button', { name: '卸载模型' })).toBeVisible();
  await expect(recognition.locator('[data-illustration="ai"]')).toHaveCount(0);
  await expect(recognition.getByRole('button', { name: '启用所选模型' })).toBeVisible();
  const clearPeople = page.getByRole('button', { name: '清空人脸数据' });
  await clearPeople.click();
  const confirmation = page.getByRole('dialog', { name: '清空人脸数据' });
  await expect(confirmation.locator('[data-shell-panel]')).toBeVisible();
  await confirmation.getByRole('button', { name: '取消' }).click();
  await expect(confirmation).not.toBeVisible();
  await expect(clearPeople).toBeFocused();
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: '探索', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '暂无可探索的地点和人物' })).toBeVisible();
  await expect(page.getByText(/添加带有位置信息的照片，或在「设置」中启用人脸识别/)).toBeVisible();
  await expectCenteredIllustration(page);
  await expect(page.getByRole('heading', { name: '人物', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: '前往设置' }).click();
  await expect(page).toHaveURL(/\/settings\/people$/);
});

test('Explore distinguishes no faces from an empty people group', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let empty = 2;
  await page.route('**/people/settings', (route) =>
    route.fulfill({
      json: {
        enabled: true,
        busy: false,
        model: 'standard',
        error: null,
        installed: ['standard'],
        active: 'standard',
        processed: 2,
        total: 2,
        empty,
        failed: 0,
      },
    }),
  );
  await page.route('**/people?*', (route) =>
    route.fulfill({ json: { people: [], skip: 0, take: 8, total: 0 } }),
  );
  await page.goto('/explore');
  await expect(page.getByRole('heading', { name: '暂无可探索的地点和人物' })).toBeVisible();
  await expect(page.getByText(/添加带有位置信息或包含人脸的照片/)).toBeVisible();
  await expect(page.getByRole('heading', { name: '地点', exact: true })).toHaveCount(0);
  await expectCenteredIllustration(page);
  const viewAll = page.getByRole('button', { name: '查看全部' });
  await expect(viewAll).toHaveCount(0);

  await page.route('**/api/v1/map/points', (route) =>
    route.fulfill({
      json: {
        total: 2,
        points: [{ photoId: 'p0000001', lat: 31.2, lng: 121.5, rating: null }],
      },
    }),
  );
  await page.reload();
  const people = page.getByRole('region', { name: '人物' });
  await expect(people.getByText(/添加包含人脸的照片后/)).toBeVisible();
  await expect(people.getByRole('link')).toHaveCount(0);
  await expect(page.locator('[data-slot="empty"]')).toHaveCount(0);

  await page.unroute('**/api/v1/map/points');
  empty = 1;
  await page.reload();
  await expect(page.getByText(/点击「查看全部」/)).toBeVisible();
  await viewAll.click();
  await expect(page.getByText('此分组暂无人物')).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索姓名' }).fill('林');
  await expect(page.getByText('没有找到人物')).toBeVisible();
  await expect(page.locator('[data-illustration]')).toHaveCount(0);
});

test('people: preview selected faces before moving or merging', async ({ page }) => {
  await mockApi(page);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并启用' }).click();
  await expect(page.getByRole('button', { name: '停用人脸识别' })).toBeVisible();
  await page.goto('/explore');
  const manage = page.getByRole('button', { name: '管理人物：林' }).first();
  const card = page.getByRole('link', { name: /林/ }).first();
  await expect(card.locator('img')).toHaveCount(1);
  await expect(card.locator('[aria-hidden="true"]').first()).toHaveCSS('width', '96px');
  await expect(manage.locator('..')).toHaveCSS('opacity', '0');
  await card.hover();
  await expect(manage.locator('..')).toHaveCSS('opacity', '1');
  await manage.click();
  await page.getByRole('menuitem', { name: /移动人脸/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('[data-shell-panel]')).toBeVisible();
  await dialog.getByRole('button', { name: '人脸 1' }).click();
  await dialog.getByRole('button', { name: '人脸 2' }).click();
  await dialog.getByRole('button', { name: '选择人物' }).click();
  await expect(dialog.getByText('已选择：2 张人脸')).toBeVisible();
  await dialog.getByRole('button', { name: '新人物' }).click();
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(dialog.getByText('已选择：2 张人脸')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('button', { name: '人脸 1' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByRole('button', { name: '选择人物' }).click();
  await dialog.getByRole('button', { name: '新人物' }).click();
  const save = () =>
    page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/people/person01'),
    );
  const move = save();
  await dialog.getByRole('button', { name: /移动人脸/ }).click();
  expect((await move).postDataJSON()).toEqual({
    action: 'move',
    faceIds: ['face0001', 'face0003'],
  });
  await expect(manage).toBeFocused();
  await manage.click();
  const mergeItem = page.getByRole('menuitem', { name: '合并人物' });
  await expect(mergeItem).toHaveAttribute('data-variant', 'destructive');
  await mergeItem.click();
  await expect(dialog.getByRole('button', { name: '取消' })).toHaveAttribute(
    'data-variant',
    'outline',
  );
  await dialog.getByRole('button', { name: /林/ }).click();
  await expect(dialog.getByText('保留此头像和姓名：林')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '返回' })).toHaveAttribute(
    'data-variant',
    'ghost',
  );
  const confirmMerge = dialog.getByRole('button', { name: '合并人物' });
  await expect(confirmMerge).toHaveAttribute('data-variant', 'destructive');
  await page.mouse.click(8, 100);
  await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused();
  await dialog.getByRole('searchbox').fill('林');
  await dialog.getByRole('button', { name: /林/ }).click();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('searchbox')).toHaveValue('林');
  await dialog.getByRole('button', { name: /林/ }).click();
  const merge = save();
  await confirmMerge.click();
  expect((await merge).postDataJSON()).toEqual({ action: 'merge', targetId: 'person02' });
});

test('people: mobile rename, hide and restore with keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await mockApi(page);
  await page.goto('/settings/people');
  await page.getByRole('button', { name: '下载并启用' }).click();
  await expect(page.getByRole('button', { name: '停用人脸识别' })).toBeVisible();
  await page.goto('/explore');
  const manage = page.getByRole('button', { name: '管理人物：林' }).first();
  await expect(manage.locator('..')).toHaveCSS('opacity', '1');
  const places = page.getByRole('region', { name: '地点' });
  await expect(places.getByText(/添加带有位置信息的照片后/)).toBeVisible();
  await expect(places.getByRole('link')).toHaveCount(0);
  await manage.press('Enter');
  await page.getByRole('menuitem', { name: '设置姓名' }).press('Enter');
  await expect(page.locator('[data-shell-panel]')).toBeVisible();
  const input = page.getByRole('textbox', { name: '姓名' });
  await input.fill('   ');
  await expect(input).toHaveAccessibleDescription(/不能只有空白/);
  await expect(page.getByRole('dialog').getByRole('button', { name: '保存' })).toBeDisabled();
  const pending = new Promise<Route>((resolve) => {
    void page.route('**/api/v1/people/person01', (route) => resolve(route), { times: 1 });
  });
  await input.fill('小林');
  await input.press('Enter');
  const request = await pending;
  await expect(input).not.toBeEditable();
  await request.fulfill({ status: 503 });
  const failure = page.getByRole('dialog').getByRole('alert');
  await expect(failure).toContainText('服务暂时不可用');
  await expect(input).toHaveValue('小林');
  await input.fill('阿林');
  await expect(failure).toHaveCount(0);
  await input.press('Enter');
  await page.getByRole('button', { name: '管理人物：阿林' }).click();
  await page.getByRole('menuitem', { name: '隐藏' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '隐藏' }).click();
  await page.getByRole('button', { name: '查看全部' }).click();
  await page.getByRole('radio', { name: '已隐藏' }).click();
  await page.getByRole('button', { name: '管理人物：阿林' }).click();
  await page.getByRole('menuitem', { name: '恢复显示' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '恢复显示' }).click();
  const emptyGroup = page.getByText('此分组暂无人物');
  await expect(emptyGroup).toBeVisible();
  await expect(page.locator('[data-illustration]')).toHaveCount(0);
  await page.getByRole('searchbox').fill('林');
  await expect(page.getByText('没有找到人物')).toBeVisible();
  await page.getByRole('searchbox').clear();
  await expect(emptyGroup).toBeVisible();
  await page.getByRole('radio', { name: '人物' }).click();
  await expect(page.getByRole('link', { name: /阿林/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
