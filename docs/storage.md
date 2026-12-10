# Deployment storage and content sources

## Three separate concepts

| Layer       | Configuration         | Meaning                                                                                                                |
| ----------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Deployment  | `DAY_R_DATA_DIR`      | One absolute **host-physical** directory, normally named `.day-r`; application cache and temporary upload staging      |
| Deployment  | `DAY_R_STORAGE_ROOTS` | JSON array of `{ "path": "/host/root", "mountPath"?: "/runtime/root" }`; the directory browsing and scanning allowlist |
| Application | Settings `photoDirs`  | Zero or more absolute **host-physical** content-source directories, selected after startup                             |

`DAY_R_DATA_MOUNT_PATH` optionally maps the host data directory to a different
runtime path. A root's `mountPath` serves the same purpose for that root. Omit
both for manual deployment or same-path bind mounts. Docker-specific detection
is unnecessary: API and worker always use the same mapping contract.

The host `path` is the canonical external identifier, **not merely a display
label**. API responses, saved `photoDirs`, and queued scan jobs use host paths.
Only filesystem operations translate them to runtime paths. API and worker must
use identical configuration and see the same runtime mounts. The browser never
reads the NAS filesystem directly.

```text
/volume1/.day-r/         # DAY_R_DATA_DIR; writable by API and worker
  uploads/<taskId>/      # temporary upload staging, not always safe to discard
  thumbnails/           # generated previews
/volume1/photos/         # storage root; may be read-only
  school/               # selected photoDirs entry; can receive uploads if writable
  2025/                 # another selected photoDirs entry
/volume1/family/         # available storage root; need not be selected
```

`.day-r` is application data, not the installed program directory, and does not
archive photo originals. Uploads are staged there temporarily, then copied to
the explicitly selected content-source directory. Do not clear staging while
jobs are pending, failed or partial: it may contain files not yet persisted in
the content source. Thumbnails can be regenerated. Back up the content sources;
MySQL and Redis persistence remain separate deployment concerns.
Scanning never writes into or deletes source photos.

## Manual deployment

Set the following for **both API and worker**:

```dotenv
DAY_R_DATA_DIR=/volume1/.day-r
DAY_R_STORAGE_ROOTS='[{"path":"/volume1/photos"},{"path":"/volume1/family"}]'
```

The process account needs read/search permission on sources and write/search
permission on application data. Mount remote SMB/NFS storage on the server
first; these settings are filesystem paths, not network URLs.
Uploading additionally requires write permission on the selected destination.

## Docker Compose mount contract

For different host/container paths:

```dotenv
DAY_R_DATA_DIR=/volume1/.day-r
DAY_R_DATA_MOUNT_PATH=/var/lib/day-r
DAY_R_STORAGE_ROOTS='[{"path":"/volume1/photos","mountPath":"/storage/photos"},{"path":"/volume1/family","mountPath":"/storage/family"}]'
```

Apply this fragment to **both** API and worker services in a deployment Compose
file. It specifies storage only, not a complete one-click stack or image build:

```yaml
environment:
  DAY_R_DATA_DIR: /volume1/.day-r
  DAY_R_DATA_MOUNT_PATH: /var/lib/day-r
  DAY_R_STORAGE_ROOTS: '[{"path":"/volume1/photos","mountPath":"/storage/photos"},{"path":"/volume1/family","mountPath":"/storage/family"}]'
volumes:
  - type: bind
    source: /volume1/.day-r
    target: /var/lib/day-r
    bind:
      create_host_path: false
  - type: bind
    source: /volume1/photos
    target: /storage/photos
    read_only: false
    bind:
      create_host_path: false
  - type: bind
    source: /volume1/family
    target: /storage/family
    read_only: true
    bind:
      create_host_path: false
```

Create these host directories beforehand. Mount only intended source roots,
not the entire NAS filesystem. Declaring a mapping does not create a mount;
containers cannot discover or access an unmounted host directory.
The photos mount above allows uploads; the family mount is scan-only.
Keep mounts read-only where uploads are not needed.

## API contract

All paths below are relative to `/api/v1`:

- `GET /storage/roots` returns
  `{ "roots": [{ "path": "/volume1/photos" }, { "path": "/volume1/family" }] }`.
  This reads deployment configuration, not `photoDirs`, and reveals no container
  paths or application data location.
