# Libraries and identity

## Phase 1 — one visible library, scoped data

An installation starts with a default user (system administrator) and a
default library. The user is its OWNER through a unique user/library membership.
Membership roles are OWNER, EDITOR and VIEWER. Users and libraries have
independent lifetimes. Phase 2 replaces the initial implicit user with
sign-in. Phase 3 adds invite-only registration and a library picker.

The server resolves the signed-in user's active-library membership, never a user or library supplied
by the browser. Missing membership is an error, not access to all libraries.
Within a library, keep the single-library experience. All reads,
writes and transactions run in the resolved scope. Foreign IDs must behave
like absent IDs, including bulk operations, covers, joins and media delivery.
Apply scope before pagination, grouping, counts and search.

- Library data: sources, photos, albums (including featured status), tags,
  people, face index and tasks. Hash deduplication, album title uniqueness
  and normalized tag uniqueness are per library. Public object IDs remain
  globally unique. Children such as EXIF and thumbnails inherit photo scope.
  The worker's [shared media asset](../storage.md#shared-media-assets) is not
  a public photo. Identical preview bytes do not confer another library's access.
- Personal data: a user favorites and rates photos and pins albums independently of
  other members. Absent state means not favorited, unrated and unpinned. Filtering, ordering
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
   Only system admins browse deployment roots, allocate external sources and manage
   installation settings. Editors can list their library's sources for
   upload. Owners run scans, maintenance and face settings; downloading
   or uninstalling shared models additionally requires system admin.
   Editors can move photos to shared trash and restore them. Owners can
   recycle their managed originals. External originals also require system admin.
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

## Phase 3 — multiple users and libraries

- **Settings → My libraries** lists memberships. A signed-in account can create
  a private library with an independent [managed upload source](../storage.md).
  Its creator is its only member and owner. This does not grant administrator
  privileges. No photos or external sources are copied from another library.
- A library owner can invite an editor or viewer. The invitation URL contains a
  random token in the fragment, shown once and stored only as a digest on the
  server. It expires after seven days and can be revoked before acceptance.
  Opening a link previews the name and role without consuming it. An existing
  user confirms membership; a new user chooses a username and password.
  Registration, membership creation and single-use consumption are atomic.
  Existing members cannot redeem a link to change roles.
- Owners can change non-owners between editor and viewer or remove them.
  Removal does not delete the account or photos. It takes effect on subsequent
  private requests. Editors and viewers can leave. An owner may transfer
  ownership to another member and become an editor before leaving. A user without
  any memberships may still accept an invitation or create a library.
- Each login starts in the first accessible library by ID. Switching changes
  only that session. Tabs sharing a cookie reload together. The server checks
  membership for each request and rejects stale client scopes. If the active
  membership was removed, refreshing the session selects a remaining library.
- **Photos → More → Favorites** is personal to the signed-in account and
  restricted to the current library. A heart is independent of a star rating.
  Appearance and browsing preferences are local to an account on this device;
  switching libraries clears selections, recent searches and task notices.
- [Album shares](albums.md) are separate from membership. An owner can grant
  another registered account read-only access or create a revocable expiring
  link. Both expose only the shared album's current visible photo previews,
  never the originals or general library access.

- Owners can rename the current library without moving files. The bootstrap
  library (ID 1) cannot be deleted or transferred, even after a rename.
  Deletion requires a name confirmation and no active work. External
  originals always stay in place. The entire dedicated directory moves to
  the photo root's `.dayr-trash`, including unindexed files. A failed move
  aborts deletion. There is no in-app undo or restore for deleted libraries.

Source transfers, splitting an existing index, SSO,
passkeys and MFA remain out of scope.
