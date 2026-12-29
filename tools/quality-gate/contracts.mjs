import assert from 'node:assert/strict';

async function cancelDelete(page, writes, expect) {
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer).toBeFocused();
  // The base policy must cover both sides of the viewer's move-to-trash rename.
  const remove = viewer.getByRole('button', { name: /^(删除|移入回收站)$/ });
  await expect(remove).toBeEnabled();
  const label = await remove.getAttribute('aria-label');
  assert.ok(label);
  // The base policy runs against both the legacy and the new viewer bindings.
  const shortcuts = (await remove.getAttribute('aria-keyshortcuts'))?.split(' ');
  const key = ['Delete', 'd'].find((candidate) => shortcuts?.includes(candidate));
  assert.ok(key, 'Expected a move-to-trash keyboard shortcut');
  await viewer.press(key);
  const confirmation = page.getByRole('dialog', { name: label, exact: true });
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect(remove).toBeFocused();
  await remove.press('i');
  await viewer.getByRole('button', { name: '添加标签', exact: true }).click();
  const input = viewer.getByPlaceholder('搜索标签');
  await input.pressSequentially('id12345');
  await input.press('Delete');
  await expect(input).toHaveValue('id12345');
  await expect(confirmation).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  assert.deepEqual(writes, []);
}

async function retryRead(page, writes, expect) {
  const photo = '/api/v1/photos/p0000001';
  let failedRefresh = false;
  await page.route(`**${photo}`, async (route) => {
    if (writes.length && !failedRefresh) {
      failedRefresh = true;
      return route.fulfill({
        status: 404,
        json: { error: { code: 'NOT_FOUND', message: 'Simulated refresh failure' } },
      });
    }
    return route.fallback();
  });
  await page.getByRole('button', { name: '选择 p0000001', exact: true }).click();
  await page.getByRole('button', { name: '更多操作', exact: true }).click();
  await page.getByRole('menuitem', { name: '设置星级', exact: true }).click();
  const editor = page.getByRole('dialog', { name: '设置星级', exact: true });
  const stars = editor.getByRole('radio', { name: '4 星', exact: true });
  await expect(stars).toBeEnabled();
  assert.deepEqual(writes, [], 'Opening the editor must be read-only');
  await stars.click();
  const retry = editor.getByRole('button', { name: '重试', exact: true });
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(stars).toBeChecked();
  await editor.getByRole('button', { name: '完成', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  assert.deepEqual(
    writes.map((write) => ({ ...write, body: JSON.parse(write.body) })),
    [{ method: 'PATCH', path: `${photo}/attributes`, body: { rating: 4 } }],
  );
}

export const contracts = {
  'Delete cancellation and keyboard isolation': cancelDelete,
  'Rating saved once across read failure and retry': retryRead,
};
