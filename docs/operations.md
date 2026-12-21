# DayR administration guide

## First sign-in

1. If you already have a valid setup code, skip this step. Otherwise, run `docker compose exec api node apps/api/dist/setup.js` in the deployment directory on the server, or `pnpm auth:setup` from a source checkout.
2. Enter the code within **15 minutes** and choose an administrator username and password (12–128 characters). Generating a new code immediately invalidates the old one. There's no public registration. Keep the code private.
3. Add the mounted photo folder or a subfolder as a [content source](product-specs/content-sources.md). Mounting alone does not index photos. Check task progress and confirm that previews appear.
4. Optional: install the models for [offline face recognition](product-specs/people.md). See [worker processing behavior](../apps/worker/README.md#processing-behavior) for image format limitations.

Open **Explore → Places** to browse photos by location. Maps are offline by default. All members can choose a built-in, offline or online map in **Settings → Map → Map source**. Online options include OpenStreetMap, OpenTopoMap and custom HTTPS services. Once you confirm a provider, Explore, photo details and the full map request tiles from that provider, revealing the areas you browse. Your choice is stored only in the current browser and cleared on sign-out. See [map sources and privacy](product-specs/places.md#map-source-and-consent) and [one-time GPS backfill](../apps/worker/README.md#one-off-gps-backfill) for photos scanned before upgrading.

Library owners who are also system administrators can download [offline maps and administrative boundaries](product-specs/places.md#built-in-downloads) in **Settings → Map**, or [import `.pmtiles` and WGS84 GeoJSON files](product-specs/places.md#installation). Basemaps provide map detail, while boundaries identify places. The image includes only the catalog. Downloads and updates require confirmation and take effect without a restart. All libraries share packages stored in `DATA_DIR/appdata/maps/`. Replace the default catalog with [catalog.json](product-specs/places.md#administrator-download-catalog), or use `[]` to disable downloads.

## Libraries, storage and family members

Use **Settings → My libraries** to create or switch libraries, invite members or transfer ownership. System administrators can select **Manage content sources** for the current library and set the default storage location for new libraries. Managed originals live in `.dayr-private` under the photo directory. **Include this hidden directory in your backups.**

See [libraries and permissions](product-specs/libraries.md) and [storage](storage.md) for single-disk, multi-disk and read-only setups, member roles and what happens to originals when you delete a library.

Before upgrading, back up your data. Single-library installations require the [multi-user database upgrade](../libs/db/README.md#multi-user-upgrade). Existing multi-user installations need the [shared media schema](../libs/db/README.md#shared-media-assets). New imports automatically reuse previews for identical files. You can optionally backfill existing libraries in batches during downtime without reimporting originals.

## Password changes and administrator recovery

Use **Settings → Account** with your current password. Renaming keeps devices signed in; changing the password signs out all devices.

If locked out, run `docker compose exec api node apps/api/dist/setup.js --reset` on the server, or `pnpm auth:reset` from the repository root. Verify the administrator and database before typing `RESET`. This revokes administrator sessions and prints a new setup code. Reload Web and reclaim the account. Memberships, sources, albums, ratings and pins are preserved. **Never clear PostgreSQL to reset a password.**

## Operations

### Remote access

Proxy HTTPS to `127.0.0.1:1224` on the same host. Set `BETTER_AUTH_URL` to the exact public Web origin including any nonstandard port, not the internal API. Forward `Origin`, cookies, `Set-Cookie` and `X-DayR-Request`. Don't cache `/api/v1`. Allow enough time and request size for 10 files of 50 MiB each plus multipart overhead. Keep API, PostgreSQL and Redis private. Protect and persist `APP_DATA_ROOT/auth.secret`; see [authentication settings](../apps/api/README.md#authentication).

### Backup, upgrade and rollback

1. Drain jobs and stop writes. For Docker, run `docker compose stop web api worker`, then export the database. Check that the command succeeds and test restoring the backup.

   ```sh
   (umask 077; docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges \
     > "$HOME/dayr-$(date +%Y%m%d-%H%M%S).sql")
   ```

   In PowerShell use `cmd /c "docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges > dayr-backup.sql"` in a private directory with no existing backup of that name.

2. Run `docker compose stop`. Back up originals, `.env`, all Compose files and the entire `DATA_DIR`. The Windows installer uses [named volumes](docker-config.md) instead of `DATA_DIR`; back them up before moving or deleting the stack. Staged uploads may be the only copies. Verify the storage locations before restarting.
3. Record the current version. Check the [database instructions](../libs/db/README.md) before changing versions. Never replay the snapshot or run `prisma db push` on an existing database. Rescanning cannot restore metadata.
4. Docker: `latest` does not update running containers automatically. Check the [release notes](https://github.com/CodecWang/day-r/releases/latest) and merge any Compose changes without overwriting custom mounts or passwords. To switch from a pinned version, use the latest Compose file and remove `DAYR_IMAGE` from `.env`. To stay pinned, update the file and image tag together. Run `docker compose pull && docker compose up -d --wait`. Native: update source, reinstall locked dependencies, regenerate Prisma Client, rebuild and restart all three processes.
5. Verify sign-in, scans and previews. To roll back, restore matching application, database, queue, storage and keys in isolation and verify before switching back.

### Troubleshooting

| Symptom                           | Check first                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Startup failure or 502            | `docker compose ps -a` and `docker compose logs --tail=100 schema api worker web`; check ports, PostgreSQL initialization and Redis.     |
| Sign-in rejected                  | Browser origin, `WEB_PORT`, `BETTER_AUTH_URL`, proxy headers and setup code expiry.                                                      |
| Empty folders or failed uploads   | Host mount, Docker file sharing and enabled sources. Uploads need an explicit writable, non-ignored destination.                         |
| Stalled scans or missing previews | Worker logs, Redis, free space and image decoder support. For unreliable network filesystem events, use [scheduled scans](../.env.example). |
