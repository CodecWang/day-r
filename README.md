# DayR

English · [简体中文](README.cn.md)

DayR is a self-hosted photo library. Browse your existing photos by date, organize albums, rate photos and optionally [recognize people offline](docs/product-specs/people.md).

| Who it's for     | I want to…                                                     | Start here                                                                                                                     |
| ---------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| First-time users | Run DayR on a computer or NAS with my existing photos          | [One-command Docker Compose installation](#docker-compose)                                                                     |
| Library users    | Search photo content offline                                   | [Semantic search](docs/product-specs/semantic-search.md)                                                                       |
| Administrators   | Sign in for the first time, recover an account or troubleshoot | [First sign-in](#first-sign-in) · [Account recovery](#password-changes-and-administrator-recovery) · [Operations](#operations) |
| Administrators   | Mount multiple photo folders or set permissions per folder     | [Manual Docker Compose installation](docs/docker-config.md)                                                                    |
| Administrators   | Use my own PostgreSQL, Redis and process manager               | [Run without Docker](#run-without-docker)                                                                                      |
| Developers       | Contribute or test changes                                     | [Developer setup](#developer-setup) · [Development and CI](docs/development.md)                                                |

## Docker Compose

- Prerequisite: Docker Desktop (Linux containers on Windows) or Docker Engine with Compose v2.20 or newer.

### One-command installation

Enter an **empty directory** for DayR's configuration, separate from your photos. Choose the command for your platform.

**Windows · PowerShell** (no WSL terminal required, [review script](tools/configure-compose.ps1)):

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.ps1'))) -Language en
```

**macOS / Linux / NAS · Bash** ([review script](tools/configure-compose.sh)):

```bash
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=en bash -c "$script" dayr
```

1. Enter an existing photo folder, e.g. `D:\Photos` or `/volume1/photos`. Access defaults to **read/write**. Enter `y` for read-only access. Uploads require write permission.
2. Choose a local port (default `1224`) and confirm the folder, permissions and version. The installer validates Compose, generates separate passwords, saves the configuration, pulls images and starts DayR.
3. Use the setup code within 15 minutes at [http://localhost:1224](http://localhost:1224) for [first sign-in](#first-sign-in). Add your photo folder as a content source. Adjust the port if needed. On a NAS, `localhost` means the NAS itself; use [HTTPS](#remote-access) for remote access.

- [Run a specific DayR version](docs/docker-config.md#1-download-compose)
- **Need multiple folders, custom permissions or a different data location?** See [Manual Docker Compose installation](docs/docker-config.md). If configuration already exists, [resume at startup](docs/docker-config.md#start) instead of rerunning the installer.

## First sign-in

1. If you don't already have a setup code, run `docker compose exec api node apps/api/dist/setup.js` on the server, or `pnpm auth:setup` from a source checkout.
2. Enter the code within **15 minutes** and choose an administrator username and password (12–128 characters). A new code invalidates any unused one. Keep it private. There's no public registration or email requirement.
3. Add a [content source](docs/product-specs/content-sources.md). In Docker select the mounted photo folder or a subfolder. Mounting alone does not index photos. Check task progress and confirm a preview appears.
4. Optional: install [local recognition models](docs/product-specs/people.md). See [worker processing behavior](apps/worker/README.md#processing-behavior) for image format limitations.

Open **Explore → Places** to browse GPS photos. Choose a [map source](docs/product-specs/places.md#map-source-and-consent) in **Settings → Map**. Maps stay offline until you confirm an online provider. See [GPS backfill](apps/worker/README.md#one-off-gps-backfill) for photos scanned before upgrading.
In **Settings → Map**, administrator owners can choose [built-in offline maps and administrative boundaries](docs/product-specs/places.md#built-in-downloads) or import local files. Only catalog metadata ships with DayR. Optional server-wide packages never download automatically. An administrator catalog replaces the defaults.

### Family and private libraries

In **Settings → My libraries**, create a private library or switch libraries.
Owners can send single-use invitation links to editors and viewers. Links last
seven days; no mail server is required. For read-only access to one album,
use **Share album** instead. See [libraries and identity](docs/product-specs/libraries.md).

Upgrading from a single-library installation requires the
[multi-user database upgrade](libs/db/README.md#multi-user-upgrade).
Existing multi-user deployments also need the
[shared media schema](libs/db/README.md#shared-media-assets). The historical
preview backfill is optional; new imports share derived files automatically.
Managed originals live in `.dayr-private` under a writable photo root.
Include hidden folders in backups. Administrators can select the default
in **Settings → Libraries → Default storage location for new libraries**.
Use **Manage content sources** on the current library for its sources. See [storage](docs/storage.md) or
the [中文图库、存储与权限指南](docs/libraries.cn.md).

## Developer setup

See [Development and CI](docs/development.md) for dependency boundaries, formatting, tests, local builds and releases.

### Prerequisites

- Windows, macOS or Linux, Node.js 26 (native Temporal) and the [pinned pnpm version](package.json). Only managed development services require Docker Compose.

```sh
git clone https://github.com/CodecWang/day-r.git
cd day-r
npm install -g pnpm@12.25.1
pnpm dev:setup
pnpm dev:doctor
pnpm dev
```

Without `.env`, press Enter for dedicated Docker services, choose `2` to connect to existing PostgreSQL and Redis, or `3` to create a template, edit it and rerun `pnpm dev:setup`. Existing configuration is reused without scanning ports or containers.

Open http://localhost:1224 and use the setup code within 15 minutes. `pnpm dev` runs Web, API and worker together. The first two options use `data/dev/photos` for test photos. Never use production services. See [development commands](docs/development.md#development-commands) for HEIC, troubleshooting and stopping containers.

### Existing services or manual setup

For existing services, provision a PostgreSQL 17 database with pgvector and a dedicated Redis (`noeviction`) first. Use host-reachable addresses and published ports for containers. Setup skips Docker and asks before initializing an empty database. Alternatively, to do everything manually with the PostgreSQL client:

```sh
pnpm install --frozen-lockfile
node -e "const fs = require('node:fs'); fs.copyFileSync('.env.example', '.env', fs.constants.COPYFILE_EXCL)"
```

1. Create an empty `dayr` database, enable pgvector with `CREATE EXTENSION vector` as an administrator in that database, grant `dayr` usage and create privileges on the public schema, and start Redis. Never share production data or queues with development. The queue prefix is fixed to `day-r`.
2. Edit `.env`: set `DATABASE_URL`, `REDIS_URL` and `LIBRARY_TIME_ZONE`. Create a writable `APP_DATA_ROOT` separate from the photo directories. Set `STORAGE_DIRS` to e.g. `'[{"path":"/srv/photos"}]'`. API and worker must see identical absolute paths.
3. Run the first command below **only for a new, empty database**. The PostgreSQL client doesn't read `DATABASE_URL`; match its host, port, user and database. Generating Prisma Client does not create tables.

```sh
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U dayr -d dayr -f libs/db/prisma/schema.sql
pnpm --filter @day-r/db exec prisma generate
pnpm nx build db
pnpm auth:setup
```

Run each command in a separate terminal from the repository root. Nx loads `.env`; shell variables take precedence.

```sh
pnpm nx serve api     # http://127.0.0.1:1225/health
pnpm nx serve worker  # background jobs
pnpm nx dev web       # http://localhost:1224
```

### Code navigation and verification

- [Web](apps/web/README.md): Next.js, proxy, localization and themes. Read the [frontend guidelines](apps/web/AGENTS.md) before editing UI.
- [API](apps/api/README.md): Fastify routes, authentication and services. [DTO](libs/dto/README.md) defines shared contracts; [DB](libs/db/README.md) manages Prisma and SQL.
- [Worker](apps/worker/README.md): media jobs via the [queue](libs/queue/README.md). See [product specifications](docs/product-specs/README.md).

```sh
pnpm nx show project api
pnpm nx test dto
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
