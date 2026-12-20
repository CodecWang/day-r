import { expect, test } from '@playwright/test';

import { date, mockApi } from './support/mock-api';

test.use({ reducedMotion: 'reduce' });

for (const appearance of [
  {
    theme: 'light',
    material: 'glass',
    width: 1280,
    reducedMotion: 'no-preference',
    language: 'zh',
  },
  { theme: 'dark', material: 'glass', width: 360, reducedMotion: 'no-preference', language: 'zh' },
  { theme: 'light', material: 'solid', width: 320, reducedMotion: 'reduce', language: 'en' },
] as const) {
  test(`task bar morph preserves navigation and completion: ${JSON.stringify(appearance)}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: appearance.width, height: 720 });
    await page.emulateMedia({ reducedMotion: appearance.reducedMotion });
    await page.addInitScript((settings) => {
      localStorage.setItem('theme', settings.theme);
      localStorage.setItem(
        'day-r-preferences',
        JSON.stringify({
          state: { material: settings.material, language: settings.language },
          version: 0,
        }),
      );
    }, appearance);
    await mockApi(page);
    let completed = false;
    const active = [
      {
        taskId: 'scan0001',
        type: 'scan',
        status: 'running',
        total: 10,
        processed: 4,
        success: 4,
        failed: 0,
        skipped: 0,
        createdAt: date,
        updatedAt: date,
      },
      {
        taskId: 'load0001',
        type: 'upload',
        status: 'pending',
        total: 2,
        processed: 0,
        success: 0,
        failed: 0,
        skipped: 0,
        createdAt: date,
        updatedAt: date,
      },
    ];
    await page.route('**/api/v1/photos/tasks/activity**', (route) =>
      route.fulfill({
        json: {
          tasks: completed ? [] : active,
          finished: completed
            ? active.map((task) => ({
                ...task,
                status: 'completed',
                processed: task.total,
                success: task.total,
              }))
            : [],
          completionCursor: date,
        },
      }),
    );
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/photos');
    const bar = page.locator('[data-slot="task-bar"]');
    const shell = page.locator('[data-slot="shell-bar"]');
    const trigger = bar.getByRole('button');
    await expect(trigger).toBeVisible();
    const surface = bar.locator('.glass');
    const shellSurface = shell.locator('[data-slot="shell-surface"]');
    await expect(surface).toHaveCSS(
      'box-shadow',
      await shellSurface.evaluate((el) => getComputedStyle(el).boxShadow),
    );
    await trigger.hover();
    await expect(trigger).toHaveAccessibleName(
      appearance.language === 'en' ? 'In progress 2' : '进行中 2',
    );
    await expect(trigger).toHaveCSS(
      'background-color',
      appearance.theme === 'light' ? 'rgba(0, 0, 0, 0.04)' : 'rgba(255, 255, 255, 0.06)',
    );
    const bounds = await bar.boundingBox();
    const navBounds = await shell.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(navBounds!.x + navBounds!.width);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(appearance.width);
    await trigger.focus();
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('data-morph-origin', 'tasks');
    await expect(dialog.locator('[data-task-panel]')).toHaveCSS('box-shadow', /0px 0px 0px 1px/);
    await expect(shell).toHaveAttribute('data-expanded', 'false');
    await expect(bar).toHaveAttribute('data-expanded', 'true');
    await expect(dialog.getByText(/scan0001/)).toBeVisible();
    await expect(dialog.getByRole('link', { name: /0001/ })).toHaveText([/load0001/, /scan0001/]);
    await expect(dialog.getByText(/load0001/)).toBeVisible();
    const scan = dialog.getByRole('link', { name: /scan0001/ });
    await expect(scan).toHaveAttribute('href', '/settings/tasks/scan0001');
    await expect(scan.getByText('40%', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('progressbar').first()).not.toHaveAttribute('value');
    await expect(dialog.getByRole('progressbar').last()).toHaveAttribute('value', '40');
    await expect(dialog.locator('details')).toHaveCount(0);
    await expect(dialog.locator('[data-task-panel]')).toHaveCSS('transform', 'none');
    const rowBounds = (await scan.boundingBox())!;
    expect(rowBounds.height).toBeGreaterThanOrEqual(44);
    expect(rowBounds.height).toBeLessThanOrEqual(60);
    const panelBounds = await dialog.locator('[data-task-panel]').boundingBox();
    expect(panelBounds!.x).toBeGreaterThanOrEqual(0);
    expect(panelBounds!.x + panelBounds!.width).toBeLessThanOrEqual(appearance.width);
    expect(panelBounds!.y).toBeGreaterThanOrEqual(0);
    expect(panelBounds!.y + panelBounds!.height).toBeLessThanOrEqual(720);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    completed = true;
    await expect(
      dialog.getByRole('heading', {
        name: appearance.language === 'en' ? 'Results to review' : '待查看结果',
      }),
    ).toBeVisible();
    await expect(
      dialog
        .getByRole('link', { name: /0001/ })
        .getByText(appearance.language === 'en' ? 'Completed' : '已完成', { exact: true }),
    ).toHaveCount(2);
    await expect(dialog.getByRole('progressbar')).toHaveCount(0);
    await expect(bar).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(bar).toHaveCount(0);
    await expect(shell).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('preview rebuild requires confirmation and does not rescan sources', async ({ page }) => {
  await mockApi(page);
  const submitted: unknown[] = [];
  await page.route('**/api/v1/photos/preview', async (route) => {
    submitted.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, json: { taskId: 'task0001', jobId: 'job00001' } });
  });
  await page.route('**/api/v1/photos/scan', async (route) => {
    submitted.push('scan');
    await route.fallback();
  });
  await page.goto('/settings/tasks');
  await page.getByRole('button', { name: '维护工具' }).click();
  for (const [name, detail] of [
    ['深度校验', '更新索引'],
    ['重新读取全部拍摄信息', '原图不可读时保留已有信息'],
  ]) {
    await page.getByRole('button', { name, exact: true }).click();
    const confirmation = page.getByRole('dialog', { name });
    await expect(confirmation).toHaveAccessibleDescription(new RegExp(detail));
    await page.keyboard.press('Escape');
    await expect(confirmation).toHaveCount(0);
  }
  const rebuild = page.getByRole('button', { name: '重建预览图', exact: true });
  await rebuild.click();
  const dialog = page.getByRole('dialog', { name: '重建预览图' });
  await expect(dialog.getByRole('button', { name: '重建预览图' })).toHaveAttribute(
    'data-variant',
    'default',
  );
  await expect(dialog).toHaveAccessibleDescription(/替换已有预览图/);
  await expect(dialog.getByRole('heading')).toHaveCSS('margin-right', '0px');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-shell-panel]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(submitted).toEqual([]);
  await page.route('**/api/v1/photos/preview', (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await rebuild.click();
  await dialog.getByRole('button', { name: '重建预览图' }).click();
  await expect(dialog.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(page.getByText(/服务暂时不可用/)).toHaveCount(1);
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(page.getByText(/服务暂时不可用/)).toHaveCount(0);
  await rebuild.click();
  await dialog.getByRole('button', { name: '重建预览图' }).click();
  await expect(dialog).toHaveCount(0);
  expect(submitted).toEqual([{ force: true }]);
});

for (const width of [390, 1280]) {
  test(`metadata refresh submits independently and appears in task center on ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({
      reducedMotion: 'reduce',
      colorScheme: width === 390 ? 'dark' : 'light',
    });
    await mockApi(page);
    let attempts = 0;
    await page.route('**/api/v1/photos/metadata-refresh', async (route) => {
      attempts++;
      if (attempts === 1) {
        await route.fulfill({
          status: 503,
          json: { error: { code: 'QUEUE_UNAVAILABLE', message: 'Metadata queue unavailable' } },
        });
      } else await route.fallback();
    });
    const scans: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/photos/scan')) scans.push(request.url());
    });
    await page.goto('/settings/tasks');
    await page.getByRole('button', { name: '维护工具' }).click();
    const reread = page.getByRole('button', { name: '重新读取全部拍摄信息' });
    await expect(reread).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bounds = (await reread.boundingBox())!;
    const shell = (await page.locator('[data-slot="shell-bar"]').boundingBox())!;
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(shell.y);
    const refresh = page.getByRole('button', { name: '补齐照片拍摄信息', exact: true });
    await refresh.click();
    await expect(page.getByRole('alert').filter({ hasText: '任务未能提交' })).toBeVisible();
    await refresh.click();
    await expect(page.getByText('任务已提交，可在任务中心或任务栏查看进度。')).toBeVisible();
    expect(scans).toEqual([]);
    const card = page.locator('[data-task-type="metadata-refresh"]');
    await expect(card.getByRole('button', { name: '更新拍摄信息', exact: true })).toBeVisible();
    await card.getByRole('button', { name: '更新拍摄信息', exact: true }).click();
    await card.getByRole('link', { name: /更新拍摄信息 · task0001/ }).click();
    await expect(page).toHaveURL(/\/settings\/tasks\/task0001$/);
    await expect(page.getByText('更新拍摄信息', { exact: true })).toBeVisible();
    const back = page.getByRole('link', { name: /^返回(任务中心)?$/ });
    await expect(back).toHaveCount(1);
    await expect(back).toHaveAttribute('href', '/settings/tasks');
    if (width >= 640) {
      const title = (await page.getByRole('heading', { name: '任务详情' }).boundingBox())!;
      const arrow = (await back.boundingBox())!;
      expect(arrow.x + arrow.width).toBeLessThan(title.x);
      expect(arrow.y + arrow.height / 2).toBeCloseTo(title.y + title.height / 2, 0);
    }
    await expect(page.getByText('已完成', { exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}

test('reports an animation budget warning separately from cleanup failures', async ({ page }) => {
  await mockApi(page);
  const task = {
    taskId: 'anim0001',
    type: 'preview',
    status: 'partial',
    total: 1,
    processed: 1,
    success: 1,
    failed: 0,
    skipped: 0,
    errorCode: 'animationLimit',
    errorItem: 'photo001',
    createdAt: date,
    updatedAt: date,
  };
  await page.route('**/api/v1/photos/tasks/anim0001', (route) => route.fulfill({ json: task }));
  await page.goto('/settings/tasks/anim0001');
  const alert = page.getByRole('alert').filter({ hasText: '仅生成静态预览' });
  await expect(alert).toContainText('受影响的照片：photo001');
  await expect(page.getByText(/部分资源未能回收/)).toHaveCount(0);
});

test('task center discovers server history, expands details and recovers pagination errors', async ({
  page,
}) => {
  await mockApi(page);
  let failNextPage = true;
  const records = Array.from({ length: 23 }, (_, index) => ({
    taskId: `scan${String(index).padStart(4, '0')}`,
    type: 'scan',
    scanTrigger: index === 0 ? 'startup' : undefined,
    status: index === 0 ? 'partial' : 'completed',
    total: 10,
    processed: 10,
    success: 10,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  }));
  await page.route('**/api/v1/photos/tasks/scan0000', (route) =>
    route.fulfill({ json: records[0] }),
  );
  await page.route('**/api/v1/photos/tasks?**', (route) => {
    const url = new URL(route.request().url());
    const skip = Number(url.searchParams.get('skip'));
    if (skip > 0 && failNextPage)
      return route.fulfill({
        status: 400,
        json: { error: { code: 'UNAVAILABLE', message: 'History unavailable' } },
      });
    const tasks = url.searchParams.get('type') === 'scan' ? records : [];
    return route.fulfill({
      json: { total: tasks.length, skip, take: 20, tasks: tasks.slice(skip, skip + 20) },
    });
  });
  await page.goto('/settings/tasks');
  const cards = page.locator('[data-task-type]');
  const maintenance = page.getByRole('button', { name: '维护工具' });
  await expect(cards).toHaveCount(6);
  await maintenance.click();
  await expect(cards).toHaveCount(6);
  expect(
    await cards.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-task-type'))),
  ).toEqual([
    'scan',
    'upload',
    'metadata-refresh',
    'preview',
    'face-recognition',
    'semantic-index',
  ]);
  await maintenance.click();
  await expect(page.locator('[data-task-type="metadata-refresh"]')).toBeVisible();
  await expect(page.locator('[data-slot="task-bar"]')).toHaveCount(0);
  await expect(
    page.locator('[data-task-type="scan"]').getByText('100%', { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('[data-task-type="scan"] [data-slot="card-header"] time'),
  ).toHaveAttribute('datetime', date);
  const scan = page.getByRole('button', { name: '索引照片', exact: true });
  await expect(page.locator('[data-task-type="scan"] h3')).toContainText('部分失败');
  await expect(page.locator('[data-task-type="scan"]')).toContainText('资源清理未完成');
  await expect(scan).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-task-type] button[aria-expanded="true"]')).toHaveCount(1);
  const header = page.locator('[data-task-type="scan"] [data-slot="card-header"]');
  const description = header.locator('[data-slot="card-description"]');
  const historyTitle = page.locator('[data-task-type="scan"] h4');
  await expect(historyTitle).toBeVisible();
  expect((await historyTitle.boundingBox())!.x).toBeCloseTo(
    (await description.boundingBox())!.x,
    0,
  );
  const headerTint = () =>
    scan.evaluate((button) => getComputedStyle(button, '::after').backgroundColor);
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.mouse.move(0, 0);
  const idle = await headerTint();
  await header.hover();
  await expect.poll(headerTint).not.toBe(idle);
  const hovered = await headerTint();
  await page.mouse.down();
  await expect.poll(headerTint).not.toBe(hovered);
  await page.mouse.move(0, 0);
  await page.mouse.up();
  await expect.poll(headerTint).toBe(idle);
  await scan.focus();
  await scan.press('Enter');
  await expect(scan).toHaveAttribute('aria-expanded', 'false');
  await scan.press('Enter');
  await expect(scan).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: /索引照片 · scan0000/ })).not.toContainText('100%');
  await expect(page.getByRole('link', { name: /索引照片 · scan0001/ })).not.toContainText('100%');
  await expect(page.getByRole('link', { name: /索引照片 · scan0000/ })).toContainText('启动补扫');
  await page.getByRole('link', { name: /索引照片 · scan0000 · 部分失败/ }).click();
  await expect(page).toHaveURL(/\/settings\/tasks\/scan0000$/);
  await expect(page.getByRole('link', { name: '任务中心', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('alert').filter({ hasText: '部分资源未能回收' })).toBeVisible();
  await expect(page.getByText('创建时间', { exact: true })).toBeVisible();
  await expect(page.getByText('触发来源', { exact: true })).toBeVisible();
  await expect(page.getByText('启动补扫', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '任务详情' })).toBeVisible();
  await page.getByRole('link', { name: '返回任务中心', exact: true }).click();
  await expect(scan).toHaveAttribute('aria-expanded', 'true');
  const historyViewport = page.locator('[data-task-type="scan"] ul').locator('..');
  await expect(historyViewport.getByRole('link')).toHaveCount(20);
  const visibleRows = await historyViewport.evaluate(
    (viewport) =>
      viewport.clientHeight / viewport.querySelector('li')!.getBoundingClientRect().height,
  );
  expect(visibleRows).toBeGreaterThanOrEqual(3);
  expect(visibleRows).toBeLessThanOrEqual(5);
  await expect
    .poll(() =>
      page.getByRole('main').evaluate((main) => {
        if (!(main instanceof HTMLElement)) throw new Error('Expected HTML task center');
        return document.documentElement.scrollHeight - main.offsetHeight;
      }),
    )
    .toBeLessThanOrEqual(1);
  await historyViewport.evaluate((viewport) => {
    viewport.scrollTop = viewport.scrollHeight;
  });
  const paginationError = page.getByRole('alert').filter({ hasText: '服务暂时不可用' });
  await expect(paginationError).toBeVisible();
  await expect(page.getByRole('link', { name: /索引照片 · scan0000/ })).toHaveCount(1);
  failNextPage = false;
  await paginationError.getByRole('button', { name: '重试', exact: true }).click();
  await expect(page.getByRole('link', { name: /索引照片 · scan0022/ })).toBeVisible();
  await scan.click();
  await page.getByRole('button', { name: '上传照片', exact: true }).click();
  await expect(page.getByRole('heading', { name: '暂无任务记录', exact: true })).toBeVisible();
  await page.reload();
  await expect(scan).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: /索引照片 · scan0000/ })).toBeVisible();
});

