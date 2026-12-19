# Pull request quality gate

Changes targeting `main` must pass two independent checks: `CI / Required`
(the existing Nx suites) and `Quality Gate / Required` (cost and behavior).
The latter is a **decision**, not just an uploaded report. No approval can
turn a failed build, contract, invalid measurement or hard budget into a pass.

## Measurement

For each non-documentation PR, compare `pull_request.base.sha` with GitHub's
test merge commit, not the tip of the contributor branch. Build both trees
on one Ubuntu runner with Node 26, their own frozen pnpm installs and
`pnpm nx run web:build --skipNxCache`. Do not share build outputs. Use the
base revision's browser, mock API, measurement code, contracts and budgets.
The bootstrap PR introducing the gate has no such base files: use the proposed
policy once and require explicit approval. A separate job evaluates the
snapshots without installing or running the PR's application.

- Count all production JS and CSS under Next's static directory, compressing
  each file separately with gzip level 9. Sizes in budgets are KiB (1024 bytes).
- Partition JS **per build**, not by chunk name, size, dependency or route
  allowlist. A file counts as on-demand only when Next lists it in an App
  Router `react-loadable-manifest.json` **and** none of the measured page
  loads requests it. Prefetch, worker requests and shared initial scripts
  take precedence over the manifest. Everything else is core, including
  unvisited routes without explicit dynamic-import evidence. Missing manifests
  grant no exclusions. Invalid manifest entries fail measurement.
- `deferredJs` records distinct zero-based indexes into the complete `js`
  array. The comparison rejects missing/out-of-bounds/duplicate indexes,
  builds without core JS and pages larger than core JS plus all CSS.
  Interaction contracts run separately after classification. A module may
  still load for different library data, viewport or user actions; this is
  a measurement of the fixed journeys, not a claim about every session.
- Open Photos, search results, albums, Explore and interface preferences in
  fresh Chromium contexts at 1280 × 800, DPR 1, with 30 fixture photos.
  Count unique Next JS/CSS resources requested through network idle, including
  prefetch. Exclude HTML, API payloads, fonts and photos. These are comparable
  compressed sizes, not timings or measured network transfer bytes.
- Compare direct workspace dependency declarations, including versions.
  Surface new production dependencies and changes to sensitive policy files.
- Run the candidate against the [behavior contracts](../../tools/quality-gate/contracts.mjs):
  editing must not cause writes on open, a failed refresh and retry must not
  replay a saved rating, typing must not trigger viewer actions and canceling
  deletion must not mutate data. This is a bounded set of user journeys, not
  proof that every possible side effect is covered.

## Decisions

The [budget file](../../tools/quality-gate/budgets.json) is the source of truth.
Thresholds are inclusive. Compare unrounded bytes; use the highest severity.
An increase of at least 3 KiB is required for percentage checks. The largest
increase by JS chunk size rank is a proxy for large new chunks: renaming a
content-hashed chunk alone should not trigger a review. Absolute budgets
guard against many small increases and do not move automatically.

| Growth (gzip KiB unless noted) | WARN | REVIEW | FAIL |
| --- | ---: | ---: | ---: |
| Core JS | 8 | 20 | 50 |
| Core JS chunk by rank | 30 | 60 | 120 |
| On-demand JS, aggregate and chunk by rank | 30 | 60 | — |
| All JS | 8 | 20 | — |
| All JS + CSS | 8 | 20 | — |
| All CSS | 2 | 5 | 15 |
| Any measured page | 5 | 15 | 35 |
| Page increase (%) | 2 | 5 | 10 |

Rank chunks independently in each JS group. On-demand growth and overall
totals remain visible and can require owner approval, but do not by
themselves trigger a hard failure. Moving a previously deferred chunk onto a
measured page exposes its full size to the core and page limits.

Review at 680 KiB for core JS plus **all** CSS, 530 KiB for search, 580 KiB for preferences or
550 KiB for each other measured page. New runtime dependencies warn.
New entries on the native package watchlist, changed WASM/ONNX/native
artifacts and changed files at least 1 MiB require review. This watchlist is
not automatic detection of every native or transitive package. Lockfile
changes are flagged separately. Protected policy changes also require REVIEW.

