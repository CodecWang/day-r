import { expect, test } from '@playwright/test';

import { dispatchModifiedKey, installMotionClock } from './support/helpers';
import { mockApi } from './support/mock-api';

test('viewer ratings keep repeated stars and clear only with zero', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  await viewer.focus();
  await page.keyboard.press('i');
  const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
  const feedback = viewer.locator('[data-slot="viewer-rating"]');
  await expect(details).toBeVisible();
  await expect(viewer.locator('[data-slot="viewer-stage"]')).toHaveCSS('width', '960px');
  await viewer.focus();
  for (const value of [1, 2, 3, 4, 5]) {
    await page.keyboard.press(String(value));
    await expect(feedback).toHaveAttribute('data-rating', String(value));
    await expect(feedback).toHaveAttribute('aria-busy', 'false');
    await expect(feedback.locator('svg')).toHaveCount(5);
    const feedbackBounds = await feedback.boundingBox();
    expect(feedbackBounds!.x + feedbackBounds!.width / 2).toBeCloseTo(480, 0);
    await expect(details.getByRole('radio', { name: `${value} 星`, exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.keyboard.press(String(value));
    await expect(feedback).toHaveAttribute('data-rating', String(value));
    await expect(feedback).toHaveAttribute('aria-busy', 'false');
    await page.keyboard.press('0');
    await expect(feedback).toHaveAttribute('data-rating', '0');
    await expect(feedback).toHaveAttribute('aria-busy', 'false');
    await expect(feedback).toContainText('未评分');
    await expect(details.locator('[aria-checked="true"]')).toHaveCount(0);
  }
  await expect(feedback).toHaveCount(0);
  await details.getByRole('radio', { name: '3 星', exact: true }).click();
  await expect(details.getByRole('radio', { name: '3 星', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(feedback).toHaveCount(0);
  await details.getByRole('button', { name: '添加标签', exact: true }).click();
  await details.getByPlaceholder('搜索标签').pressSequentially('012345');
  await expect(feedback).toHaveCount(0);
  await expect(details.getByPlaceholder('搜索标签')).toHaveValue('012345');
  await details.getByPlaceholder('搜索标签').press('Escape');
  await expect(details.getByRole('radio', { name: '3 星', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('viewer ratings expire after 1.5 seconds without motion or waking the header', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  const header = viewer.locator('header');
  const counter = viewer.locator('[data-slot="viewer-counter"]');
  const feedback = viewer.locator('[data-slot="viewer-rating"]');
  const settleRating = async () => {
    let elapsed = 0;
    await expect
      .poll(async () => {
        await page.clock.runFor(1);
        elapsed++;
        return feedback.getAttribute('aria-busy');
      })
      .toBe('false');
    return elapsed;
  };
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  await viewer.focus();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.mouse.move(600, 400);
  await page.clock.runFor(3000);
  await expect(header).toHaveCSS('opacity', '0');
  await expect(counter).toHaveCSS('opacity', '0');
  for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey', 'isComposing', 'repeat']) {
    await dispatchModifiedKey(viewer, '3', modifier);
    await expect(feedback).toHaveCount(0);
  }
  await page.keyboard.press('3');
  await expect(feedback).toHaveAttribute('data-rating', '3');
  const firstElapsed = await settleRating();
  await expect(header).toHaveAttribute('data-idle', 'true');
  await expect(header).toHaveCSS('opacity', '0');
  await expect(counter).toHaveCount(0);
  await page.clock.runFor(1000 - firstElapsed);
  await page.mouse.move(601, 400);
  await expect(header).toHaveCSS('opacity', '1');
  await expect(counter).toHaveCount(0);
  await page.clock.runFor(499);
  await expect(feedback).toHaveCount(1);
  await page.clock.runFor(1);
  await expect(feedback).toHaveCount(0);
  await expect(counter).toHaveCSS('opacity', '1');
  await page.clock.runFor(3000);
  await expect(counter).toHaveCSS('opacity', '0');
  await page.keyboard.press('5');
  const secondElapsed = await settleRating();
  await page.clock.runFor(1000 - secondElapsed);
  await page.keyboard.press('4');
  await expect(feedback).toHaveAttribute('data-rating', '4');
  const thirdElapsed = await settleRating();
  await page.clock.runFor(1499 - thirdElapsed);
  await expect(feedback).toHaveCount(1);
  await page.clock.runFor(1);
  await expect(feedback).toHaveCount(0);
  await expect(counter).toHaveCSS('opacity', '0');
  await page.keyboard.press('2');
  await expect(feedback).toHaveAttribute('data-rating', '2');
  await page.keyboard.press('ArrowRight');
  await expect(feedback).toHaveCount(0);
  await expect(page).toHaveURL(/photo=p0000002/);
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/photo=p0000001/);
  await expect(feedback).toHaveCount(0);
});

test('viewer ratings fade quickly in and slowly out before restoring the counter', async ({
  page,
}) => {
  await installMotionClock(page);
  await mockApi(page);
  await page.goto('/photos');
  await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
  await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
    'data-resolution',
    'lg',
  );
  await viewer.focus();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
  const samples = viewer.evaluate(
    (element) =>
      new Promise<{ elapsed: number; opacity: number; visible: boolean; counter: boolean }[]>(
        (resolve) => {
          element.addEventListener(
            'keydown',
            () => {
              const start = performance.now();
              const frames: {
                elapsed: number;
                opacity: number;
                visible: boolean;
                counter: boolean;
              }[] = [];
              const sample = () => {
                const feedback = element.querySelector('[data-slot="viewer-rating"]');
                const elapsed = performance.now() - start;
                frames.push({
                  elapsed,
                  opacity: feedback ? Number(getComputedStyle(feedback).opacity) : 0,
                  visible: feedback?.getAttribute('data-visible') === 'true',
                  counter: !!element.querySelector('[data-slot="viewer-counter"]'),
                });
                if (elapsed > 2200) resolve(frames);
                else requestAnimationFrame(sample);
              };
              requestAnimationFrame(sample);
            },
            { once: true },
          );
          element.setAttribute('data-rating-sampling', 'ready');
        },
      ),
  );
  await expect(viewer).toHaveAttribute('data-rating-sampling', 'ready');
  await page.keyboard.press('3');
  await page.clock.runFor(2300);
  const frames = await samples;
  expect(frames.some((frame) => frame.visible && frame.opacity > 0 && frame.opacity < 1)).toBe(
    true,
  );
  expect(frames.find((frame) => frame.opacity === 1)!.elapsed).toBeLessThan(200);
  const fading = frames.filter((frame) => !frame.visible && !frame.counter);
  expect(fading[0].elapsed).toBeGreaterThanOrEqual(1500);
  expect(fading[0].elapsed).toBeLessThan(1600);
  expect(fading.some((frame) => frame.opacity > 0 && frame.opacity < 1)).toBe(true);
  const restored = frames.find((frame) => frame.counter && frame.elapsed > 1500)!;
  expect(restored.elapsed - fading[0].elapsed).toBeGreaterThanOrEqual(300);
  expect(restored.elapsed - fading[0].elapsed).toBeLessThan(450);
  await expect(viewer.locator('[data-slot="viewer-counter"]')).toHaveCSS('opacity', '1');
});

for (const initialRating of [null, 4]) {
  test(`viewer ratings update optimistically and roll back from ${initialRating} without spinners`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const mock = await mockApi(page);
    mock.setPhotoTags('p0000001', ['tag00001']);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let fail = true;
    await page.route('**/api/v1/photos/p0000001/attributes', async (route) => {
      if (fail) {
        await gate;
        await route.fulfill({
          status: 500,
          json: { error: { code: 'FAILED', message: 'Rating unavailable' } },
        });
      } else await route.fallback();
    });
    try {
      await page.goto('/photos');
      await page.evaluate(async (rating) => {
        await fetch('/api/v1/photos/attributes', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ photoIds: ['p0000001'], rating }),
        });
      }, initialRating);
      await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
      const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
      await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
        'data-resolution',
        'lg',
      );
      await viewer.focus();
      await page.keyboard.press('i');
      const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
      await expect(details).toBeVisible();
      await viewer.focus();
      await page.keyboard.press(initialRating === null ? '4' : '0');
      const feedback = viewer.locator('[data-slot="viewer-rating"]');
      const rating = details.getByRole('radio', { name: '4 星', exact: true });
      await expect(feedback).toHaveAttribute('aria-busy', 'true');
      await expect(feedback.locator('svg')).toHaveCount(5);
      await expect(feedback).toContainText(initialRating === null ? '4 星' : '未评分');
      await expect(rating).toHaveAttribute('aria-checked', String(initialRating === null));
      await expect(rating).toBeDisabled();
      await expect(feedback).toHaveCount(0);
      await expect(viewer.locator('svg.animate-spin')).toHaveCount(0);
      release();
      const error = viewer.getByRole('alert');
      await expect(error).toContainText('无法保存照片');
      await expect(rating).toHaveAttribute('aria-checked', String(initialRating === 4));
      await expect(details).toContainText('旅行');
      fail = false;
      await error.getByRole('button', { name: '重试', exact: true }).click();
      await expect(error).toHaveCount(0);
      await expect(rating).toHaveAttribute('aria-checked', String(initialRating === null));
      await expect(rating).toBeEnabled();
      await expect(feedback).toHaveCount(0);
      await page.reload();
      await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
        'data-resolution',
        'lg',
      );
      await viewer.focus();
      await page.keyboard.press('i');
      await expect(rating).toHaveAttribute('aria-checked', String(initialRating === null));
    } finally {
      release();
    }
  });
}