- `GET /storage/directories?path=%2Fvolume1%2Fphotos` returns immediate child
  directories:
  `{ "path": "/volume1/photos", "parent": null, "directories": [{ "name": "2025", "path": "/volume1/photos/2025" }, { "name": "school", "path": "/volume1/photos/school" }] }`.
  Directories are sorted by name. Only directories
  are listed, not files. At a root `parent` is `null`; elsewhere it stays within
  that root. Roots must be selected through `/storage/roots`, not by browsing `/`.
- `PUT /settings` with
  `{ "photoDirs": ["/volume1/photos/school", "/volume1/photos/2025"] }`
  validates every source before the atomic database write. Other settings keep
  their existing semantics. `photoDirs: []` clears sources; `null` is invalid.
  Saved sources must not overlap. The directory picker disables already-added
  directories and children covered by an existing parent, while keeping them
  browsable. Selecting a parent of existing sources requires confirmation and
  replaces only the displayed children in one atomic settings update; unrelated
  sources, indexed photos and original files are kept. The API rejects
  overlapping submissions rather than silently deleting or merging entries.
  Legacy overlapping settings remain readable and scannable.
- `GET /settings` continues returning the saved settings, including `photoDirs`.
- `POST /photos/scan` requires nonempty `photoDirs`, rechecks their availability
  and boundaries, and enqueues **host paths**. Workers revalidate and translate
  them using their own allowlist before reading. Saving settings does not start
  a scan; changing sources does not delete already indexed photos.
  An omitted body or `{}` scans all sources. An optional request
  `{ "photoDirs": ["/volume1/photos/school"] }` scans only those exact configured
  entries. Empty or unconfigured selections are rejected. Unselected offline
  sources do not block individual scans. Removing a source does not cancel
  previously queued scans.
- `POST /photos/upload` requires a multipart `targetDir` field containing an
  existing writable **host path** equal to or inside a currently configured
  `photoDirs` entry. Being inside a storage root alone is insufficient. The API
  checks this before enqueueing, and the worker rechecks against current settings
  when processing. There is no implicit default directory. Source removal or
  permission changes can cause queued uploads to fail; staging is then retained.
  Originals are saved directly as `<content-hash>.<format>` in the destination,
  never under `DAY_R_DATA_DIR`. Client filenames are metadata only.

A source may equal a root or be any existing readable descendant.
`/volume1/photos-other` is not inside `/volume1/photos`. Traversal outside a root,
directory symlinks below roots, and application data directories are rejected.
Browsing omits symlinks and application data; scanning excludes all managed
application data. Filesystem failures are not represented as an empty directory.

Bad paths/types return 400, missing directories 404, and permission-denied
directories 503 (`STORAGE_UNAVAILABLE`, logged). Unexpected I/O errors return a
logged generic 500. Unavailable directories are not automatically removed from
settings or treated as deleted photos. Root listing does not probe mount health.

Deployment paths must be absolute. Host roots must not overlap one another,
and runtime root mappings must not overlap one another, to avoid ambiguous
translation. Roots cannot be inside application data. Application data may be
nested under a source root, but remains excluded from browsing and scanning.
Deployment configuration is not editable through settings; changing mounts or
roots requires restarting both backend processes.

This application currently has no authentication. These endpoints reveal NAS
directory names; expose them only to a trusted local network/interface until
authentication and authorization are added.

## Migration from MEDIA_ROOT

`MEDIA_ROOT` is replaced, not silently used as a fallback. For manual deployment,
set `DAY_R_DATA_DIR` to the previous `MEDIA_ROOT` value; no data needs moving.
For containers, set it to the actual host data directory and set
`DAY_R_DATA_MOUNT_PATH` to the previous in-container `MEDIA_ROOT`.

Declare all intended source roots explicitly. Existing `photoDirs` remain
unchanged when already expressed as host paths; container-local entries must
be saved again using host paths. Drain queued scans before switching, because
old scan payloads may contain container-local paths and will now fail validation.
Current `PhotoFile` records still store runtime absolute paths: preserve existing
runtime mount locations across redeployments to retain file identity. Changing
those locations requires a separate data migration; this change does not
silently rewrite database records.
