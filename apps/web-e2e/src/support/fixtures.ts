import { test } from '@playwright/test';

export const singleDensityTest = test.extend({ deviceScaleFactor: 1 });

export const touchTest = test.extend({ hasTouch: true });
