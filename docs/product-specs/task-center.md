# Task center

Settings groups background work by type. Each card prioritizes active work and otherwise shows its latest result. Expand a card to page through server history. Open a record for progress, counts, timestamps and failure information.

| Type | Purpose |
| --- | --- |
| Scan | Discover and index photos from configured [content sources](../storage.md). |
| Upload | Import one to ten local photos per submission, each at most 50 MiB, and generate previews. |
| Capture metadata update | Fill outdated metadata without regenerating previews or changing originals, photo dates, ratings or tags. Keep existing metadata if the original is unreadable. |
| Face recognition | Run [local recognition](people.md) when enabled, switched, retried or triggered by a scan or upload. Each run has its own history entry, separate from the import. |

Submission does not mean completion. Queued tasks and unknown totals have indeterminate progress. Otherwise progress measures processed items, not success. Completed tasks show 100%, including runs with nothing new to process. Partial failure, failure and cancellation remain distinct. Details show successful, failed and skipped counts. For recognition, skipped means no face was detected.

The task bar beside navigation appears for active tasks, unread results or activity query failures. Multiple completions remain individually visible across reloads. Acknowledging notifications never deletes server history. Failed activity queries offer retry rather than implying the worker is idle.

Recognition settings show cumulative coverage of the selected model. Task records count only the work for that run. Routine idle checks and capture metadata updates do not create recognition tasks. Disabling recognition, clearing results or replacing a run cancels pending and running recognition work without deleting task history.
