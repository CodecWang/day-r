<p align="center">
  <img src="apps/web/public/apple-touch-icon.png" width="88" height="88" alt="DayR Orbit logo">
</p>

<h1 align="center">Dayℝ</h1>

<p align="center">English · <a href="README.cn.md">简体中文</a></p>

Dayℝ is a modern, privacy-focused photo manager you can host yourself, with AI-powered features and smooth animations. Every day, right here!

| Who it's for     | I want to…                                                     | Start here                                                                                                                     |
| ---------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| First-time users | Run DayR on a computer or NAS with my existing photos          | [One-command Docker Compose installation](#docker-compose)                                                                     |
| Developers       | Contribute or test changes                                     | [Developer setup](#developer-setup) · [Development and CI](docs/development.md)                                                |
| Library users    | Search photo content offline                                   | [Semantic search](docs/product-specs/semantic-search.md)                                                                       |
| Administrators   | Sign in for the first time, recover an account or troubleshoot | [First sign-in](#first-sign-in) · [Account recovery](#password-changes-and-administrator-recovery) · [Operations](#operations) |
| Administrators   | Set folder permissions or use my own PostgreSQL and Redis      | [Manual Docker Compose installation](docs/docker-config.md) · [Run without Docker](#run-without-docker)                         |

<a id="docker-compose"></a>

## One-command Docker Compose installation

- Prerequisite: Docker Desktop (Linux containers on Windows) or Docker Engine with Compose v2.20 or newer.

For a new installation, create an **empty directory** for DayR's application data, separate from your photos. Run the command for your platform from that directory.

**macOS / Linux / NAS · Bash**:

```bash
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=en bash -c "$script" dayr
```

**Windows · PowerShell**:

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.ps1'))) -Language en
```

- Enter the absolute path to your photo folder, such as `/volume1/photos` or `D:\Photos`.
- Press Enter to keep read/write access and uploads enabled (recommended), or enter `n` for read-only access.

Check the folder and permissions, then enter `y` to save the configuration, pull the images and start DayR. Open [http://localhost:1224](http://localhost:1224) and enter the setup code within **15 minutes** to [create your administrator account](#first-sign-in).

> Already configured DayR? Don't rerun the installer. [Resume at the startup instructions](docs/docker-config.md#start) to manage the services.

## Developer setup

### Set up your environment

- Prerequisites: Node.js 26 and pnpm 12.x.

```sh
git clone https://github.com/CodecWang/day-r.git
cd day-r
pnpm dev:setup
```

If the repository has no `.env` file, the script prompts you to `Choose 1, 2 or 3`. Pick one of the options below. If `.env` already exists, the script reuses it and skips this prompt.

#### Option 1 (recommended): Start dedicated Docker services

Make sure Docker is running and press Enter to accept the default. The script creates `.env` and starts dedicated PostgreSQL and Redis instances with Docker Compose. Confirm when prompted to initialize the empty database.

#### Option 2: Connect to existing PostgreSQL and Redis services

Prepare a development database with PostgreSQL 17 or newer and pgvector 0.8 or newer. Enter `2` and provide the PostgreSQL and Redis connection details. The script saves them in `.env`.

- If the database is empty, the script asks for confirmation before initializing it.
- Use a dedicated Redis instance with `maxmemory-policy` set to `noeviction`. Never share a database or queue with production.

#### Option 3: Edit `.env` manually

For more control, enter `3`. The script copies `.env.example` to `.env` and exits.

1. Set `DATABASE_URL`, `REDIS_URL` and `LIBRARY_TIME_ZONE`.
2. Point `APP_DATA_ROOT` to a writable directory for application data. List your existing photo directories in `STORAGE_DIRS`, for example `'[{"path":"/srv/photos"}]'`. Keep application data separate from your photos. See [.env.example](.env.example) for optional settings.
3. Save `.env`, rerun `pnpm dev:setup` and follow the prompts to finish setup.

<a id="start-dev"></a>

### Start the development environment

Run `pnpm dev` to start Web, API and Worker together. Open http://localhost:1224 and enter the setup code within 15 minutes. Options 1 and 2 use `data/dev/photos` for test photos. Option 3 uses the directories you configured.

See [development commands](docs/development.md#development-commands) for HEIC dependencies, troubleshooting and stopping containers.

See [Development and CI](docs/development.md) for dependency boundaries, formatting, test scope, local image builds and releases.

### Code navigation and verification

- [Web](apps/web/README.md): Next.js, proxy, localization and themes. Read the [frontend guidelines](apps/web/AGENTS.md) before editing UI.
- [API](apps/api/README.md): Fastify routes, authentication and services. [DTO](libs/dto/README.md) defines shared contracts; [DB](libs/db/README.md) manages Prisma and SQL.
- [Worker](apps/worker/README.md): media jobs via the [queue](libs/queue/README.md). See [product specifications](docs/product-specs/README.md).

```sh
pnpm nx show project api           # List available tasks
pnpm nx test dto                   # Run tests for one project
pnpm nx run-many -t lint typecheck
pnpm nx run-many -t build -p api worker web
```

Format with `pnpm exec oxfmt path/to/file.ts`. Use isolated databases for [integration tests](libs/db/README.md) and [ingestion E2E](apps/api-e2e/README.md#ingestion-e2e). See the [quality gate](docs/architecture/quality-gate.md), [CI](.github/workflows/ci.yml) and [regression suite](.github/workflows/regression.yml).

## Run without Docker

Follow [developer setup](#developer-setup) through Prisma generation and database initialization, but skip the development servers. Use a dedicated unprivileged account with access to the photos and writable application storage.

```sh
pnpm nx run-many -t build -p api worker web
```

Keep the workspace dependencies and build outputs. Set `NODE_ENV=production` in `.env`. Run each command as a separate service from the repository root, after PostgreSQL and Redis are ready. Configure startup on boot, failure restarts and log rotation with your process manager.

```sh
node --env-file=.env apps/api/dist/main.js
node --env-file=.env apps/worker/dist/main.js
node --env-file=.env apps/web/scripts/next.mjs start --hostname 127.0.0.1
```

API listens on `127.0.0.1:1225` by default. Web uses `WEB_PORT` (default `1224`) and reads `API_PORT` at runtime without a rebuild. For a separate API host set server-only `API_ORIGIN` and keep the API private. Check `curl -fsS http://127.0.0.1:1225/health`, then sign in and scan a photo. The health endpoint tests HTTP liveness, not database connectivity or job processing.

## First sign-in

1. If you already have a valid setup code, skip this step. Otherwise, run `docker compose exec api node apps/api/dist/setup.js` in the deployment directory on the server, or `pnpm auth:setup` from a source checkout.
2. Enter the code within **15 minutes** and choose an administrator username and password (12–128 characters). Generating a new code immediately invalidates the old one. There's no public registration. Keep the code private.
3. Add the mounted photo folder or a subfolder as a [content source](docs/product-specs/content-sources.md). Mounting alone does not index photos. Check task progress and confirm that previews appear.
4. Optional: install the models for [offline face recognition](docs/product-specs/people.md). See [worker processing behavior](apps/worker/README.md#processing-behavior) for image format limitations.

Open **Explore → Places** to browse photos by location. Maps are offline by default. All members can choose a built-in, offline or online map in **Settings → Map → Map source**. Online options include OpenStreetMap, OpenTopoMap and custom HTTPS services. Once you confirm a provider, Explore, photo details and the full map request tiles from that provider, revealing the areas you browse. Your choice is stored only in the current browser and cleared on sign-out. See [map sources and privacy](docs/product-specs/places.md#map-source-and-consent) and [one-time GPS backfill](apps/worker/README.md#one-off-gps-backfill) for photos scanned before upgrading.

Library owners who are also system administrators can download [offline maps and administrative boundaries](docs/product-specs/places.md#built-in-downloads) in **Settings → Map**, or [import `.pmtiles` and WGS84 GeoJSON files](docs/product-specs/places.md#installation). Basemaps provide map detail, while boundaries identify places. The image includes only the catalog. Downloads and updates require confirmation and take effect without a restart. All libraries share packages stored in `DATA_DIR/appdata/maps/`. Replace the default catalog with [catalog.json](docs/product-specs/places.md#administrator-download-catalog), or use `[]` to disable downloads.

## Libraries, storage and family members

Use **Settings → My libraries** to create or switch libraries, invite members or transfer ownership. System administrators can select **Manage content sources** for the current library and set the default storage location for new libraries. Managed originals live in `.dayr-private` under the photo directory. **Include this hidden directory in your backups.**

See [libraries and permissions](docs/product-specs/libraries.md) and [storage](docs/storage.md) for single-disk, multi-disk and read-only setups, member roles and what happens to originals when you delete a library.

Before upgrading, back up your data. Single-library installations require the [multi-user database upgrade](libs/db/README.md#multi-user-upgrade). Existing multi-user installations need the [shared media schema](libs/db/README.md#shared-media-assets). New imports automatically reuse previews for identical files. You can optionally backfill existing libraries in batches during downtime without reimporting originals.

## Password changes and administrator recovery

Use **Settings → Account** with your current password. Renaming keeps devices signed in; changing the password signs out all devices.

If locked out, run `docker compose exec api node apps/api/dist/setup.js --reset` on the server, or `pnpm auth:reset` from the repository root. Verify the administrator and database before typing `RESET`. This revokes administrator sessions and prints a new setup code. Reload Web and reclaim the account. Memberships, sources, albums, ratings and pins are preserved. **Never clear PostgreSQL to reset a password.**

## Operations

### Remote access

Proxy HTTPS to `127.0.0.1:1224` on the same host. Set `BETTER_AUTH_URL` to the exact public Web origin including any nonstandard port, not the internal API. Forward `Origin`, cookies, `Set-Cookie` and `X-DayR-Request`. Don't cache `/api/v1`. Allow enough time and request size for 10 files of 50 MiB each plus multipart overhead. Keep API, PostgreSQL and Redis private. Protect and persist `APP_DATA_ROOT/auth.secret`; see [authentication settings](apps/api/README.md#authentication).

### Backup, upgrade and rollback

1. Drain jobs and stop writes. For Docker, run `docker compose stop web api worker`, then export the database. Check that the command succeeds and test restoring the backup.

   ```sh
   (umask 077; docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges \
     > "$HOME/dayr-$(date +%Y%m%d-%H%M%S).sql")
   ```

   In PowerShell use `cmd /c "docker compose exec -T postgres pg_dump -U dayr -d dayr --no-owner --no-privileges > dayr-backup.sql"` in a private directory with no existing backup of that name.

2. Run `docker compose stop`. Back up originals, `.env`, all Compose files and the entire `DATA_DIR`. The Windows installer uses [named volumes](docs/docker-config.md) instead of `DATA_DIR`; back them up before moving or deleting the stack. Staged uploads may be the only copies. Verify the storage locations before restarting.
3. Record the current version. Check the [database instructions](libs/db/README.md) before changing versions. Never replay the snapshot or run `prisma db push` on an existing database. Rescanning cannot restore metadata.
4. Docker: `latest` does not update running containers automatically. Check the [release notes](https://github.com/CodecWang/day-r/releases/latest) and merge any Compose changes without overwriting custom mounts or passwords. To switch from a pinned version, use the latest Compose file and remove `DAYR_IMAGE` from `.env`. To stay pinned, update the file and image tag together. Run `docker compose pull && docker compose up -d --wait`. Native: update source, reinstall locked dependencies, regenerate Prisma Client, rebuild and restart all three processes.
5. Verify sign-in, scans and previews. To roll back, restore matching application, database, queue, storage and keys in isolation and verify before switching back.

### Troubleshooting

| Symptom                           | Check first                                                                                                                              |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Startup failure or 502            | `docker compose ps -a` and `docker compose logs --tail=100 schema api worker web`; check ports, PostgreSQL initialization and Redis.     |
| Sign-in rejected                  | Browser origin, `WEB_PORT`, `BETTER_AUTH_URL`, proxy headers and setup code expiry.                                                      |
| Empty folders or failed uploads   | Host mount, Docker file sharing and enabled sources. Uploads need an explicit writable, non-ignored destination.                         |
| Stalled scans or missing previews | Worker logs, Redis, free space and image decoder support. For unreliable network filesystem events, use [scheduled scans](.env.example). |
