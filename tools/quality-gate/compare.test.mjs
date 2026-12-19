import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import budgets from './budgets.json' with { type: 'json' };
import { deferredIndexes, dynamicFiles } from './chunks.mjs';
import { compare, summary } from './compare.mjs';
import { contracts } from './contracts.mjs';

const baseSha = 'a'.repeat(40);
const mergeSha = 'b'.repeat(40);
const base = {
  sha: baseSha,
  js: [350 * 1024, 200 * 1024],
  deferredJs: [],
  css: [20 * 1024],
  pages: Object.fromEntries(Object.keys(budgets.pagesKiB).map((path) => [path, 480 * 1024])),
};
const passed = Object.fromEntries(Object.keys(contracts).map((name) => [name, true]));
const run = (snapshot, changes) =>
  compare(base, { ...base, sha: mergeSha, contracts: passed, ...snapshot }, baseSha, mergeSha, {
    assets: [],
    dependencies: [],
    ...changes,
  });

test('growth uses inclusive byte boundaries before rounding, regardless of chunk order', () => {
  for (const [delta, level] of [
    [8191, 'PASS'],
    [8192, 'WARN'],
    [20480, 'REVIEW'],
    [51200, 'FAIL'],
  ]) {
    assert.equal(run({ js: [base.js[1], base.js[0] + delta] }).level, level);
  }
});

test('absolute ceilings catch gradual growth and cannot downgrade a failure', () => {
  const pages = { ...base.pages, '/photos': 550 * 1024 };
  assert.equal(
    compare(
      { ...base, pages },
      { ...base, pages, sha: mergeSha, contracts: passed },
      baseSha,
      mergeSha,
      { assets: [], dependencies: [] },
    ).level,
    'REVIEW',
  );
  assert.equal(run({ pages }, { policy: true }).level, 'FAIL');
});

test('only manifest-declared JS absent from every page load is on demand', (t) => {
  const app = mkdtempSync(join(tmpdir(), 'dayr-gate-'));
  t.after(() => rmSync(app, { recursive: true, force: true }));
  const urls = ['shared', 'feature', 'other-route', 'prefetch'].map(
    (name) => `/_next/static/chunks/${name}.js`,
  );
  assert.deepEqual(deferredIndexes(urls, dynamicFiles(app), new Set()), []);
  const dir = join(app, 'example', 'page');
  mkdirSync(dir, { recursive: true });
  const manifest = join(dir, 'react-loadable-manifest.json');
  writeFileSync(
    manifest,
    JSON.stringify({
      12: {
        files: ['static/chunks/shared.js', 'static/chunks/feature.js', 'static/chunks/style.css'],
      },
      13: { files: ['static/chunks/feature.js', 'static/chunks/prefetch.js'] },
    }),
  );
  assert.deepEqual(deferredIndexes(urls, dynamicFiles(app), new Set([urls[0], urls[3]])), [1]);
  writeFileSync(manifest, '{"12":{}}');
  assert.throws(() => dynamicFiles(app), /Invalid dynamic import manifest/);
});

test('large deferred modules require approval without masking core, page or contract failures', () => {
  const lazy = { js: [...base.js, 310 * 1024], deferredJs: [2] };
  const report = run(lazy);
  assert.equal(report.level, 'REVIEW');
  assert.match(summary(report), /On-demand JS: \+310\.00 KiB/);
  assert.equal(report.rows.find(({ name }) => name === 'Core JS').after, 550 * 1024);
  assert.equal(report.rows.find(({ name }) => name === 'All JS').after, 860 * 1024);
  assert.equal(run({ ...lazy, deferredJs: [] }).level, 'FAIL');
  assert.equal(run({ ...lazy, js: [...lazy.js, 50 * 1024] }).level, 'FAIL');
  assert.equal(run({ ...lazy, pages: { ...base.pages, '/photos': 515 * 1024 } }).level, 'FAIL');
  assert.equal(
    run({ ...lazy, contracts: { ...passed, [Object.keys(contracts)[0]]: false } }).level,
    'FAIL',
  );
});

