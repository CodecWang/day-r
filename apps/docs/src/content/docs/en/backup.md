---
title: Back up and update
description: Protect originals, accounts and albums before an upgrade or a move to another NAS.
---

**Copying your photos folder alone won’t restore Dayℝ.** Accounts, albums, ratings and tags also depend on the database. These steps are for the person managing the installation.

## Before an update

1. Wait for uploads and background jobs to finish. Ask everyone to pause using Dayℝ. Run `docker compose stop web api worker` in the deployment folder, leaving the database running.
2. Follow the [database export instructions](https://github.com/CodecWang/day-r/blob/main/docs/operations.md#backup-upgrade-and-rollback) for your operating system. Verify the export and test restoring it in a separate environment.
3. Run `docker compose stop`. Copy all photo directories, **including the hidden `.dayr-private` folder**. Include `.dayr-trash` to retain files in disk trash.
4. Save your deployment settings, all Compose files and the entire application data directory. The Windows installer uses Docker named volumes; back them up separately. Keep backups on a different drive with restricted access.

## Update and verify

Record your version. Read the [release notes](https://github.com/CodecWang/day-r/releases) and [database upgrade requirements](https://github.com/CodecWang/day-r/blob/main/libs/db/README.md) first. Follow any required migration steps. Never run empty-database initialization on an existing database.

For a compatible installation using the default `latest` tag, run this in the deployment folder:

```sh
docker compose pull
```

Only after that succeeds, run `docker compose up -d --wait`. To resume after a backup without changing images, skip the pull.

Check sign-in, family members, albums, previews and original downloads. To roll back, restore matching versions of the app, database, queue and files together, not just an older image.
