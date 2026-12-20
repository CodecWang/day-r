import { expect, test } from '@playwright/test';

import { mockApi } from './support/mock-api';

test.use({ reducedMotion: 'reduce' });

test('library controls protect the bootstrap library and show the active storage scope', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/settings/libraries');
  await expect(page.getByRole('button', { name: '重命名图库' })).toBeVisible();
  await expect(page.getByRole('button', { name: '删除图库' })).toHaveCount(0);
  await expect(page.getByText('/photos', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('1 位成员')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.goto('/settings/storage');
  const disk = page.getByRole('region', { name: '存储位置' }).getByRole('listitem');
  await expect(disk).toContainText('可用 · 可写 · 剩余');
  await expect(disk).toContainText('默认');
  await page.goto('/settings/sources');
  await expect(page.getByText(/Default/).first()).toBeVisible();
});

test('managed owner confirms the library name and retains originals by default', async ({
  page,
}) => {
  await mockApi(page);
  const name = '小明的旅行图库';
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: {
          username: 'owner',
          role: 'OWNER',
          systemAdmin: false,
          userId: 2,
          libraryId: 2,
          managed: true,
        },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.route('**/api/v1/libraries', (route) =>
    route.fulfill({
      json: {
        currentId: 2,
        libraries: [
          {
            id: 2,
            name,
            role: 'OWNER',
            memberCount: 1,
            sources: [{ label: 'Travel', managed: true, enabled: true }],
          },
        ],
      },
    }),
  );
  await page.route('**/api/v1/libraries/deletion-preview', (route) =>
    route.fulfill({ json: { name, photos: 4, albums: 2, members: 1, managed: true, busy: false } }),
  );
  await page.route('**/api/v1/libraries/current', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto('/settings/libraries');
  await expect(page.getByRole('link', { name: '存储位置', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '删除图库' }).click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: '删除图库' });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('textbox').fill(name);
  const deletion = page.waitForRequest(
    (request) => request.method() === 'DELETE' && request.url().endsWith('/libraries/current'),
  );
  await confirm.click();
  expect((await deletion).postDataJSON()).toEqual({ name, deleteManaged: false });
  await expect(page).toHaveURL(/\/photos$/);
});

test('existing accounts confirm invitations before joining and switching libraries', async ({
  page,
}) => {
  await mockApi(page);
  const token = 'c'.repeat(64);
  let joined = false;
  await page.route('**/api/v1/auth/invitation', (route) =>
    route.fulfill({ json: { name: 'Travel', role: 'EDITOR' } }),
  );
  await page.route('**/api/v1/auth/join', (route) => {
    expect(route.request().postDataJSON()).toEqual({ token });
    joined = true;
    return route.fulfill({ json: { libraryId: 2 } });
  });
  await page.goto(`/invite#${token}`);
  await expect(page.getByText('使用账户「owner」加入')).toBeVisible();
  expect(joined).toBe(false);
  await page.getByRole('button', { name: '确认加入' }).click();
  await expect(page).toHaveURL(/\/photos$/);
  expect(joined).toBe(true);
});

test('anonymous shares load without mounting the private shell', async ({ page }) => {
  const token = 's'.repeat(43);
  const paths: string[] = [];
  await page.route('**/api/v1/**', (route) => {
    const request = route.request();
    paths.push(new URL(request.url()).pathname);
    return route.fulfill({ json: { title: 'Trip', photos: [] } });
  });
  await page.goto(`/shared#${token}`);
  await expect(page.getByRole('heading', { name: 'Trip' })).toBeVisible();
  await expect(page.locator('[data-slot="shell-bar"]')).toHaveCount(0);
  expect(new Set(paths)).toEqual(new Set(['/api/v1/public/shared']));
});

test('an invitation supports registration without exposing a private library first', async ({
  page,
}) => {
  await mockApi(page);
  const token = 'a'.repeat(64);
  let joined = false;
  const session = () => ({
    setupRequired: false,
    user: joined
      ? { username: 'guest', role: 'VIEWER', systemAdmin: false, userId: 2, libraryId: 1 }
      : null,
    expiresAt: joined ? new Date(Date.now() + 3600000).toISOString() : null,
  });
  await page.route('**/api/v1/auth/session', (route) => route.fulfill({ json: session() }));
  await page.route('**/api/v1/auth/invitation', (route) =>
    route.fulfill({ json: { name: 'Family', role: 'VIEWER' } }),
  );
  await page.route('**/api/v1/auth/join', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      token,
      registration: { username: 'guest', password: 'testing user registration' },
    });
    joined = true;
    return route.fulfill({ json: session() });
  });
  await page.goto(`/invite#${token}`);
  await expect(page.getByText(/受邀加入「Family」/)).toBeVisible();
  await expect(page.locator('[data-slot="shell-bar"]')).toHaveCount(0);
  await page.getByLabel('用户名', { exact: true }).fill('guest');
  await page.getByLabel('密码', { exact: true }).fill('testing user registration');
  await page.getByRole('button', { name: '注册并加入' }).click();
  await expect(page).toHaveURL(/\/photos$/);
  await expect(page.getByRole('button', { name: '上传照片' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '照片 p0000001' })).toBeVisible();
});

