# Notifications and error management

DayR reports problems where users can resolve them. An unavailable primary
collection gets a page state; local failures stay with the affected controls.
Toasts report short-lived outcomes. The [task center](task-center.md) keeps
background results available after a toast disappears.

## Error messages and recovery

The same cause can appear on different surfaces. DayR translates errors into
Chinese or English rather than displaying raw server messages, HTTP status
text or schema dumps. The original errors remain available for diagnostics.

| Cause | Recovery |
| --- | --- |
| Network or timeout | Check connectivity and retry the request. |
| Service or queue unavailable | Retry later. Do not imply that work was submitted. |
| Missing resource or invalid link | Return to the parent, or exit search. Never broaden an invalid search. |
| Validation or conflict | Correct the affected field; keep the draft. Explain duplicate names explicitly. |
| Limit exceeded or unsupported action | Explain the limit, supported input or next step. A reached limit alone is guidance. |
| Access denied | Check access rather than repeatedly submitting the same request. |
| Partial success | Say what succeeded, what remains and how to recover. Use a warning. |
| Unknown failure | Provide a safe fallback and a recovery action where possible. |

By default, reads retry up to twice, except for API responses below HTTP 500.
Writes never retry automatically. Failed submissions leave drafts, selections,
files and destinations available for correction or resubmission. A failed
refresh does not replace loaded results with an empty collection.

## Illustrated page states

Blocking initial failures in galleries, albums and Explore use the centered
[illustrated layout](empty-states.md). A disconnected cloud accompanies
load failures with Retry. A broken link marks missing people, tags, albums
and invalid search links. Users return through the page header or exit
search. Local SVG artwork animates once and stays static with reduced motion.
Settings panels and secondary requests keep errors local.

An unmatched page URL returns HTTP 404. A cat peeks through the camera lens
in the middle of the number 404. Back to library replaces the invalid URL
with `/photos`. Missing resources on known routes keep their contextual recovery.

## Local feedback

| Surface | Placement and behavior |
| --- | --- |
| Error alert | Neutral surface with an error icon, wrapping message and optional retry. Appears in dialogs, popovers, settings, sidebars and for secondary requests. Failed pagination retains loaded items and offers retry at the failed edge. |
| Warning alert | Album selection exceeds 1,000 changes, some faces failed to process, cleanup is pending or a task partially failed. Cleanup keeps its retry action even if a retry fails. |
| Field error | Invalid or duplicate album and tag names, invalid album dates or filter ranges, and oversized upload selections show local guidance without a toast. |
| Media error | Failed tiles keep their size and offer a local retry. Viewer failures offer retry inside the viewer. No per-image toasts. |

Failed optimistic ratings roll back only the affected photo, with retry
targeting that photo. Clipboard failure exposes the path for manual copying.
Rating and inline copy confirmations remain local. Copying from a menu that
closes uses a success toast instead. Destructive-action confirmations
explain consequences before submission and are not failure messages.

## Toasts

One Sonner host shows the latest notice above the bottom Dock or viewer
controls at all widths. Hover or press `Alt+T` to expand up to three notices.
`Escape` collapses the focused stack or dismisses a single focused notice.
Swipe to dismiss. Undo, warning and error notices also have a close button.
Repeated notifications with the same ID update one toast.
Recovery actions remain available outside timed notices. Hidden notices and
their controls are not tab stops. Keep a 32px close target around the compact
close glyph. Warnings, errors and actionable notices get their full lifetime
at the front of the stack. Routine success and information notices may expire while covered.

| Tone | Lifetime | Examples |
| --- | --- | --- |
| Success | 2.5 s | Setting a photo as the album cover |
| Information | 3 s | Scan, metadata refresh or direct upload accepted, not completed |
| Warning | 5 s | Rejected file drop, such as a non-image file |
| Error | 7 s | Pinning, unpinning, setting or clearing a cover failed |
| View | 5 s | Open the destination after adding photos to a new or existing album |
| Undo | 7 s | Move to Trash, remove from an album, batch favorite changes or a single unfavorite in Favorites |

Keep confirmation before moving photos to Trash or removing them from an album.
Undo targets only the original operation and is available in the open viewer
as well as the gallery. Restore reports the number recovered. If a batch
removal or move reports fewer changes than requested, show the counts without
Undo: the response does not identify which photos changed. Never offer Undo
for permanent deletion. Failed reversals show an error; switching accounts
or libraries clears notices. Single favorite changes outside Favorites remain silent.

Username changes use the standard success duration; password changes use 4 s
to explain the sign-out and next step. Gallery download limits, missing
originals and expired links use warnings; request failures use errors. The
viewer keeps its retry inline.

Uploads that return to the album picker do not show an extra toast. Visible
changes such as pinning with the shortcut row in view, clearing a cover, selection, themes, layout, ratings
and album creation do not produce success toasts. Modal failures stay in the
modal. Cancelling a maintenance or map package dialog clears its submission
error without clearing independent background installation failures. Show
localized recovery guidance instead of server diagnostics.

On album cards, pinning or featuring offers **View** for 5 seconds only
when the destination shortcut or showcase exists and is offscreen.
Unpinning and unfeaturing are silent. In album details all four actions
use the standard success duration without an action.

## Background notifications

The task pill distinguishes failed, partial, cancelled and successful results
without completion toasts. A failed poll keeps a retryable entry visible
instead of reporting idle. Unread results persist across reloads. Opening the
dialog acknowledges successful and cancelled results; closing it also covers
arrivals while open. Failed and partial results require an explicit mark as
read, individually on the detail page or together in the dialog. History remains
in the task center.
