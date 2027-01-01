# Web production loading — 2026-12-20

## Results

Local production builds, gzip KiB, rounded after summing. The [quality gate](../quality-gate.md)
measures unique Next.js scripts and styles through network idle in fresh Chromium
contexts (1280 × 800, 30 fixture photos), including prefetch. These are not
timings, actual transferred bytes or image costs. Core JS is a build-wide
classification, not the cost of any one route.

| Metric | Initial | After loading changes | After component grouping and motion fix |
| --- | ---: | ---: | ---: |
| Core JS | 670.14 | 585.54 | 592.82 |
| All CSS | 33.86 | 33.84 | 33.58 |
| Core JS + all CSS | 704.00 | 619.38 | 626.40 |
| On-demand JS | 338.79 | 394.82 | 396.15 |
| All JS | 1008.93 | 980.36 | 988.96 |
| Photos | 558.08 | 476.08 | 477.05 |
| Search | 518.85 | 476.04 | 477.02 |
| Albums | 558.08 | 438.64 | 439.92 |
| Explore | 558.08 | 425.79 | 426.85 |
| Appearance | 598.18 | 414.94 | 415.63 |

The grouped core total is 77.60 KiB below the initial build and 53.60 KiB
below the 680 KiB review threshold. The main saving is deferring JS, not
shrinking CSS. Compared with the intermediate build, regrouping and the
motion fix increased total JS by 8.61 KiB and JS + CSS by 8.35 KiB (both
WARN). No measured page grew by more than 1.28 KiB. Recheck emitted chunks
after moving files: a source-only reorganization can change bundling.

**Selection follow-up:** Loading the entire selection toolbar on demand left
a gap before the first frame and shortcut registration. Keeping it synchronous
and deferring only the bulk attribute dialog brought core JS + CSS to
627.77 KiB (Photos 478.49 KiB, Search 478.46 KiB). The 17 targeted Chromium
cases passed without retries, including immediate Escape, shortcut help and
cover update feedback.

## Navigation prefetch experiment

Four builds before component grouping, varying only the two navigation
policies. “Settings on” retains the existing map exception. Each column
includes shared assets only once; savings are not additive.

| Page | Both off | Main only | Settings only | Both on |
| --- | ---: | ---: | ---: | ---: |
| Photos | 476.08 | 505.26 | 476.08 | 505.27 |
| Search | 476.04 | 476.03 | 476.04 | 476.03 |
| Albums | 438.64 | 505.26 | 438.64 | 505.27 |
| Explore | 425.79 | 505.26 | 425.79 | 505.27 |
| Appearance | 414.94 | 505.26 | 510.61 | 574.55 |

Keep automatic prefetch off in both navigation lists. This avoids downloading
unvisited destinations, especially in settings, at the cost of fetching uncached
routes on navigation. The test does not measure click-to-render latency.
This decision does not disable photo pagination or adjacent-image loading.

## Loading and rendering decisions

- Keep the viewer in gallery routes. In an earlier isolated comparison,
  deferring the entire viewer saved only 11.36 KiB on Photos and increased
  core JS + CSS by 5.77 KiB. Defer details and editing instead.
- Keep the search input and its motion surface available immediately. Defer
  suggestions, filter fields, bulk attribute editing, album pickers and directory
  browsing. First use can require a chunk request. Keep the two locales
  synchronous: the unused language costs roughly 13–15 KiB gzip, but switching
  languages then needs no extra network or error state.
- Narrow Zustand subscriptions, read layout settings once per list rather
  than per tile, and memoize page merging and offsets. The bundle measurement
  does not quantify CPU or frame-rate improvements.
- Tune Turbopack's minimum chunk size against both shared code duplication and
  request counts. The 7,000-byte setting used in this benchmark is a build heuristic, not a
  gzip budget. Tailwind scans application sources explicitly.

## Reproduction and interaction checks

From the repository root, with workspace dependencies and Playwright Chromium
installed, run each variant separately. Save each snapshot outside the repo
before rebuilding. Use `base` instead of `merge` to skip interaction contracts.

```sh
pnpm nx run web:build
node --experimental-strip-types tools/quality-gate/measure.mjs . "$TMPDIR/dayr-web.json" merge
```

The grouped build passed both write/keyboard contracts, 75 unit tests and
90 focused Chromium/WebKit cases covering navigation, viewer transitions,
filters, selection, uploads, tags, tasks, search and dialog motion.
On WebKit at 375px with reduced motion, a zero-duration layout transition
could leave the search surface stretched after blur. Skip layout projection
on the dock, bar and search content in that mode. The open → blur → refocus
→ close case passed ten consecutive WebKit runs after the fix. Keep normal
motion and reduced motion in the regression matrix.