test('preview limits explain partial results on the task card and detail page', async ({
  page,
}) => {
  await mockApi(page);
  const preview = {
    taskId: 'warn0001',
    type: 'preview',
    status: 'partial',
    errorCode: 'animationLimit',
    errorItem: 'photo001',
    total: 1,
    processed: 1,
    success: 1,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  };
  await page.route('**/api/v1/photos/tasks?**', (route) => {
    if (new URL(route.request().url()).searchParams.get('type') !== 'preview')
      return route.fallback();
    return route.fulfill({ json: { total: 1, skip: 0, take: 20, tasks: [preview] } });
  });
  await page.route('**/api/v1/photos/tasks/warn0001', (route) => route.fulfill({ json: preview }));
  await page.goto('/settings/tasks');
  const card = page.locator('[data-task-type="preview"]');
  const warning = '部分动图超出预览限制，仅生成静态预览。原文件未被修改。';
  await expect(card.getByText(warning, { exact: true })).toBeVisible();
  await card.getByRole('link', { name: /warn0001/ }).click();
  const details = page.getByRole('region', { name: '任务详情' });
  await expect(details.getByRole('alert')).toHaveText(`${warning}受影响的照片：photo001`);
  const count = details.locator('dd').first();
  await expect(count).toHaveCSS('font-size', '14px');
  await expect(count).toHaveCSS('font-weight', '500');
  await expect(count).toHaveCSS('font-variant-numeric', 'tabular-nums');
  await page.getByRole('link', { name: '返回任务中心', exact: true }).click();
  await expect(card.getByRole('link', { name: /warn0001/ })).toBeFocused();
});

