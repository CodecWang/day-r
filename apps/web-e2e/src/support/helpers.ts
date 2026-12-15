import { expect, type Page } from '@playwright/test';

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

export async function sampleSurfaceMorph(
  page: Page,
  action: () => Promise<unknown>,
  {
    surfaceSelector = '[data-slot="toolbar-surface"]',
    panelSelector = '[data-toolbar-panel]',
    contentSelector = '[data-slot="toolbar-content"]',
  } = {},
) {
  const samples = page.evaluate(
    async ({ surfaceSelector, panelSelector, contentSelector }) => {
      const frames: {
        sourceHeight: number;
        panelHeight: number;
        panelY: number;
        panelBottom: number;
        panelRight: number;
        panelCenterX: number;
        textScale: number;
        sourceOpacity: number;
        sourceScale: number;
        closeOutside: boolean;
        closeScale: number;
      }[] = [];
      const start = performance.now();
      while (performance.now() - start < 1000) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const source = document.querySelector(surfaceSelector);
        const panel = document.querySelector(panelSelector);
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
            textScale: heading.getBoundingClientRect().height / heading.offsetHeight,
            sourceOpacity: Number(getComputedStyle(sourceContent).opacity),
            sourceScale: sourceContent.getBoundingClientRect().height / sourceContent.offsetHeight,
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
    { surfaceSelector, panelSelector, contentSelector },
  );
  await action();
  return samples;
}