test('favorites can be added and removed by a viewer without editing the library', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false, userId: 2, libraryId: 1 },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto('/photos');
  await page.getByRole('button', { name: /添加到收藏.*p0000001/ }).click();
  await expect(page.getByRole('button', { name: /取消收藏.*p0000001/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.goto('/favorites');
  await expect(page.locator('[data-photo-id]')).toHaveCount(1);
  await page.getByRole('button', { name: /取消收藏.*p0000001/ }).click();
  await expect(page.getByRole('heading', { name: '还没有收藏的照片' })).toBeVisible();
});

test('browser preferences survive account switches without crossing accounts', async ({ page }) => {
  await mockApi(page);
  let userId = 2;
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: {
          username: `guest${userId}`,
          role: 'VIEWER',
          systemAdmin: false,
          userId,
          libraryId: 1,
        },
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    }),
  );
  await page.goto('/settings/appearance');
  await page.getByRole('radio', { name: '纯色' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-material', 'solid');
  userId = 3;
  await page.reload();
  await expect(page.getByRole('radio', { name: '纯色' })).not.toBeChecked();
  userId = 2;
  await page.reload();
  await expect(page.getByRole('radio', { name: '纯色' })).toBeChecked();
});

test('username changes validate, retain edits on conflict and update the signed-in account', async ({
  page,
}) => {
  await mockApi(page);
  const currentPassword = 'old test password';
  await page.route('**/api/v1/auth/change-username', (route) => {
    const body = route.request().postDataJSON();
    if (body.newUsername === 'taken')
      return route.fulfill({ status: 409, json: { error: { code: 'CONFLICT' } } });
    expect(body).toEqual({ currentPassword, newUsername: 'DayR.Test' });
    return route.fulfill({
      json: {
        setupRequired: false,
        user: { username: body.newUsername, role: 'OWNER', systemAdmin: true },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    });
  });
  await page.goto('/settings/account');
  const account = page.getByRole('region', { name: '账户' });
  await expect(account.locator('input')).toHaveCount(0);
  const edit = account.getByRole('button', { name: '修改用户名' });
  await edit.click();
  const dialog = page.getByRole('dialog', { name: '修改用户名' });
  const name = dialog.getByLabel('新用户名');
  const save = dialog.getByRole('button', { name: '保存' });
  await expect(name).toHaveValue('owner');
  const current = dialog.getByLabel('当前密码');
  await save.click();
  await expect(current).toBeFocused();
  await expect(current).toHaveAccessibleDescription('请填写「当前密码」。');
  await current.fill(currentPassword);
  for (const value of ['owner', 'bad name', 'taken']) {
    await name.fill(value);
    await save.click();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
  }
  await expect(name).toHaveAccessibleDescription(/已被使用/);
  await current.fill('another test password');
  await expect(name).toHaveAccessibleDescription(/已被使用/);
  await current.fill(currentPassword);
  await name.fill('DayR.Test');
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(account.locator('dd').first()).toHaveText('DayR.Test');
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(dialog.getByLabel('当前密码')).toHaveValue('');
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toHaveCount(0);
});

test('account validates password changes, handles errors and clears private state on success', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: {
          language: 'en',
          material: 'solid',
          sessionOwner: 'owner',
          recentPhotoSearches: ['private search'],
        },
        version: 0,
      }),
    );
  });
  const currentPassword = 'old test password';
  const newPassword = 'new password';
  const responses = [
    { status: 400, json: { error: { code: 'INVALID_CURRENT_PASSWORD' } } },
    { status: 400, json: { error: { code: 'VALIDATION_ERROR' } } },
    { status: 429, json: { error: { code: 'RATE_LIMITED' } } },
    { status: 204 },
  ];
  await page.route('**/api/v1/auth/change-password', (route) => {
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(request.headers()['x-dayr-request']).toBe('1');
    expect(request.postDataJSON()).toEqual({ currentPassword, newPassword });
    return route.fulfill(responses.shift()!);
  });
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Account' }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  const account = page.getByRole('region', { name: 'Account' });
  await expect(account.locator('dd')).toHaveText(['owner', 'Owner', 'Yes']);
  await expect(account.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await account.getByRole('button', { name: 'Change password' }).click();
  const dialog = page.getByRole('dialog', { name: 'Change password' });
  await expect(dialog.getByText(/all devices/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  const submit = dialog.getByRole('button', { name: 'Save' });
  const next = dialog.getByLabel('New password', { exact: true });
  const confirm = dialog.getByLabel('Confirm new password');
  await dialog.getByLabel('Current password').fill(currentPassword);
  for (const value of ['a'.repeat(11), 'a'.repeat(129), currentPassword]) {
    await next.fill(value);
    await confirm.fill(value);
    await submit.click();
    await expect(next).toBeFocused();
    await expect(next).toHaveAttribute('aria-invalid', 'true');
  }
  await next.fill(newPassword);
  await submit.click();
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveAccessibleDescription("The new passwords don't match.");
  await next.fill('another test password');
  await expect(confirm).toHaveAttribute('aria-invalid', 'false');
  await next.fill(newPassword);
  await confirm.fill(newPassword);
  for (const message of [/Incorrect current password/, /Invalid request/, /Too many requests/]) {
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText(message);
  }
  await submit.click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(/Password changed/)).toBeVisible();
  await expect(page).toHaveURL(/\/photos$/);
  expect(await page.evaluate(() => localStorage.getItem('day-r-preferences'))).not.toContain(
    'private search',
  );
});

