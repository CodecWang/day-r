# Libraries and identity

## Phase 1 — one visible library, scoped data

An installation starts with a default user (system administrator) and a
default library. The user is its OWNER through a unique user/library membership.
Membership roles are OWNER, EDITOR and VIEWER. Users and libraries have
independent lifetimes. Phase 2 replaces the initial implicit user with
sign-in. There is still no public registration or library picker.

The server resolves the signed-in user's default-library membership, never a user or library supplied
by the browser. Missing membership is an error, not access to all libraries.
Keep the existing HTTP shapes and single-library experience. All reads,
writes and transactions run in the resolved scope. Foreign IDs must behave
like absent IDs, including bulk operations, covers, joins and media delivery.
Apply scope before pagination, grouping, counts and search.

- Library data: sources, photos, albums (including featured status), tags,
  people, face index and tasks. Hash deduplication, album title uniqueness
  and normalized tag uniqueness are per library. Public object IDs remain
  globally unique. Children such as EXIF and thumbnails inherit photo scope.
- Personal data: a user rates a photo and pins an album independently of
  other members. Absent state means unrated/unpinned. Filtering, ordering
  and counts must reflect the requesting user's state.
- [Storage boundaries](../storage.md): only system administrators allocate
  non-overlapping sources. Uploads must use an eligible destination in the
  current library. No physical reorganization is required.
- Queue work carries library identity, not a browser session. Workers must
  check task/source ownership before processing. Background discovery,
  cleanup, duplicate detection and face matching must not cross libraries.
  Shared model files do not imply shared identities or embeddings.

Acceptance: exercise two libraries with matching names and photo hashes,
two members with different ratings/pins, and a non-member. Check isolation
of search, direct media access, mutations, source conflicts and background
work. A fresh local install starts empty except for bootstrap data; this
phase does not migrate historical libraries. Stop old workers and finish
pending uploads before switching databases.

## Phase 2 — sign-in and authorization

1. On an unclaimed installation, a one-time, locally authorized setup
   claims the existing administrator identity, preserving personal state.
   Concurrent or repeated claims must fail. No public registration or
   shipped password. `pnpm auth:setup` generates a 15-minute single-use
   code; the database holds only its digest. Better Auth's username plugin
   uses a separate identity linked to the original application user.
   Choose 3–32 ASCII letters, digits, underscores or dots (case insensitive)
   and a 12–128 character password. No email delivery is required.
2. Sign in, restore a session on reload and sign out (invalidate server-side).
   Use protected HTTP-only cookies, HTTPS in deployment, CSRF protection
   for mutations and a fixed seven-day session lifetime. Expiry returns to sign-in
   and clears user-scoped client state. Never fall back to the phase 1 user.
3. Require a valid session and current membership on every private route,
   including originals, previews, progress and downloads. Return 401 for
   missing/expired sessions, 403 for denied actions and 404 for out-of-scope
   objects. Check permissions centrally, not just in UI controls.
4. VIEWER reads and manages personal state; EDITOR additionally uploads
   and edits shared content; OWNER additionally manages library settings.
   Only system admins browse deployment roots, allocate sources and manage
   installation settings. Editors can list their library's sources for
   upload. Owners run scans, maintenance and face settings; downloading
   or uninstalling shared models additionally requires system admin.
   Editors can move photos to shared trash and restore them. Purge, empty
   trash and moving disk copies require both owner and system admin.
   See [deletion and trash](deletion.md). Admin status alone grants no library membership.
   Verify revocation, logout, direct URLs and role restrictions in tests.
5. Settings → Account shows username, library role and system admin status.
   Members can sign out or change their own password by entering the current
   password and confirming a different new password. A successful change
   signs out all devices. A failed change leaves the session intact.
6. For a claimed default administrator, `pnpm auth:reset` requires typing
   `RESET` locally. In one transaction remove that login identity (including
   credentials and sessions) and issue a new setup code. Cancelling leaves
   the identity untouched. Reclaim the same application user through the
   initial setup screen. No remote recovery endpoint or public registration.

## Later (TBD)

Phase 3: invitations, member management, library creation/switching,
source transfer and splitting an existing index. Later: share links,
cross-library operations, SSO, passkeys and MFA. No per-photo ACL today.
