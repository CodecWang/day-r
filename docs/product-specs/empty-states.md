# Empty states

Show an empty state only after a successful request returns no content for the
current view. Explain what is missing and offer the most useful next step.
Loading, failed requests, invalid links and unavailable people or tags are
separate states. Do not show an empty collection while fetching the first page.

## Context and actions

| Context | Explanation and actions |
| --- | --- |
| Empty library | Upload photos or configure content sources in Settings and scan them. Offer Upload and Settings. |
| Empty album list | Grouping is disabled. New album remains available in the toolbar and opens from the Shell bar when triggered in the empty state. |
| Empty album | Add photos from the library or upload from the device. Offer Add photos and Settings. Local upload stays inside the [picker](album-picker.md). |
| Empty person or tag gallery | Show the empty collection title without library setup actions. |
| Explore | When only one section has content, keep the other section's heading and show an inline hint. Link to settings inline if recognition is off. When neither places nor people are available, explain both ways to explore photos in one page-level prompt and offer settings if recognition is off. Empty people groups and name searches keep their controls and use inline feedback. |
| Face recognition off with no installed models, retained index or scan records | Show the photo robot, explain local processing and offer activation for the selected model. Keep manual downloads and offline setup accessible. Uninstalling models alone does not clear the index; show the status and clear action when data remains. |
| No search matches | Suggest different keywords. Keep Exit search in the header. |
| Active filters with no matches | Prefer the filter hint, including during search. Clear filters without clearing the search term or changing collection scope. |

Use one primary (`default`) pill for Upload, Add photos or New album. Settings
is an `outline` pill linking directly to `/settings/sources` in both galleries.
Filter reset stays a `ghost` pill with a reset icon. Keep filters accessible.
Do not duplicate toolbar controls that are unrelated to recovery.

The album toolbar retains its ghost trigger and toolbar origin. In the
[album chooser](album-picker.md#add-to-album), creation is a second step in
the same dialog. Cancel and Save use outline and primary
pills in the responsive dialog footer. Dismissal restores focus to the initiating
control when it still exists.

## Visual system

Illustrated and compact states use a localized heading, optional description
and contextual actions. Neither needs a dashed frame or a fixed minimum height.

| Presentation | Where to use it | Treatment |
| --- | --- | --- |
| Illustrated | Library, albums, search, filters, person and tag galleries, Explore | Centered illustration on a transparent background, short title, optional hint and up to two actions. |
| Compact | Content sources, tag list, task bar, expanded task history, empty photo picker, missing storage roots | Static 24–32px Lucide icon, concise text and optional action. Fit the containing panel. |
| Inline | Tag and person suggestions, album chooser, no subdirectories, missing filter options, task summaries, upload prerequisites | Muted 14px text aligned to surrounding content. Reuse field descriptions inside forms. |
| Placeholder | Missing cover, EXIF, name or progress | Preserve the layout with an icon or localized fallback. Omit optional sections when appropriate. |

Select the message by cause, not just by size. A first-use library can invite an
upload; a search miss should help refine the query. No subdirectories does not
mean the current directory cannot be selected.

Center the complete illustrated group (art, text and actions) in the space
between the page controls and the resting Shell bar. Exclude the filter sidebar
from the available width. On short screens let the document scroll until the
actions clear the bar. Compact and inline states stay in their local layouts.

## Illustration set

Five SVG illustrations represent empty results. They use theme-aware colors,
soft outlines and sparse accents. [Errors and unavailable resources](notifications-and-errors.md)
use separate illustrations.

| Illustration | Motion |
| --- | --- |
| Photos | Overlapping prints fan out gently as the sun appears inside one frame. |
| Albums | The cover opens slightly and photos peek out in sequence. |
| Search | A magnifier scans, pauses and settles. Reuse for filtered results. |
| Cat | A gentle head lift, blink and tail sway. Use for general illustrated empty states and page-level Explore prompts. |
| Photo robot | A small robot holds a print, lifts its head and blinks as stars appear. Use for face recognition and semantic search setup in AI models. |

## Motion and accessibility

Artwork reserves its space before playback and animates once using CSS transforms
and opacity. It stays static with reduced motion. Assistive technology reads the
heading, explanation and controls, not the decorative illustration. Populated
collections do not render the empty artwork.
