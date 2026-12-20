# Task center

See [background work](background-work.md) for scanning and maintenance policies.

Settings groups background work by type. Each card prioritizes active work and otherwise shows its latest result. Expand a card to page through server history. Open a record to copy its task ID or check progress, counts, timestamps and failure information.

Scan history and details show the trigger when recorded: manual, startup
catch-up, scheduled, source change, file change or automatic retry. Do not
infer a trigger for older records.

| Type | Purpose |
| --- | --- |
| Scan | Discover and incrementally index photos from configured [content sources](../storage.md). |
| Preview | Complete missing preview sizes or rebuild previews separately from indexing. |
| Upload | Import one to ten local photos per submission, each at most 50 MiB, and generate previews. |
| Capture metadata update | Fill outdated metadata and missing capture times. Recovered dates can move photos on the timeline. Preserve originals, known capture times, ratings, tags and previews. Keep existing metadata if the original is unreadable. |
| Face recognition | Run [local recognition](people.md) when enabled, switched, retried, rebuilt or when import finishes with outstanding work. No empty recognition run for an unchanged library. |
| Semantic indexing | Install the optional [semantic model](semantic-search.md) and index outstanding visible photos for search by description. |

Submission does not mean completion. Queued tasks and unknown totals have indeterminate progress. Otherwise progress measures processed items, not success. Completed tasks show 100%, including runs with nothing new to process. Partial failure, failure and cancellation remain distinct. Details show successful, failed and skipped counts. For recognition, skipped means no face was detected.

The task bar beside navigation appears for active tasks, unread results or activity query failures. Multiple completions remain individually visible across reloads. Acknowledging notifications never deletes server history. Failed activity queries offer retry rather than implying the worker is idle.

Recognition settings show cumulative coverage of the selected model. Task records count only the work for that run. Routine idle checks and capture metadata updates do not create recognition tasks. Disabling recognition, clearing results or replacing a run cancels pending and running recognition work without deleting task history.

The semantic task reports download progress in bytes during installation,
then counts photos for this run only. AI models shows cumulative coverage.
Scans and uploads wake the separate index worker on completion; ingestion never
waits for it. The worker yields between batches during imports and checks for
newly visible photos every five seconds. Idle checks do not create tasks.
Restarts continue the current record. Pause, disable, reset or replacement
cancel unfinished work without deleting history. Resume creates a new run
only for outstanding work. Failed previews wait for **Retry** under AI models.

Use **Advanced maintenance** for deep verification, preview rebuilding,
capture information updates or recognition repair. All six task cards remain visible.
Rebuilding recognition requires an enabled, initialized
model: visible photos become pending, existing face locations are reused,
features are replaced on success and person assignments remain intact.
Clearing people is a different, destructive action.

The task bar counts all unacknowledged failures and partial failures together,
matching the panel's bulk action. Any failure takes icon priority over warnings.
Without issues, the count matches the highest-priority group: active (including
queued), cancelled, then completed. The tooltip and accessible name break down
all nonempty groups.

The compact task panel lists active jobs by newest submission first and results
by newest completion first. Each row opens the task record and previews its
type, identifier, and status. Running tasks also show the current phase or
percentage; timestamps and item counts are in the record. Successes and
cancellations are acknowledged on view. Failures and partial failures persist
until explicitly acknowledged from the detail page or in bulk from the task
panel. For known errors, details show a localized cause and recovery advice.
Where available, the first failed item is a basename or photo ID, never a
full path, stack trace or raw worker log.

The application listens to `GET /api/v1/photos/tasks/events` once per web
session. A Redis change signal asks the client to refresh the activity
snapshot; it never contains photo data. Proxies must permit long-lived SSE
responses (15-second heartbeat) without buffering. A connected client still
resyncs every 30 seconds. While disconnected it checks every 1.5 seconds
with active tasks, every 5 seconds otherwise.
