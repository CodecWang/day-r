# Loading and progress

DayR reserves space for predictable content, uses a spinner for short or
indeterminate waits, keeps usable content visible and shows real progress
when available. Results appear as soon as they are ready. There is no
minimum display time. A pending read is neither an [empty result](empty-states.md)
nor a [failure](notifications-and-errors.md).

| Context | Feedback |
| --- | --- |
| Initial gallery, album list or Explore | A bounded set of photo tiles, covers or portraits follows the content layout. Gallery and album list action toolbars are disabled while the current list awaits its first data. Navigation stays available. |
| Settings, details, pickers and dialogs | Local placeholders resemble the expected text, rows, cards or grid. The rest of the surface remains visible. |
| Pagination, suggestions and small lookups | An inline spinner with a localized accessible label appears in the affected region. Search waits for the input debounce before counting request time. |
| Submission | Duplicate submission is blocked immediately. After 150 ms the active button replaces its icon or overlays its label with a spinner. Its size, accessible name and action style stay stable. Related controls may be disabled without spinning. |
| Media | A tile reserves its size and shows BlurHash or a muted background until decoding finishes. Portraits use a static fallback. No spinner per photo. |
| Background work | The [task center](task-center.md) and task pill report actual job state, independently of submission. |
| Refresh | Cached content remains visible during revalidation and polling. Optimistic rating changes do not show a spinner. |

Skeletons and inline spinners wait 200 ms before becoming visible. Placeholder
groups pulse gently together, not tile by tile. Reduced motion keeps indicators
static. Decorative shapes are hidden from assistive technology.

Pagination and background refresh leave the toolbar usable. Pagination keeps
loaded items and shows activity at the fetching edge without
moving the current photo. The full-screen viewer retains the current image and
shares a delayed 200 ms indicator above the counter across image and page loads.
Viewer actions wait for the requested photo to appear, not for a higher
resolution version. Closing and navigating back remain available.

Queued work and active tasks without a known total show indeterminate progress.
Known totals show processed counts and percentage, not a success rate. Completion
is 100% even for an empty scan. Partial and failed outcomes keep their status.
Upload submission does not claim a byte percentage or completion of import.
