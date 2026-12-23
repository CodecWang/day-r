---
title: Back up and update
description: Protect originals, accounts and albums before an upgrade or a move to another NAS.
---

**Copying your photos folder alone won’t restore Dayℝ.** Accounts, albums, ratings and tags also depend on the database. These steps are for the person managing the installation.

These commands assume Docker Compose. For native installations, stop writes with your process manager and use PostgreSQL tools and your actual storage paths directly.

## Before an update

1. Wait for uploads and background jobs to finish. Ask everyone to pause using Dayℝ. Run `docker compose stop web api worker` in the deployment folder, leaving the database running.
2. Export PostgreSQL. Verify success and test restoring the backup in isolation. In Bash:

   ```sh
   (umask 077; docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges \
     > "$HOME/dayr-$(date +%Y%m%d-%H%M%S).sql")
   ```

   In PowerShell, check that no file with this name exists in your private deployment directory, then run:

   ```powershell
   cmd /c "docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges > dayr-backup.sql"
   ```

3. Run `docker compose stop`. Copy all photo directories, **including the hidden `.dayr-private` folder**. Include `.dayr-trash` to retain files in disk trash.
4. Save `.env`, all Compose files and the entire [`DATA_DIR`](/en/docker-config/#data), including the database, queue, signing key and staged uploads that may be the only copies. The Windows installer uses Docker named volumes; back them up separately. Keep backups on a different drive with restricted access.

<a id="move"></a>

## Move Compose data

For `DATA_DIR` installations staying on the same PostgreSQL major version, complete the backup above. **Never copy live PostgreSQL or Redis files.** Copy the entire stopped directory, preserving numeric owners, permissions and hidden files. Update `DATA_DIR` in `.env` without changing passwords, photo paths or versions. Run `docker compose up -d --wait`. Verify sign-in, albums, previews and the queue before retiring old storage. If prompted to create a new administrator, stop and check the mounts.

## Update and verify

If upgrading from `MEDIA_ROOT`, set `APP_DATA_ROOT` to its previous value without moving data. Declare photo roots in `STORAGE_DIRS` using absolute paths visible to API and worker (inside containers for Docker). Keep indexed source paths stable; existing database records aren’t rewritten automatically.

Record your version. Read the [release notes](https://github.com/CodecWang/day-r/releases) and [database upgrade requirements](https://github.com/CodecWang/day-r/blob/main/libs/db/README.md) first. Follow any required migration steps. Never run empty-database initialization on an existing database.

Single-library installations require the multi-user migration. Existing multi-user installations need the shared media schema. Merge Compose changes without replacing custom mounts or passwords. For [pinned versions](/en/docker-version/), follow the version instructions. For a compatible installation using the default `latest` tag, run this in the deployment folder:

```sh
docker compose pull
```

Only after that succeeds, run `docker compose up -d --wait`. To resume after a backup without changing images, skip the pull.

Check sign-in, family members, albums, previews and original downloads. To roll back, restore matching versions of the app, database, queue and files together, not just an older image.

## Optional: consolidate older previews

Schema upgrades don’t merge existing previews. With the source tools, stop API and worker and verify the same database and mounts. Dry-run `pnpm media:dedup` before applying with `pnpm media:dedup --apply`. The default batch size is 100. If `done` is `false`, append `--after` and the returned cursor to the current command. Track each run separately. Resolve unreadable, changed or missing files before retrying. See the [backfill tool reference](https://github.com/CodecWang/day-r/blob/main/apps/worker/README.md#offline-historical-media-deduplication).
