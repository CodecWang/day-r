import { expect, type Locator, type Page } from '@playwright/test';

export async function enterTouchSelection(page: Page) {
  await page.locator('main header').getByRole('button', { name: '更多操作', exact: true }).tap();
  await page.getByRole('menuitem', { name: '选择', exact: true }).tap();
}

export function tabKey(browserName: string) {
  return browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
}

export async function tabIntoScroller(scroller: Locator, browserName: string) {
  const keyboard = scroller.page().keyboard;
  await keyboard.press(tabKey(browserName));
  // Firefox includes the scrollable container itself in the tab order.
  if (await scroller.evaluate((element) => element === document.activeElement))
    await keyboard.press(tabKey(browserName));
}

export async function expectFieldContrast(control: Locator) {
  await expect(control).toHaveCSS('border-top-width', '1px');
  await expectContrast(control, 'border');
}

export async function expectContrast(control: Locator, part: 'text' | 'border' | 'fill' | 'focus') {
  const ratios = await control.evaluate((element, part) => {
    const surface = element.closest('.material-surface') ?? document.body;
    const panel = getComputedStyle(surface).backgroundColor;
    const field = getComputedStyle(element);
    const foreground = {
      text: field.color,
      border: field.borderTopColor,
      fill: field.backgroundColor,
      focus: field.getPropertyValue('--tw-ring-color'),
    }[part];
    // Composite the actual browser colors over both extremes and a dimmed white page.
    const ctx = document.createElement('canvas').getContext('2d')!;
    const paint = (color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (byte) => {
        const channel = byte / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return ['black', '#b3b3b3', 'white'].map((backdrop) => {
      paint(backdrop);
      const surfaceColor = paint(panel);
      const fill =
        part === 'text' || part === 'border' ? paint(field.backgroundColor) : surfaceColor;
      const background = part === 'text' ? fill : surfaceColor;
      const color = paint(foreground);
      return (Math.max(background, color) + 0.05) / (Math.min(background, color) + 0.05);
    });
  }, part);
  expect(Math.min(...ratios), `${part} contrast on ${control}`).toBeGreaterThanOrEqual(
    part === 'text' ? 4.5 : 3,
  );
}

export async function loadAllPhotoPages(page: Page, count: number) {
  const photos = page.getByRole('button', { name: /^照片 p/ });
  await expect(photos.first()).toBeVisible();
  await expect
    .poll(async () => {
      const loaded = await photos.count();
      if (loaded < count) await photos.last().scrollIntoViewIfNeeded();
      return loaded;
    })
    .toBe(count);
}

export async function expectCenteredIllustration(
  page: Page,
  topControl = page.locator('main header').first(),
) {
  const empty = page.locator('[data-slot="empty"]:has([data-illustration])');
  await expect(empty).toBeVisible();
  await expect
    .poll(async () => {
      const top = await topControl.boundingBox();
      const bar = await page.locator('[data-slot="shell-bar"]').boundingBox();
      const content = await empty.evaluate((element) => {
        const first = element.firstElementChild!.getBoundingClientRect();
        const last = element.lastElementChild!.getBoundingClientRect();
        return { top: first.top, bottom: last.bottom };
      });
      return Math.abs(content.top - (top!.y + top!.height) - (bar!.y - content.bottom));
    })
    .toBeLessThanOrEqual(12);
}

export async function installMotionClock(page: Page) {
  // Native Web Animations don't follow Playwright's clock. Use Motion's RAF driver
  // only in tests that step through individual frames.
  await page.addInitScript(() => Reflect.deleteProperty(Element.prototype, 'animate'));
  await page.clock.install();
}

export async function sampleMotion<T>(
  page: Page,
  sample: () => Promise<T>,
  action: () => Promise<unknown>,
  start: 'before-action' | 'after-action' = 'before-action',
) {
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 500)));
  try {
    if (start === 'after-action') await action();
    const result = sample();
    if (start === 'before-action') await action();
    await page.clock.runFor(1100);
    return await result;
  } finally {
    await page.clock.resume();
  }
}

export async function sampleSurfaceMorph(
  page: Page,
  action: () => Promise<unknown>,
  {
    surfaceSelector = '[data-slot="toolbar-surface"]',
    panelSelector = '[data-toolbar-panel]',
    contentSelector = '[data-slot="toolbar-content"]',
    realtimeOpening = false,
  } = {},
) {
  const sample = () =>
    page.evaluate(
      async ({ surfaceSelector, panelSelector, contentSelector, realtimeOpening }) => {
        const frames: {
          sourceHeight: number;
          panelHeight: number;
          panelY: number;
          panelBottom: number;
          panelRight: number;
          panelCenterX: number;
          headingInset: number;
          closeInset: number;
          textScale: number;
          sourceOpacity: number;
          sourceScale: number;
          closeOutside: boolean;
          closeScale: number;
        }[] = [];
        let start = performance.now();
        while (performance.now() - start < 1000) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          const source = document.querySelector(surfaceSelector);
          const panel = document.querySelector(panelSelector);
          if (realtimeOpening && !panel && !frames.length) start = performance.now();
          const heading = panel?.querySelector('h2');
          const sourceContent = source?.parentElement?.querySelector<HTMLElement>(contentSelector);
          const close = panel
            ?.closest('[role="dialog"]')
            ?.querySelector<HTMLElement>('[data-slot="dialog-close"]');
          if (source && panel && heading && sourceContent) {
            const sourceBox = source.getBoundingClientRect();
            const panelBox = panel.getBoundingClientRect();
            frames.push({
              sourceHeight: sourceBox.height,
              panelHeight: panelBox.height,
              panelY: panelBox.y,
              panelBottom: panelBox.bottom,
              panelRight: panelBox.right,
              panelCenterX: panelBox.x + panelBox.width / 2,
              headingInset: heading.getBoundingClientRect().top - panelBox.top,
              closeInset: close ? close.getBoundingClientRect().top - panelBox.top : 0,
              textScale: heading.getBoundingClientRect().height / heading.offsetHeight,
              sourceOpacity: Number(getComputedStyle(sourceContent).opacity),
              sourceScale:
                sourceContent.getBoundingClientRect().height / sourceContent.offsetHeight,
              closeOutside:
                !!close &&
                Number(getComputedStyle(close.parentElement!).opacity) > 0.1 &&
                close.getBoundingClientRect().top < panelBox.top - 1,
              closeScale: close ? close.getBoundingClientRect().width / close.offsetWidth : 1,
            });
          }
        }
        return frames;
      },
      { surfaceSelector, panelSelector, contentSelector, realtimeOpening },
    );
  if (!realtimeOpening) return sampleMotion(page, sample, action);
  const result = sample();
  await action();
  return result;
}