test('rejects missing, ambiguous or impossible deferred chunk claims', () => {
  for (const deferredJs of [undefined, [-1], [2], [0.1], [1, 1], [0, 1]]) {
    assert.throws(() => run({ deferredJs }), /deferred JS|Missing core JS/);
  }
  assert.throws(() => run({ deferredJs: [1] }), /Invalid page/);
});

test('reviews on-demand rank growth even when another lazy chunk shrinks by the same amount', () => {
  const snapshot = { ...base, js: [...base.js, 240 * 1024, 40 * 1024], deferredJs: [2, 3] };
  const candidate = {
    ...snapshot,
    sha: mergeSha,
    contracts: passed,
    js: [...base.js, 180 * 1024, 100 * 1024],
  };
  const report = compare(snapshot, candidate, baseSha, mergeSha, { assets: [], dependencies: [] });
  assert.equal(report.level, 'REVIEW');
  assert.match(summary(report), /Largest on-demand JS increase \(rank 2\): \+60\.00 KiB/);
  assert.equal(
    compare(snapshot, { ...candidate, js: snapshot.js }, baseSha, mergeSha, {
      assets: [],
      dependencies: [],
    }).level,
    'PASS',
  );
});

test('counts every stylesheet toward the absolute core budget and keeps CSS hard failures', () => {
  const high = { ...base, js: [660 * 1024, 300 * 1024], deferredJs: [1] };
  const candidate = { ...high, sha: mergeSha, contracts: passed };
  const changes = { assets: [], dependencies: [] };
  assert.match(
    summary(compare(high, candidate, baseSha, mergeSha, changes)),
    /Core JS \+ CSS reached its 680 KiB/,
  );
  assert.equal(
    compare(high, { ...candidate, css: [35 * 1024] }, baseSha, mergeSha, changes).level,
    'FAIL',
  );
});

test('the report explains approval before listing warnings, metrics and passed contracts', () => {
  const report = run({ js: [base.js[0] + 25 * 1024, base.js[1]], css: [23 * 1024] });
  const markdown = summary(report);
  assert.match(markdown, /REVIEW.*JS: \+25\.00 KiB \(threshold 20 KiB\)/);
  assert.match(markdown, /WARN.*CSS: \+3\.00 KiB \(threshold 2 KiB\)/);
  assert(markdown.indexOf('JS: +25') < markdown.indexOf('| Gzip KiB'));
  assert(markdown.includes(Object.keys(passed)[0]));
});

test('small routes use a noise floor before relative regression checks', () => {
  const small = { ...base, pages: { ...base.pages, '/photos': 40 * 1024 } };
  for (const [delta, level] of [
    [2, 'PASS'],
    [3, 'REVIEW'],
    [4, 'FAIL'],
  ]) {
    const candidate = {
      ...small,
      sha: mergeSha,
      contracts: passed,
      pages: { ...small.pages, '/photos': (40 + delta) * 1024 },
    };
    const result = compare(small, candidate, baseSha, mergeSha, { assets: [], dependencies: [] });
    assert.equal(result.level, level);
    if (delta === 3) assert.match(summary(result), /photos: \+7\.50% \(threshold 5%\)/);
  }
});

test('a failed contract cannot be approved; incomplete or stale snapshots are rejected', () => {
  const contracts = { ...passed, [Object.keys(passed)[0]]: false };
  assert.equal(run({ contracts }, { policy: true }).level, 'FAIL');
  assert.throws(() => run({ contracts: {} }), /Missing contract/);
  assert.throws(() => run({ sha: baseSha }), /commit/);
  assert.throws(() => run({ pages: {} }), /Invalid page/);
  assert.throws(() => run({ css: [] }), /Invalid css/);
});

test('policy changes need review; distinguish production and development additions', () => {
  const addition = { name: 'lib', after: '^1.0.0' };
  assert.equal(run({}, { policy: true }).level, 'REVIEW');
  assert.equal(run({}, { dependencies: [addition] }).level, 'PASS');
  assert.equal(run({}, { dependencies: [{ ...addition, production: true }] }).level, 'WARN');
  assert.equal(run({}, { dependencies: [{ ...addition, pkg: 'sharp' }] }).level, 'REVIEW');
  assert.equal(run({}, { assets: ['model.onnx'] }).level, 'REVIEW');
});
