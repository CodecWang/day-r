---
title: Back up and update
description: Protect originals, accounts and albums before an upgrade or a move to another NAS.
---

**Copying your photos folder alone won’t restore Dayℝ.** Accounts, albums, ratings and tags also depend on the database. These steps are for the person managing the installation.

These commands assume Docker Compose. For native installations, stop writes with your process manager and use PostgreSQL tools and your actual storage paths directly.

## Before an update

1. Record the actual image versions, not just `latest`. Ask everyone to pause using Dayℝ, stop other programs writing to photo folders and wait for uploads and [background jobs](/en/import/#tasks) to finish. Run `docker compose stop web api worker` in the deployment folder, leaving the database running.
2. Export PostgreSQL. Verify success and [test the restore](#restore) in isolation. In Bash:

   ```sh
   (umask 077; set -C; docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges \
     > "$HOME/dayr-$(date +%Y%m%d-%H%M%S).sql")
   ```

   In PowerShell, check that no file with this name exists in your private deployment directory, then run:

   ```powershell
   cmd /c "docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges > dayr-backup.sql"
   ```

3. Run `docker compose stop`. Copy all photo directories, **including the hidden `.dayr-private` folder**. Include `.dayr-trash` to retain files in disk trash.
4. Save `.env`, all Compose files and the entire [`DATA_DIR`](/en/docker-config/#data), including the database, queue, signing key and staged uploads that may be the only copies. The Windows installer uses Docker named volumes; back them up separately. Keep backups on a different drive with restricted access.

A failed dump can still leave a SQL file. Check file counts, sizes and checksums on the backup. If you’re only backing up, run `docker compose up -d --wait` in the original directory after copying to resume service.

<a id="restore"></a>

## Test a restore from a stopped installation

Rehearse on an isolated machine with compatible hardware and the same image versions, including PostgreSQL and pgvector. **Never point the test instance at production storage or your only backup.**

1. Restore `.env`, `compose.yaml` and overrides into a new folder. Keep the original passwords and pin the original images. Copy photos and application data from the same backup into separate empty directories, preserving hidden files, modification times, numeric owners and permissions.
2. Point `PHOTOS_DIR`, `DATA_DIR` and all other host mounts at the test copies. Keep source paths such as `/photos` unchanged inside the API and worker. Check that `DATA_DIR` contains `appdata`, `postgres` (including `PG_VERSION`) and `redis`, without an extra `data` level. With the Windows installer, restore these three sets of data into fresh volumes of the same names in the test project. Changing `DATA_DIR` alone won’t work. Never run `docker compose down -v`.
3. Run `docker compose config` in the test deployment directory. Verify the resolved mounts, images and access URL. Keep the output private: it includes passwords. Then run:

   ```sh
   docker compose up -d --wait
   docker compose ps -a
   ```

4. Sign in with an existing account. Check library members, albums, ratings and previews, compare [downloaded originals](/en/browse/#download) with the backup and check Task center. If asked to create an administrator, or if libraries are empty or many files are missing, run `docker compose stop` immediately. Check mounts and backup dates before initializing or scanning anything.

For a real restore, stop the original instance and save a copy of its current state first. Restore to a new location as above. Switch traffic only after verification. If checks fail, stop the new instance and keep the original configuration and data for rollback.

### If you only have a SQL dump

SQL doesn’t include originals, the signing key or the Redis queue. It can’t restore the whole installation. Default Compose creates tables in `dayr` on first startup with empty storage. **Don’t import the dump directly into that database or production.** In an isolated Compose test instance of the same version, use the existing `dayr` role and a separate empty database to test a trusted dump (Bash; replace the file path):

```sh
docker compose exec -T postgres createdb -U postgres -T template0 -O dayr dayr_check &&
docker compose exec -T postgres psql -X -U postgres -d dayr_check -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION vector' &&
docker compose exec -T postgres psql -X -U postgres -d dayr_check -v ON_ERROR_STOP=1 < ./dayr-backup.sql
```

All three commands must succeed. Check the tables with `docker compose exec -T postgres psql -X -U postgres -d dayr_check -c '\dt'`. This tests whether the dump loads. It doesn’t switch the app database or restore production privileges. If it fails, use a new empty database rather than rerunning against a partial import.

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