test('task activity failure stays discoverable and retries without reporting idle', async ({
  page,
}) => {
  await mockApi(page);
  let failed = true;
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill(
      failed
        ? {
            status: 400,
            json: { error: { code: 'UNAVAILABLE', message: 'Activity unavailable' } },
          }
        : { json: { tasks: [], finished: [], completionCursor: date } },
    ),
  );
  await page.goto('/photos');
  await page.getByRole('button', { name: '任务状态暂不可用', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('服务暂时不可用');
  await expect(dialog.getByRole('heading', { name: '暂无运行中的任务' })).toHaveCount(0);
  failed = false;
  await dialog.getByRole('button', { name: '重试', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: '暂无运行中的任务' })).toBeVisible();
  await dialog.getByRole('link', { name: '查看任务中心', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/tasks$/);
  await expect(page.locator('[data-slot="task-bar"]')).toHaveCount(0);
});

test('face recognition appears in the task bar and retains its task center history', async ({
  page,
}) => {
  await mockApi(page);
  const task = {
    taskId: 'face0001',
    type: 'face-recognition',
    status: 'running',
    total: 5,
    processed: 2,
    success: 1,
    failed: 0,
    skipped: 1,
    createdAt: date,
    updatedAt: date,
  };
  const done = { ...task, status: 'completed', processed: 5, success: 4 };
  let running = true;
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill({
      json: {
        tasks: running ? [task] : [],
        finished: running ? [] : [done],
        completionCursor: date,
      },
    }),
  );
  await page.route('**/api/v1/photos/tasks?**', (route) => {
    const tasks =
      new URL(route.request().url()).searchParams.get('type') === task.type
        ? [running ? task : done]
        : [];
    return route.fulfill({ json: { tasks, total: tasks.length, skip: 0, take: 20 } });
  });
  await page.goto('/settings/tasks');
  const card = page.locator('[data-task-type="face-recognition"]');
  await expect(card.getByText('40%')).toBeVisible();
  await page.locator('[data-slot="task-bar"] button').first().click();
  await expect(
    page.getByRole('dialog').getByRole('link', { name: /识别人脸.*face0001/ }),
  ).toBeVisible();
  running = false;
  await expect(page.locator('[data-slot="task-bar"]')).toHaveAttribute(
    'data-task-status',
    'completed',
  );
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: '识别人脸', exact: true }).click();
  await expect(card.getByRole('link', { name: /识别人脸 · face0001 · 已完成/ })).toBeVisible();
});

