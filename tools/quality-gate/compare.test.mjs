import assert from 'node:assert/strict';
import test from 'node:test';

import budgets from './budgets.json' with { type: 'json' };
import { compare, summary } from './compare.mjs';
import { contracts } from './contracts.mjs';

const baseSha = 'a'.repeat(40);
const mergeSha = 'b'.repeat(40);
const base = {
  sha: baseSha,
  js: [350 * 1024, 200 * 1024],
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