| Result | Merge policy |
| --- | --- |
| PASS | No threshold reached. |
| WARN | Report the change; no approval required. |
| REVIEW | Wait for `CodecWang` through `performance-approval`. |
| FAIL | Fix the change. No approval path. |

## Finding and approving a report

On same-repository PRs, look for **Quality Gate** in the PR conversation.
GitHub Actions updates one bot comment with the head commit, decision,
thresholds crossed, gzip comparison and behavior contracts. The **Actions
summary** link opens this run. The **Download report** link points to the
`quality-report` archive (`report.json` and `report.md`, retained for 30 days).
The separate `gate-snapshots` archive contains the raw inputs for 14 days.

For REVIEW, open **Review deployments** from the comment, inspect the summary,
then select `performance-approval` in Actions and approve or reject. The link
opens the run; it never approves automatically. The environment URL also points
to this run. After verification the comment shows the outcome, while the
measurement remains REVIEW. A new push requires its own decision.

Only the reusable comment job has PR write permission. It reads the report
as text, without checking out or executing PR code. It skips obsolete heads,
updates only its own marked comment and does not create a new one for a
docs-only PR. Fork PRs use the Actions summary and artifacts instead. If
comment delivery fails, check the workflow logs; the required check is still
decided by measurement, comparison and approval, never by comment delivery.

A new push supersedes the previous run. Docs-only changes still
emit both check names. Missing, failed or canceled prerequisites must never be
treated as an intentional skip. The workflow does not use `pull_request_target`,
deployment credentials or real photos. Keep the approval environment secret-free.

## Reproduce locally

Run `node --test tools/quality-gate/compare.test.mjs` on Node 26 for the
policy tests. For a complete comparison start in a clean candidate checkout
with the base commit available, set `BASE_SHA` to its full SHA, and use:

```sh
(
set -eu
work=$(mktemp -d)
echo "Gate report directory: $work"
git worktree add --detach "$work/base" "$BASE_SHA"
trap 'git worktree remove --force "$work/base"' EXIT
policy="$work/base/tools/quality-gate"
if [ ! -d "$policy" ]; then
  mkdir -p "$work/base/tools"
  cp -R tools/quality-gate "$policy"
fi
(cd "$work/base" && pnpm install --frozen-lockfile && pnpm nx run web:build --skipNxCache && pnpm exec playwright install chromium)
node "$policy/measure.mjs" "$work/base" "$work/base.json" base
pnpm install --frozen-lockfile
pnpm nx run web:build --skipNxCache
node "$policy/measure.mjs" "$PWD" "$work/merge.json" merge
node "$policy/compare.mjs" "$BASE_SHA" "$work"
)
```

Snapshots and the report use the temporary directory. The comparison exits
nonzero on FAIL and prints REVIEW for cases requiring GitHub approval.

## Activation by a repository administrator

Run these commands from a reviewed checkout with `gh` authenticated as an
administrator of `CodecWang/day-r`. The scripts do not grant any permissions.

1. **Before opening the bootstrap PR**, run
   `bash tools/quality-gate/configure.sh environment`. Verify the environment
   has `CodecWang` as its required reviewer. Self-review of this environment
   is allowed. An unprotected environment is not approval.
2. Open the PR against `main`, inspect the summary and approve the bootstrap
   via **Review deployments**. Both aggregate checks must succeed on the same
   revision. Merge this reviewed bootstrap before protecting `main`.
3. Run `bash tools/quality-gate/configure.sh protect <successful-PR-head-SHA>`
   within seven days. The script verifies check names and GitHub Actions as
   their source, the installed policy on `main` and the reviewer configuration
   before creating an active ruleset. Verify it in **Settings → Rules → Rulesets**.
4. Require up-to-date PRs, both status checks and Code Owner approval on the
   paths in [CODEOWNERS](../../.github/CODEOWNERS). No forced pushes, deletions
   or bypass actors. **A PR author cannot approve their own code review.**
   With a single owner, have a different contributor author policy PRs or
   designate another qualified owner before enabling this rule. Environment
   approval is separate and does not count as a code review.

Do not enable a merge queue without first adding `merge_group` support. These
workflows target ordinary PRs. Calibrate before adding time, heap or frame-rate
thresholds; these noisier metrics are not part of the first blocking gate.