test('semantic model download shows phase progress instead of file counts', async ({ page }) => {
  await mockApi(page);
  const task = {
    taskId: 'sem00001',
    type: 'semantic-index',
    phase: 'downloading',
    status: 'running',
    total: 1000000,
    processed: 400000,
    success: 0,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  };
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill({ json: { tasks: [task], finished: [], completionCursor: date } }),
  );
  await page.goto('/settings/tasks');
  const card = page.locator('[data-task-type="semantic-index"]');
  await expect(card.getByText('模型下载')).toBeVisible();
  await expect(card.getByText('40%')).toBeVisible();
  await page.locator('[data-slot="task-bar"] button').first().click();
  const link = page.getByRole('dialog').getByRole('link', { name: /建立语义索引.*sem00001/ });
  await expect(link).toContainText('正在安装模型 · 40%');
});

test('scan results distinguish file outcomes from processing progress', async ({ page }) => {
  await mockApi(page);
  const scan = page.locator('[data-task-type="scan"]');
  for (const [status, success, failed, skipped, summary] of [
    ['partial', 1, 1, 0, '1 个成功 · 1 个失败'],
    ['partial', 0, 1, 1, '1 个失败 · 1 个跳过'],
    ['failed', 0, 2, 0, '2 个文件处理失败'],
    ['failed', 1, 0, 0, '已处理 1 / 2'],
  ] as const) {
    const processed = success + failed + skipped;
    const record = {
      taskId: 'scan0001',
      type: 'scan',
      status,
      success,
      failed,
      skipped,
      processed,
      total: 2,
      createdAt: date,
      updatedAt: date,
    };
    await page.route('**/api/v1/photos/tasks?**', (route) => {
      const tasks =
        new URL(route.request().url()).searchParams.get('type') === 'scan' ? [record] : [];
      return route.fulfill({ json: { tasks, total: tasks.length, skip: 0, take: 20 } });
    });
    await page.goto('/settings/tasks');
    await expect(scan.getByText(summary, { exact: true })).toBeVisible();
    await expect(scan.getByRole('progressbar')).toHaveAttribute(
      'value',
      processed === 2 ? '100' : '50',
    );
    await expect(scan.getByRole('button', { name: '索引照片', exact: true })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const row = scan.getByRole('link', { name: /scan0001/ });
    await expect(row).toBeVisible();
    if (processed === 2) await expect(row).not.toContainText('100%');
    else await expect(row).toContainText('50%');
    await page.unroute('**/api/v1/photos/tasks?**');
  }
});

test('task summaries prefer active work and retain the latest completed result when idle', async ({
  page,
}) => {
  await mockApi(page);
  const active = {
    taskId: 'scan0001',
    type: 'scan',
    status: 'running',
    total: 10,
    processed: 4,
    success: 4,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  };
  const latest = {
    ...active,
    taskId: 'scan0002',
    status: 'completed',
    total: 0,
    processed: 0,
    success: 0,
    updatedAt: '2026-01-02T03:05:05.000Z',
  };
  let running = true;
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill({
      json: {
        tasks: running ? [active] : [],
        finished: running ? [] : [{ ...active, status: 'completed', processed: 10 }],
        completionCursor: date,
      },
    }),
  );
  await page.route('**/api/v1/photos/tasks?**', (route) => {
    const url = new URL(route.request().url());
    const tasks = url.searchParams.get('type') === 'scan' ? [latest] : [];
    return route.fulfill({ json: { tasks, total: tasks.length, skip: 0, take: 20 } });
  });
  await page.goto('/settings/tasks');
  const card = page.locator('[data-task-type="scan"]');
  await expect(card.getByText('40%', { exact: true })).toBeVisible();
  await expect(card.getByRole('progressbar')).toHaveAttribute('value', '40');
  await expect(card.getByText('已处理 4 / 10')).toBeVisible();
  await expect(card.getByRole('button', { name: '索引照片', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  running = false;
  await expect(card.getByText('100%', { exact: true })).toBeVisible();
  await expect(card.getByText('已处理 0 个文件')).toBeVisible();
  await expect(card.locator('time')).toHaveAttribute('datetime', latest.updatedAt);
  await page.reload();
  await expect(card.getByText('100%', { exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: '索引照片', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('compact task bar distinguishes cancellation from failure and matches the task row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await mockApi(page);
  const cancelled = {
    taskId: 'scan0001',
    type: 'scan',
    status: 'cancelled',
    total: 2,
    processed: 0,
    success: 0,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  };
  await page.route('**/api/v1/photos/tasks/activity**', (route) => {
    const finished = new URL(route.request().url()).searchParams.has('since') ? [cancelled] : [];
    return route.fulfill({ json: { tasks: [], finished, completionCursor: date } });
  });
  await page.goto('/photos');
  const trigger = page.getByRole('button', { name: '已取消 1' });
  await expect(trigger.locator('svg.lucide-ban')).toBeVisible({ timeout: 10000 });
  await trigger.click();
  const row = page.getByRole('link', { name: /scan0001/ });
  await expect(row.locator('svg.lucide-ban')).toBeVisible();
});

test('task bar counts only the semantic warning when three scans succeeded', async ({ page }) => {
  await mockApi(page);
  const taskNotifications = Array.from({ length: 4 }, (_, index) => ({
    taskId: `scan000${index}`,
    type: index === 0 ? 'semantic-index' : 'scan',
    ...(index === 0 && { errorCode: 'semanticPreview', errorItem: 'photo001' }),
    status: index === 0 ? 'partial' : 'completed',
    total: 2,
    processed: 2,
    success: index === 0 ? 1 : 2,
    failed: index === 0 ? 1 : 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  }));
  await page.route('**/api/v1/photos/tasks/activity**', (route) => {
    const finished = new URL(route.request().url()).searchParams.has('since')
      ? taskNotifications
      : [];
    return route.fulfill({ json: { tasks: [], finished, completionCursor: date } });
  });
  await page.goto('/photos');
  const bar = page.locator('[data-slot="task-bar"]');
  await expect(bar).toHaveAttribute('data-task-status', 'partial', { timeout: 10000 });
  const trigger = bar.getByRole('button');
  await expect(trigger.getByText('1', { exact: true })).toBeVisible();
  await expect(trigger).toHaveAccessibleName('部分失败 1 · 已完成 3');
  await expect(trigger).toHaveAttribute('aria-keyshortcuts', 'j');
  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: '键盘快捷键' });
  await expect(help.getByText('任务动态')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  const select = page.getByRole('button', { name: '选择 p0000001', exact: true });
  await select.click();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('j');
  await expect(page.getByRole('dialog').getByRole('link', { name: /scan000/ })).toHaveCount(4);
  await expect(page.getByRole('dialog').getByRole('link', { name: /建立语义索引/ })).toBeVisible();
});

test('task results retain simultaneous failures and fast completions until viewed, without replaying history', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  const old = {
    taskId: 'past0001',
    type: 'scan',
    status: 'completed',
    total: 0,
    processed: 0,
    success: 0,
    failed: 0,
    skipped: 0,
    createdAt: date,
    updatedAt: date,
  };
  const results = [
    { ...old, taskId: 'fast0001' },
    {
      ...old,
      taskId: 'fail0001',
      status: 'failed',
      total: 10,
      processed: 3,
      failed: 1,
      errorCode: 'image',
      errorItem: 'broken.jpg',
    },
    { ...old, taskId: 'part0001', status: 'partial', total: 10, processed: 10, failed: 1 },
    { ...old, taskId: 'fast0002' },
    { ...old, taskId: 'fast0003' },
  ];
  let completed = false;
  await page.route('**/api/v1/photos/tasks/activity**', (route) =>
    route.fulfill({
      json: {
        tasks: [],
        finished: completed ? [old, ...results] : [old],
        completionCursor: date,
      },
    }),
  );
  await page.route('**/api/v1/photos/tasks/fail0001', (route) =>
    route.fulfill({ json: results[1] }),
  );
  await page.route('**/api/v1/photos/tasks/lost0001', (route) =>
    route.fulfill({
      status: 404,
      json: { error: { code: 'NOT_FOUND', message: 'Task not found' } },
    }),
  );
  const baseline = page.waitForResponse((response) =>
    response.url().includes('/photos/tasks/activity'),
  );
  await page.goto('/settings/tasks');
  await baseline;
  await expect(page.getByRole('heading', { name: '任务中心', exact: true })).toBeVisible();
  const bar = page.locator('[data-slot="task-bar"]');
  await expect(bar).toHaveCount(0);
  completed = true;
  await expect(bar).toHaveAttribute('data-task-status', 'failed', { timeout: 10000 });
  const trigger = bar.getByRole('button');
  await expect(trigger.getByText('2', { exact: true })).toBeVisible();
  await trigger.hover();
  await expect(page.getByRole('tooltip')).toContainText('失败 1 · 部分失败 1 · 已完成 3');
  await expect(page.getByRole('tooltip').locator('kbd')).toHaveText('J');
  await page.setViewportSize({ width: 320, height: 800 });
  await page.reload();
  await expect(bar).toHaveAttribute('data-task-status', 'failed');
  await expect(bar.locator('.glass')).toHaveCSS('box-shadow', /0px 0px 0px 1px/);
  await bar.getByRole('button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleDescription('点击任务查看详情，失败结果可标记为已读。');
  await expect(dialog.getByRole('link', { name: /past0001/ })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: '将 2 条异常标为已读' })).toBeVisible();
  await expect(dialog.getByRole('link', { name: /000\d/ })).toHaveText([
    /fast0003/,
    /fast0002/,
    /part0001/,
    /fail0001/,
    /fast0001/,
  ]);
  await expect(dialog.getByText('已完成', { exact: true })).toHaveCount(3);
  await expect(dialog.getByText('失败', { exact: true })).toBeVisible();
  await expect(dialog.getByText('部分失败', { exact: true })).toBeVisible();
  await expect(dialog.locator('[data-task-panel]')).toHaveCSS('transform', 'none');
  await dialog.getByRole('link', { name: /fail0001/ }).click();
  await expect(page).toHaveURL(/\/settings\/tasks\/fail0001$/);
  await expect(page.getByRole('heading', { name: '任务详情' })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => sessionStorage.setItem('copied', text) },
    });
  });
  const copy = page.getByRole('button', { name: '复制任务 ID', exact: true });
  const taskId = page.locator('code').filter({ hasText: 'fail0001' });
  const copyGroup = taskId.locator('..');
  await page.mouse.move(0, 0);
  await expect(copy).toHaveCSS('opacity', '0');
  const idleBackground = await copyGroup.evaluate((node) => getComputedStyle(node).backgroundColor);
  await copy.focus();
  await expect(copy).toHaveCSS('opacity', '1');
  await expect(copyGroup).not.toHaveCSS('background-color', idleBackground);
  await copy.blur();
  await expect(copy).toHaveCSS('opacity', '0');
  await expect(copyGroup).toHaveCSS('background-color', idleBackground);
  await taskId.hover();
  await expect(copy).toHaveCSS('opacity', '1');
  await expect(copyGroup).not.toHaveCSS('background-color', idleBackground);
  await copy.click();
  const copied = page.getByRole('button', { name: '已复制任务 ID' });
  await copied.blur();
  await page.mouse.move(0, 0);
  await expect(copied).toHaveCSS('opacity', '1');
  await expect(
    page.locator('[data-sonner-toast]').filter({ hasText: '已复制任务 ID' }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem('copied'))).toBe('fail0001');
  await expect(copy).toHaveCSS('opacity', '0');
  await expect(page.getByText('30%', { exact: true })).toBeVisible();
  await expect(page.getByText(/无法读取或解码图片/)).toBeVisible();
  await expect(page.getByText('首个失败项：broken.jpg')).toBeVisible();
  await expect(bar).toHaveAttribute('data-task-status', 'failed');
  await page.getByRole('button', { name: '标记为已读', exact: true }).click();
  await expect(bar).toHaveAttribute('data-task-status', 'partial');
  await expect(trigger).toHaveText('1');
  await page.reload();
  await bar.getByRole('button').click();
  await expect(dialog.getByRole('link', { name: /0001/ })).toHaveCount(1);
  await dialog.getByRole('button', { name: '将 1 条异常标为已读' }).click();
  await expect(bar).toHaveCount(0);
  await page.getByRole('link', { name: '返回', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/tasks$/);
  const repeatedPoll = page.waitForResponse((response) =>
    response.url().includes('/photos/tasks/activity'),
  );
  await repeatedPoll;
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(bar).toHaveCount(0);
  await page.goto('/settings/tasks/lost0001');
  await expect(page.getByRole('alert').filter({ hasText: '此内容不存在或已被移除' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
});
