import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';

import { chromium, expect } from '@playwright/test';

import { mockApi } from '../../apps/web-e2e/src/support/mock-api.ts';
import budgets from './budgets.json' with { type: 'json' };
import { deferredIndexes, dynamicFiles } from './chunks.mjs';
import { contracts } from './contracts.mjs';

const [root, output, mode] = process.argv.slice(2);
assert(root && output && ['base', 'merge'].includes(mode), 'Expected ROOT OUTPUT base|merge');
const cwd = resolve(root, 'apps/web');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
const assets = new Map();
const dir = join(cwd, '.next/static');
for (const file of readdirSync(dir, { recursive: true })) {
  if (!/\.(js|css)$/.test(file)) continue;
  const data = readFileSync(join(dir, file));
  assets.set(`/_next/static/${file}`, gzipSync(data, { level: 9 }).length);
}
const jsUrls = [...assets.keys()].filter((name) => name.endsWith('.js'));
const cssUrls = [...assets.keys()].filter((name) => name.endsWith('.css'));
const requested = new Set();
const snapshot = {
  sha,
  js: jsUrls.map((url) => assets.get(url)),
  css: cssUrls.map((url) => assets.get(url)),
  pages: {},
  contracts: {},
};
const port = mode === 'base' ? '3211' : '3212';
const origin = `http://127.0.0.1:${port}`;

async function waitForServer(server) {
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.equal(server.exitCode, null, 'Next exited before becoming ready');
    try {
      const response = await fetch(`${origin}/photos`);
      assert.equal(response.status, 200);
      return;
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED') throw error;
      await wait(200);
    }
  }
  throw new Error('Production server did not become ready');
}

async function visit(browser, path, contract) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    locale: 'zh-CN',
  });
  page.setDefaultTimeout(10000);
  const writes = [];
  const failures = [];
  try {
    await mockApi(page, 30);
    page.on('pageerror', (error) => failures.push(error.message));
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (!contract && url.origin === origin && assets.has(url.pathname))
        requested.add(url.pathname);
      if (
        url.pathname.startsWith('/api/') &&
        !['GET', 'HEAD', 'OPTIONS'].includes(request.method())
      ) {
        writes.push({ method: request.method(), path: url.pathname, body: request.postData() });
      }
    });
    page.on('response', (response) => {
      if (response.url().startsWith(`${origin}/_next/static/`) && !response.ok())
        failures.push(`${response.status()} ${response.url()}`);
    });
    const response = await page.goto(origin + path);
    assert.equal(response?.status(), 200, path);
    await page.locator('[data-slot="shell-bar"]').waitFor();
    await page.waitForLoadState('networkidle');
    assert.deepEqual(writes, [], `Unexpected write while loading ${path}`);
    if (contract) {
      await contract(page, writes, expect);
    } else {
      const urls = await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .filter((entry) => ['script', 'link'].includes(entry.initiatorType))
          .map((entry) => new URL(entry.name).pathname)
          .filter((name) => name.startsWith('/_next/static/') && /\.(js|css)$/.test(name)),
      );
      const unique = [...new Set(urls)];
      for (const url of unique) requested.add(url);
      for (const ext of ['.js', '.css'])
        assert(
          unique.some((name) => name.endsWith(ext)),
          `${path}: missing ${ext}`,
        );
      snapshot.pages[path] = unique.reduce((sum, name) => {
        assert(assets.has(name), `Unknown resource: ${name}`);
        return sum + assets.get(name);
      }, 0);
    }
    assert.deepEqual(failures, []);
  } finally {
    await page.close();
  }
}

const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port],
  {
    cwd,
    stdio: 'inherit',
  },
);
try {
  await waitForServer(server);
  const browser = await chromium.launch();
  try {
    for (const path of Object.keys(budgets.pagesKiB)) await visit(browser, path);
    snapshot.deferredJs = deferredIndexes(
      jsUrls,
      dynamicFiles(join(cwd, '.next/server/app')),
      requested,
    );
    if (mode === 'merge') {
      for (const [name, contract] of Object.entries(contracts)) {
        try {
          await visit(browser, '/photos', contract);
          snapshot.contracts[name] = true;
        } catch (error) {
          console.error(`Contract failed: ${name}`, error);
          snapshot.contracts[name] = false;
        }
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  if (server.exitCode === null && !server.signalCode) {
    const exited = once(server, 'exit');
    server.kill('SIGTERM');
    await exited;
  }
}
writeFileSync(output, JSON.stringify(snapshot, null, 2));
console.log({ sha, pages: snapshot.pages, contracts: snapshot.contracts });
