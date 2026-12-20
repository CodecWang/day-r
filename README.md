# DayR

English · [简体中文](README.cn.md)

DayR is a self-hosted photo library. Browse your existing folders by date, organize albums, rate photos and optionally [recognize people offline](docs/product-specs/people.md). Scanning leaves originals in place. **DayR is not a backup**: keep independent copies of your originals and database.

| I want to… | Start here |
| --- | --- |
| Run DayR on a computer or NAS | [Docker Compose](#docker-compose) |
| Search photo content offline | [Semantic search and model setup](docs/product-specs/semantic-search.md) |
| Contribute or test changes | [Developer setup](#developer-setup) · [Development and CI](docs/development.md) |
| Use my own PostgreSQL, Redis and process manager | [Run without Docker](#run-without-docker) |
| Manage an installation | [First sign-in](#first-sign-in) · [Account recovery](#password-changes-and-administrator-recovery) · [Operations](#operations) |

Only Web faces the browser. It proxies `/api/v1` to the API. The API and background worker share PostgreSQL, Redis and the same storage paths. The worker handles scans, previews and uploads without exposing a port.

## Docker Compose

**No clone, Node.js installation or local build required.** Install Docker Desktop or Docker Engine with Compose v2.20 or newer. The commands use Bash, curl and OpenSSL (on Windows, use WSL). Compose pulls DayR, PostgreSQL and Redis.

### One-command installation

On the Docker host, enter an **empty directory** for DayR's configuration and persistent data, separate from your photos. Review the [installer](tools/configure-compose.sh) before running it:

```bash
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=en bash -c "$script" dayr
```

Enter the absolute path to your existing photo directory. The installer defaults to **read/write** for uploads; choose `y` for read-only archives. It does not change photo permissions. Choose a local port (default `1224`) and confirm the settings. The installer validates Compose, saves `.env` and `compose.yaml`, pulls images, starts services and prints a 15-minute setup code. Open [http://localhost:1224](http://localhost:1224) for [first sign-in](#first-sign-in) and add your photo folder as a content source. On a NAS, use [HTTPS](#remote-access) for remote access.

Linux amd64 and arm64 are supported. Append a release tag after `dayr` to pin both Compose and the image. The `v0.1.3` fallback on a missing release asset uses the old MySQL stack, **not PostgreSQL**. Use the documentation from that tag for older releases.

**PostgreSQL requires a fresh deployment.** Keep MySQL installations pinned. Do not point a new stack at old data or Redis. See [ADR 0007](docs/architecture/decisions/0007-postgresql.md).

**Need multiple photo directories, custom permissions or a different data location?** See [Manual Docker Compose installation and configuration](docs/docker-config.md). Never rerun the installer on an existing installation. If startup failed after configuration, [resume at startup](docs/docker-config.md#start).

## First sign-in

1. If you don't already have a setup code, run `docker compose exec api node apps/api/dist/setup.js` on the server, or `pnpm auth:setup` from a source checkout.
2. Enter the code within **15 minutes** and choose an administrator username and password (12–128 characters). A new code invalidates any unused one. Keep it private. There's no public registration or email requirement.
3. Add a [content source](docs/product-specs/content-sources.md). In Docker select the mounted photo folder or a subfolder. Mounting alone does not index photos. Check task progress and confirm a preview appears.
4. Optional: install [local recognition models](docs/product-specs/people.md). See [worker processing behavior](apps/worker/README.md#processing-behavior) for image format limitations.

Open **Explore → Places** to browse GPS photos. Choose a [map source](docs/product-specs/places.md#map-source-and-consent) in **Settings → Map**. Maps stay offline until you confirm an online provider. See [GPS backfill](apps/worker/README.md#one-off-gps-backfill) for photos scanned before upgrading.
In **Settings → Map**, administrator owners can choose [built-in offline maps and administrative boundaries](docs/product-specs/places.md#built-in-downloads) or import local files. Only catalog metadata ships with DayR. Optional server-wide packages never download automatically. An administrator catalog replaces the defaults.

## Developer setup

On macOS, Linux or WSL2, start Docker with Compose and install Node.js 26 (native Temporal). Use the [pinned pnpm version](package.json).

```sh
git clone https://github.com/CodecWang/day-r.git
cd day-r
npm install -g pnpm@12.25.1
pnpm dev:setup
pnpm dev:doctor
pnpm dev
```

Open http://localhost:1224 and use the setup code within 15 minutes. `pnpm dev` runs Web, API and worker together. Without an existing `.env`, setup creates a private configuration and starts dedicated PostgreSQL and Redis containers. Put test photos in `data/dev/photos`. Never use production services. See [development commands](docs/development.md#development-commands) for HEIC, troubleshooting and stopping containers.

### Existing services or manual setup

For your own PostgreSQL 17 and dedicated Redis (`noeviction`), configure `.env` **before** `pnpm dev:setup`. It will skip Docker and ask before initializing an empty database. Alternatively, to do everything manually with the PostgreSQL client:

```sh
pnpm install --frozen-lockfile
test -e .env || cp .env.example .env
```

1. Create an empty `dayr` database, grant the `dayr` user access and start Redis. Never share production data or queues with development. The queue prefix is fixed to `day-r`.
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

Follow [first sign-in](#first-sign-in). See the [development and CI guide](docs/development.md) for the code map, formatting, tests, local image builds and publishing. See [product specifications](docs/product-specs/README.md) for expected behavior.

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

2. Run `docker compose stop`. Back up originals, `.env`, `compose.yaml` and the entire `DATA_DIR`. Staged uploads may be the only copies. Back up equivalent paths on native installations. Removing containers does not delete bind-mounted data. Verify the host paths before restarting, especially after moving the Compose file.
3. Record the current version. Check the [database instructions](libs/db/README.md) before changing versions. Never replay the snapshot or run `prisma db push` on an existing database. There is no in-place switch from MySQL. Rescanning cannot restore metadata.
4. Docker: `latest` does not update running containers automatically. Check the [release notes](https://github.com/CodecWang/day-r/releases/latest) and merge any Compose changes without overwriting custom mounts or passwords. To switch from a pinned version, use the latest Compose file and remove `DAYR_IMAGE` from `.env`. To stay pinned, update the file and image tag together. Run `docker compose pull && docker compose up -d --wait`. Native: update source, reinstall locked dependencies, regenerate Prisma Client, rebuild and restart all three processes.
5. Verify sign-in, scans and previews. To roll back, restore matching application, database, queue, storage and keys in isolation and verify before switching back.

### Troubleshooting

| Symptom | Check first |
| --- | --- |
| Startup failure or 502 | `docker compose ps -a` and `docker compose logs --tail=100 schema api worker web`; check ports, PostgreSQL initialization and Redis. |
| Sign-in rejected | Browser origin, `WEB_PORT`, `BETTER_AUTH_URL`, proxy headers and setup code expiry. |
| Empty folders or failed uploads | Host mount, Docker file sharing and enabled sources. Uploads need an explicit writable, non-ignored destination. |
| Stalled scans or missing previews | Worker logs, Redis, free space and image decoder support. For unreliable network filesystem events, use [scheduled scans](.env.example). |