test('viewer ratings keep delayed failures and retries bound to the original photo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApi(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = true;
  let attempts = 0;
  await page.route('**/api/v1/photos/p0000001/attributes', async (route) => {
    attempts++;
    if (fail) {
      await gate;
      await route.fulfill({
        status: 500,
        json: { error: { code: 'FAILED', message: 'Rating unavailable' } },
      });
    } else await route.fallback();
  });
  try {
    await page.goto('/photos');
    await page.getByRole('button', { name: '照片 p0000001', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: '照片信息', exact: true });
    const feedback = viewer.locator('[data-slot="viewer-rating"]');
    await expect(viewer.locator('[data-viewer-image="p0000001"]')).toHaveAttribute(
      'data-resolution',
      'lg',
    );
    await page.keyboard.press('4');
    await expect(feedback).toHaveAttribute('aria-busy', 'true');
    await expect.poll(() => attempts).toBe(1);
    await page.keyboard.press('4');
    expect(attempts).toBe(1);
    await page.keyboard.press('ArrowRight');
    await expect(feedback).toHaveCount(0);
    await expect(viewer.locator('[data-viewer-image="p0000002"]')).toBeVisible();
    release();
    const error = viewer.getByRole('alert');
    await expect(error).toContainText('p0000001');
    await expect(error).toContainText('无法保存照片');
    fail = false;
    await error.getByRole('button', { name: '重试', exact: true }).click();
    await expect(error).toHaveCount(0);
    await expect(feedback).toHaveCount(0);
    await viewer.focus();
    await page.keyboard.press('i');
    const details = viewer.getByRole('complementary', { name: '照片信息', exact: true });
    await expect(details).toBeVisible();
    await expect(details.locator('[aria-checked="true"]')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(details.getByRole('radio', { name: '4 星', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(feedback).toHaveCount(0);
    expect(attempts).toBe(2);
  } finally {
    release();
  }
});