test('viewers can open account settings and an expired password change returns to sign-in', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    }),
  );
  await page.route('**/api/v1/auth/change-password', (route) => route.fulfill({ status: 401 }));
  await page.goto('/settings/account');
  await expect(page.getByRole('link', { name: '账户' })).toHaveAttribute('aria-current', 'page');
  const account = page.getByRole('region', { name: '账户' });
  await expect(account.locator('dd')).toHaveText(['guest', '查看者', '否']);
  await account.getByRole('button', { name: '修改密码' }).click();
  const dialog = page.getByRole('dialog', { name: '修改密码' });
  await dialog.getByLabel('当前密码').fill('old test password');
  await dialog.getByLabel('新密码', { exact: true }).fill('new test password');
  await dialog.getByLabel('确认新密码').fill('new test password');
  await dialog.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  await expect(account).toHaveCount(0);
  await expect(page.getByText(/密码已修改/)).toHaveCount(0);
});

test('returns to sign-in at the session deadline without waiting for a private request', async ({
  page,
}) => {
  const now = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: now });
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false },
        expiresAt: new Date(now.getTime() + 60_000).toISOString(),
      },
    }),
  );
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: '照片 p0000001' })).toBeVisible();
  await expect(page.getByRole('button', { name: '上传照片' })).toHaveCount(0);
  await page.clock.fastForward(61_000);
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  await expect(page.getByRole('button', { name: '照片 p0000001' })).toHaveCount(0);
});

