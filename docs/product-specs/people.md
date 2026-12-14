# Offline face grouping and search

**Status: first release, disabled by default.** Self-hosted libraries can group similar faces and name a person once to find their photos. Recognition processes still photos only. It never guesses real names or modifies originals, tags or albums. No GPU, cloud inference or Python service is required.

## User flows and acceptance criteria

1. In Settings, select the standard or light profile and explicitly download the models or verify local files. Initial activation indexes existing photos. Scans and uploads trigger incremental recognition while enabled. Review each run in the [task center](task-center.md) or task bar. Photos without faces count as processed. Failed photos can be retried.
2. Explore previews up to eight people in a single horizontal row, named people first. Each portrait has an album-style name and distinct photo count. More appears over the portrait on hover or keyboard focus and stays visible on touch and narrow screens. View all expands a searchable grid with separate groups for unnamed people appearing once and hidden people. Visible person cards, photo details and suggestions open `/people/:personId`. More offers naming, cover selection, correction, merging and hiding, not permanent deletion. Multiple file copies of one photo count once.
3. Name or rename a person, pick a cover from their faces, merge into another person, or move one or more misclassified faces to an existing or new person. Merging preserves the destination's name and cover and redirects old IDs. Hiding a person is reversible and does not hide photos. If a cover photo is removed, another available face becomes the cover.
4. Photo details show visible people. [Search](search.md) matches names directly. Avatars and IDs distinguish people with identical names. Selecting multiple people matches any of them, while date, tag and other filters still apply. An unavailable person must not turn a restricted query into an unrestricted one.
5. Disabling stops processing and hides results while retaining the index. Re-enabling catches up. Confirming a reset disables recognition and removes people, names, groupings, features and scan records, not photos. Uninstalling weights is separate and requires disabling recognition first.

## Deployment and offline installation

Back up MySQL before upgrading. For an existing database, check the collation of `Photo.photoId` against the [database instructions](../../libs/db/README.md), apply the [additive SQL](../../libs/db/prisma/changes/add-people.sql) once, regenerate the Prisma client and update API, worker and web together. Do not reset an existing library. Keep the existing MySQL, Redis, worker and [shared paths](../storage.md). Persist `APP_DATA_ROOT/models/`.

Only an explicit download contacts the pinned [OpenCV Zoo revision](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models). For an air-gapped deployment, obtain the actual ONNX files, not Git LFS pointers, on another machine. Copy the detector and chosen recognizer directly into the worker's `APP_DATA_ROOT/models/`, then verify locally.

| Profile | Filename | Bytes | Upstream directory license |
| --- | --- | ---: | --- |
| Both | `face_detection_yunet_2023mar.onnx` | 232589 | [MIT](https://github.com/opencv/opencv_zoo/blob/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet/LICENSE) |
| Standard | `face_recognition_sface_2021dec.onnx` | 38696353 | [Apache-2.0](https://github.com/opencv/opencv_zoo/blob/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_recognition_sface/LICENSE) |
| Light | `face_recognition_sface_2021dec_int8.onnx` | 9896933 | Apache-2.0 |

See the [manifest](../../apps/worker/src/face-engine-models.ts) for sizes, SHA-256 hashes and source URLs. Check mounts, permissions, available space and file versions if verification fails. Models must pass validation and a trial inference before use. Light weights are smaller, not necessarily faster on every CPU. Weights are not bundled.

## Data and design decisions

The [local worker](../architecture/decisions/0003-local-face-index.md) uses Sharp for orientation, YuNet for boxes and five landmarks, and SFace for normalized 128-dimensional embeddings. It compares up to three high-confidence samples per person using cosine similarity. It keeps ambiguous matches, low-confidence faces and duplicate appearances in one photo separate. Automatic processing does not override manual assignments.

| Table | Role |
| --- | --- |
| `FaceIndex` | One library-wide settings and state row. Tracks the requested and active profiles, installation status, errors and revision for rejecting stale writes. |
| `Person` | Stable identity, optional name, normalized search name, visibility, preferred cover and merge destination. Names need not be unique. |
| `Face` | One detected face in a photo. Links a photo to a person and stores normalized geometry, landmarks, quality and manual assignment state. |
| `FaceEmbedding` | Binary feature vector keyed by face and profile. Never compare vectors across profiles. |
| `FaceScan` | Per-photo, per-profile progress including negative results and failures. Keeps incremental work distinct from task history. |
| `QueueTask` | Existing shared task records. `face-recognition` uses the existing type and status columns, not a separate history table. |

The detector is shared. Profile changes reuse boxes, landmarks and negative detections while rebuilding embeddings. Old results remain available until the switch succeeds. Failures retain the old index for retry. Switching does not reassign curated people.

The separate BullMQ queue has global concurrency one. ONNX Runtime uses one thread per intra- and inter-operation pool. Import completion wakes the scanner; periodic reconciliation recovers missing work. The database persists progress across restarts. Avatars crop existing thumbnails in the browser rather than generating additional files.

Protect MySQL and backups as sensitive biometric data. Restrict access to the gallery and API. Hiding a person is not access control. Clearing the index cannot erase historical backups. Weights can be installed again independently.

## Validation and limits

- With real models, Redis and MySQL 8.4 on macOS ARM64, a public sample and its recompressed copy grouped together, a blank image had no faces, and switching from standard to light preserved the person's name, ID and cover. Database tests cover group photos, hiding, merging, corrections and reset.
- In network-disabled Linux ARM64 and emulated x64 containers, both profiles returned one 128-dimensional vector for the sample and no faces for the blank image. The worker sets `ORT_DISABLE_TELEMETRY=1` before loading the [native runtime](https://github.com/microsoft/onnxruntime/blob/main/docs/Privacy.md).
- Physical NAS performance and accuracy on large libraries remain unverified. Current thresholds are initial values. Evaluate on authorized, identity-disjoint samples covering groups, low light, profiles, aging and similar relatives. Report detection recall, grouping pair precision (target ≥99%), recall and fragmentation alongside throughput, peak memory, disk use and upload latency. Linear comparisons grow with the number of distinct people.
- Object, scene and pet category search require separate image-text retrieval work. Individual pet recognition is a different problem. Video and selfie lookup are out of scope.
