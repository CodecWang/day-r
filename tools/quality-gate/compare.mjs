import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import budgets from './budgets.json' with { type: 'json' };
import { contracts } from './contracts.mjs';

const levels = ['PASS', 'WARN', 'REVIEW', 'FAIL'];
const kib = 1024;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const validSize = (value) => Number.isSafeInteger(value) && value > 0;

function checkSnapshot(snapshot, sha) {
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.equal(snapshot.sha, sha, 'Snapshot does not match checked-out commit');
  for (const key of ['js', 'css']) {
    const chunks = snapshot[key];
    assert(
      Array.isArray(chunks) && chunks.length && chunks.every(validSize),
      `Invalid ${key} sizes`,
    );
  }
  const total = sum(snapshot.js) + sum(snapshot.css);
  for (const path of Object.keys(budgets.pagesKiB)) {
    assert(
      validSize(snapshot.pages[path]) && snapshot.pages[path] <= total,
      `Invalid page: ${path}`,
    );
  }
}

export function compare(base, merge, baseSha, mergeSha, changes) {
  checkSnapshot(base, baseSha);
  checkSnapshot(merge, mergeSha);
  const rows = [];
  const reasons = [];
  let severity = 0;
  function note(level, message) {
    severity = Math.max(severity, level);
    reasons.push({ level: levels[level], message });
  }
  function metric(name, before, after, kind, limit) {
    const delta = (after - before) / kib;
    const percent = before ? ((after - before) * 100) / before : null;
    const thresholds = kind ? budgets.growthKiB[kind] : [];
    const sizeLevel = thresholds.filter((threshold) => delta >= threshold).length;
    const percentLevel =
      kind === 'page' && delta >= budgets.percentFloorKiB
        ? budgets.pageGrowthPercent.filter((threshold) => percent >= threshold).length
        : 0;
    let level = Math.max(sizeLevel, percentLevel);
    if (level > 0) {
      const reason =
        percentLevel > sizeLevel
          ? `+${percent.toFixed(2)}% (threshold ${budgets.pageGrowthPercent[level - 1]}%)`
          : `+${delta.toFixed(2)} KiB (threshold ${thresholds[level - 1]} KiB)`;
      note(level, `${name}: ${reason}`);
    }
    if (limit && after >= limit * kib) {
      level = Math.max(2, level);
      note(2, `${name} reached its ${limit} KiB absolute budget`);
    }
    severity = Math.max(severity, level);
    rows.push({ name, before, after, percent, level: levels[level] });
  }
  metric('JS', sum(base.js), sum(merge.js), 'js');
  metric('CSS', sum(base.css), sum(merge.css), 'css');
  metric(
    'Total',
    sum(base.js) + sum(base.css),
    sum(merge.js) + sum(merge.css),
    null,
    budgets.totalKiB,
  );
  const ranked = (snapshot) => snapshot.js.toSorted((a, b) => b - a);
  const oldChunks = ranked(base);
  const newChunks = ranked(merge);
  const growth = newChunks.map((size, i) => size - (oldChunks[i] ?? 0));
  const rank = growth.indexOf(Math.max(...growth));
  metric(`Largest JS increase (rank ${rank + 1})`, oldChunks[rank] ?? 0, newChunks[rank], 'chunk');
  for (const [path, limit] of Object.entries(budgets.pagesKiB)) {
    metric(path, base.pages[path], merge.pages[path], 'page', limit);
  }
  for (const name of Object.keys(contracts)) {
    assert.equal(typeof merge.contracts[name], 'boolean', `Missing contract: ${name}`);
    note(merge.contracts[name] ? 0 : 3, name);
  }
  if (changes.policy) note(2, 'Quality policy, workflow, owners or test fixture changed');
  for (const asset of changes.assets) note(2, `New or changed binary or large asset: ${asset}`);
  for (const { name, pkg, before, after, production } of changes.dependencies) {
    const added = before === undefined && after !== undefined;
    const level = added && budgets.reviewPackages.includes(pkg) ? 2 : added && production ? 1 : 0;
    note(level, `${name}: ${before ?? '—'} → ${after ?? '—'}`);
  }
  if (changes.lockfile) note(0, 'pnpm-lock.yaml changed; check transitive changes in the PR diff');
  return { baseSha, mergeSha, level: levels[severity], rows, reasons };
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

function dependencies(sha) {
  const entries = new Map();
  const files = git('ls-tree', '-rz', '--name-only', sha).split('\0');
  for (const file of files.filter((name) =>
    /^(?:(?:apps|libs)\/[^/]+\/)?package\.json$/.test(name),
  )) {
    const manifest = JSON.parse(git('show', `${sha}:${file}`));
    for (const section of [
      'dependencies',
      'optionalDependencies',
      'peerDependencies',
      'devDependencies',
    ]) {
      for (const [pkg, version] of Object.entries(manifest[section] ?? {})) {
        assert.equal(typeof version, 'string');
        entries.set(`${file} ${section} ${pkg}`, version);
      }
    }
  }
  return entries;
}

export function inspectChanges(base, merge) {
  const paths = git('diff', '--name-only', '--no-renames', '-z', base, merge)
    .split('\0')
    .filter(Boolean);
  const before = dependencies(base);
  const after = dependencies(merge);
  const changed = new Set(paths);
  const assets = [];
  for (const entry of git('ls-tree', '-rlz', merge).split('\0')) {
    if (!entry) continue;
    const file = entry.slice(entry.indexOf('\t') + 1);
    if (!changed.has(file)) continue;
    const size = Number(entry.slice(0, entry.indexOf('\t')).trim().split(/\s+/).at(-1));
    if (/\.(wasm|onnx|node)$/i.test(file) || size >= budgets.assetKiB * kib) assets.push(file);
  }
  return {
    policy: paths.some((path) =>
      /^(?:\.github\/(?:CODEOWNERS$|workflows\/|actions\/)|tools\/quality-gate\/|apps\/web-e2e\/src\/support\/mock-api\.ts$)/.test(
        path,
      ),
    ),
    lockfile: changed.has('pnpm-lock.yaml'),
    assets,
    dependencies: [...new Set([...before.keys(), ...after.keys()])]
      .filter((name) => before.get(name) !== after.get(name))
      .map((name) => ({
        name,
        pkg: name.split(' ').at(-1),
        before: before.get(name),
        after: after.get(name),
        production: !name.includes(' devDependencies '),
      })),
  };
}

export function summary(report) {
  const size = (bytes) => (bytes / kib).toFixed(2);
  const escape = (value) => value.replace(/[\r\n`<>]/g, ' ');
  const notes = (level) =>
    report.reasons
      .filter((reason) => reason.level === level)
      .map(({ message }) => `- **${level}** \`${escape(message)}\``);
  return [
    `## Quality gate: ${report.level}`,
    `Base \`${report.baseSha}\` → merge \`${report.mergeSha}\``,
    '',
    ...notes('FAIL'),
    ...notes('REVIEW'),
    ...notes('WARN'),
    '',
    '| Gzip KiB | Base | Merge | Delta | Change | Result |',
    '|---|---:|---:|---:|---:|---|',
    ...report.rows.map(
      ({ name, before, after, percent, level }) =>
        `| ${name} | ${size(before)} | ${size(after)} | ${size(after - before)} | ${percent === null ? 'new' : `${percent.toFixed(2)}%`} | ${level} |`,
    ),
    '',
    ...notes('PASS'),
    '',
    'No changes to direct dependencies unless listed above. See docs/architecture/quality-gate.md for budgets and approval rules.',
    '',
  ].join('\n');
}

if (import.meta.main) {
  const [, , base, dir] = process.argv;
  assert.match(base, /^[0-9a-f]{40}$/);
  const merge = git('rev-parse', 'HEAD').trim();
  const read = (name) => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
  const report = compare(read('base'), read('merge'), base, merge, inspectChanges(base, merge));
  const markdown = summary(report);
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `level=${report.level}\n`);
  if (report.level === 'FAIL') process.exitCode = 1;
}