test('claims once, restores the session, signs out and signs in without exposing private data', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await mockApi(page);
  let setupRequired = true;
  let signedIn = false;
  const privateRequests: string[] = [];
  const credentials = { username: 'library.owner', password: 'password for mock only' };
  const code = '0123456789abcdef0123456789abcdef';
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/v1/') && !path.startsWith('/api/v1/auth/'))
      privateRequests.push(path);
  });
  await page.route('**/api/v1/auth/*', async (route) => {
    const request = route.request();
    const action = new URL(request.url()).pathname.split('/').at(-1);
    if (action !== 'session') {
      expect(request.method()).toBe('POST');
      expect(request.headers()['x-dayr-request']).toBe('1');
      if (action === 'logout') {
        signedIn = false;
        return route.fulfill({ status: 204 });
      }
      expect(action).toBe(setupRequired ? 'setup' : 'login');
      expect(request.postDataJSON()).toEqual(
        setupRequired ? { ...credentials, code } : credentials,
      );
      setupRequired = false;
      signedIn = true;
    }
    return route.fulfill({
      json: {
        setupRequired,
        user: signedIn
          ? { username: credentials.username, role: 'OWNER', systemAdmin: true }
          : null,
        expiresAt: signedIn ? new Date(Date.now() + 3600_000).toISOString() : null,
      },
    });
  });

  await page.goto('/settings');
  await page.getByRole('button', { name: 'English' }).click();
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await expect(page.getByLabel('Setup code')).toBeFocused();
  await expect(page.getByLabel('Setup code')).toHaveAccessibleDescription(
    'Enter a value for “Setup code”.',
  );
  await page.getByLabel('Setup code').fill('bad');
  await page.getByRole('button', { name: 'Create administrator' }).click();
  await expect(page.getByLabel('Setup code')).toHaveAccessibleDescription(
    /32-character hexadecimal code/,
  );
  await page.getByLabel('Setup code').fill(code);
  await page.getByLabel('Username').fill(credentials.username);
  await page.getByLabel('Password').fill(credentials.password);
  expect(privateRequests).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button', { name: 'Create administrator' }).click();
  const logout = page.getByRole('button', { name: 'Sign out' });
  await expect(logout).toBeVisible();
  await page.reload();
  await logout.click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Setup code')).toHaveCount(0);
  await expect(page.locator('[data-slot="shell-bar"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Username')).toHaveAccessibleDescription(
    'Enter a value for “Username”.',
  );
  await page.getByLabel('Username').fill(credentials.username);
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Password')).toHaveAccessibleDescription('Use 12-128 characters.');
  await page.getByLabel('Password').fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('[data-slot="shell-bar"]')).toBeVisible();
});

test('viewer cannot open sources, and an expired session removes private state', async ({
  page,
}) => {
  await mockApi(page);
  await page.route('**/api/v1/auth/session', (route) =>
    route.fulfill({
      json: {
        setupRequired: false,
        user: { username: 'guest', role: 'VIEWER', systemAdmin: false },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    }),
  );
  await page.addInitScript(() => {
    localStorage.setItem(
      'day-r-preferences',
      JSON.stringify({
        state: { sessionOwner: 'guest', recentPhotoSearches: ['private search'] },
        version: 0,
      }),
    );
  });
  await page.goto('/settings/sources');
  await expect(page.getByRole('alert').filter({ hasText: /权限/ })).toBeVisible();
  await expect(page.getByRole('link', { name: '内容源' })).toHaveCount(0);
  await page.route('**/api/v1/photos?*', (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: 'UNAUTHORIZED', message: 'Expired' } },
    }),
  );
  await page.goto('/photos');
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('day-r-preferences'))).not.toContain(
    'private search',
  );
});
