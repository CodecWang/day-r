# DayR

English · [简体中文](README.cn.md)

DayR is a self-hosted photo library. Browse your existing folders by date, organize albums, rate photos and optionally [recognize people offline](docs/product-specs/people.md). Scanning leaves originals in place. **DayR is not a backup**: keep independent copies of your originals and database.

| I want to… | Start here |
| --- | --- |
| Run DayR on a computer or NAS | [Docker Compose](#docker-compose) |
| Search photo content offline | [Semantic search and model setup](docs/product-specs/semantic-search.md) |
| Contribute or test changes | [Developer setup](#developer-setup) · [Development and CI](docs/development.md) |
| Use my own MySQL, Redis and process manager | [Run without Docker](#run-without-docker) |
| Manage an installation | [First sign-in](#first-sign-in) · [Account recovery](#password-changes-and-administrator-recovery) · [Operations](#operations) |

Only Web faces the browser. It proxies `/api/v1` to the API. The API and background worker share MySQL, Redis and the same storage paths. The worker handles scans, previews and uploads without exposing a port.

## Docker Compose

**No clone, Node.js installation or local build required.** Install Docker Desktop or Docker Engine with Compose v2.20 or newer. The commands use Bash, curl and OpenSSL (on Windows, use WSL). Compose pulls DayR, MySQL and Redis.

Download the Compose file from the [latest stable release](https://github.com/CodecWang/day-r/releases/latest). It defaults to `ghcr.io/codecwang/day-r:latest` for Linux amd64 and arm64. No version number is required. For an older release or if the first Compose asset is not yet published, see [Pin a version](#pin-a-version).

```sh
mkdir dayr && cd dayr &&
curl -fsSL https://github.com/CodecWang/day-r/releases/latest/download/compose.yaml -o compose.yaml
```

### 1. Choose your photos and generate passwords

For a fresh install only, change the first line to an **existing directory on the Docker host**, not an entire disk. This creates two independent passwords and refuses to overwrite an existing `.env`.

```sh
photos='/absolute/path/to/photos'
(
  set -euC
  umask 077
  test -d "$photos" || { echo "Directory not found: $photos"; exit 1; }
  db=$(openssl rand -hex 32)
  root=$(openssl rand -hex 32)
  printf "PHOTOS_DIR='%s'\nMYSQL_PASSWORD=%s\nMYSQL_ROOT_PASSWORD=%s\n" \
    "$photos" "$db" "$root" > .env
)
```

Alternatively, create `.env` manually with `PHOTOS_DIR`, `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD`. Use separate random 64-character hex passwords. Keep this file private. [`.env.example`](.env.example) is for source installations, not Compose.

| Optional setting | Default | Purpose |
| --- | --- | --- |
| `DAYR_IMAGE` | `ghcr.io/codecwang/day-r:latest` | Override with a [fixed version](#pin-a-version) or a [local build](docs/development.md#build-a-local-image). |
| `DATA_DIR` | `./data` | Host data directory relative to `compose.yaml`, or an absolute path such as `/volume1/docker/dayr/data`. Keep it separate from `PHOTOS_DIR`. |
| `PHOTOS_READ_ONLY` | `true` | For uploads or moving originals to `.dayr-trash`, set `false` and grant UID/GID 1000 write access to the intended directories. Keep archives read-only. |
| `WEB_PORT` | `1224` | Host port, bound only to `127.0.0.1`. |
| `LIBRARY_TIME_ZONE` | `Asia/Shanghai` | Set the library's IANA time zone. |
| `BETTER_AUTH_URL` | Unset | For remote access, use the exact public HTTPS origin, e.g. `https://photos.example.org`. |

### 2. Start DayR

```sh
docker compose config --quiet
docker compose pull
docker compose up -d --wait
docker compose ps
docker compose exec api node apps/api/dist/setup.js
```

Use the code from the last command at [http://localhost:1224](http://localhost:1224) for [first sign-in](#first-sign-in). On a NAS, `localhost` means the NAS itself. Configure [HTTPS](#remote-access) before signing in remotely.

The one-shot `schema` service prepares the application directory, copies the [database snapshot](libs/db/prisma/schema.sql) from the image and exits with status 0. MySQL imports it **only on an empty database directory**. After editing `.env`, run `docker compose up -d --wait` to apply changes. A restart alone won't reload settings, and changing password variables won't rotate existing database passwords.

| Data | Container path | Persistent location |
| --- | --- | --- |
| Originals and completed uploads | `/photos` | Host `PHOTOS_DIR` |
| Previews, models, staged uploads and signing key | `/data` | `DATA_DIR/appdata` |
| Accounts, libraries, albums and ratings | `/var/lib/mysql` | `DATA_DIR/mysql` |
| Queued jobs | Redis `/data` | `DATA_DIR/redis` with AOF |

Docker creates these subdirectories on first start. Use a dedicated local filesystem that supports Linux ownership and permissions. If you pre-create `appdata`, grant UID/GID 1000 write access. The only named volume, `mysql-init`, holds a disposable SQL snapshot, not your database.

**Upgrading from named volumes?** Stop and [migrate the existing data](docs/storage.md#moving-compose-data) before switching. An empty `DATA_DIR` starts a fresh installation.

For multiple folders, update both `x-backend.volumes` and `x-env.STORAGE_DIRS` in [Compose](compose.yaml). Use absolute container paths and keep existing paths stable. See [storage and migration](docs/storage.md).

### Pin a version

For a fresh install, choose a [published image](https://github.com/CodecWang/day-r/pkgs/container/day-r) and download the matching tagged file **instead of** the latest one:

```sh
mkdir dayr && cd dayr &&
curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/v0.1.3/compose.yaml -o compose.yaml
```

After step 1, add `DAYR_IMAGE=ghcr.io/codecwang/day-r:v0.1.3` to `.env` before starting. Replace `v0.1.3` in both places to choose another version. Existing installations stay pinned until you change that setting.

## First sign-in

1. If you don't already have a setup code, run `docker compose exec api node apps/api/dist/setup.js` on the server, or `pnpm auth:setup` from a source checkout.
2. Enter the code within **15 minutes** and choose an administrator username and password (12–128 characters). A new code invalidates any unused one. Keep it private. There's no public registration or email requirement.
3. Add a [content source](docs/product-specs/content-sources.md). In Docker select `/photos` or a subfolder, not the host path. Mounting alone does not index photos. Check task progress and confirm a preview appears.
4. Optional: install [local recognition models](docs/product-specs/people.md). See [worker processing behavior](apps/worker/README.md#processing-behavior) for image format limitations.

Open **Explore → Places** to browse GPS photos. Choose a [map source](docs/product-specs/places.md#map-source-and-consent) in **Settings → Map**. Maps stay offline until you confirm an online provider. See [GPS backfill](apps/worker/README.md#one-off-gps-backfill) for photos scanned before upgrading.
In **Settings → Map**, administrator owners can choose [built-in offline maps and administrative boundaries](docs/product-specs/places.md#built-in-downloads) or import local files. Only catalog metadata ships with DayR. Optional server-wide packages never download automatically. An administrator catalog replaces the defaults.

## Developer setup

Use Node.js 26 (native Temporal), the [pinned pnpm version](package.json), MySQL 8.4 server and client, and a dedicated Redis instance (recommended: Redis 8 with `noeviction`).

```sh
git clone https://github.com/CodecWang/day-r.git
cd day-r
npm install -g pnpm@12.25.1
pnpm install --frozen-lockfile
test -e .env || cp .env.example .env
```

1. Create an empty `dayr` database, grant the `dayr` user access and start Redis. Never share production data or queues with development. The queue prefix is fixed to `day-r`.
2. Edit `.env`: set `DATABASE_URL`, `REDIS_URL` and `LIBRARY_TIME_ZONE`. Create a writable `APP_DATA_ROOT` separate from the photo directories. Set `STORAGE_DIRS` to e.g. `'[{"path":"/srv/photos"}]'`. API and worker must see identical absolute paths.
3. Run the first command below **only for a new, empty database**. The MySQL client doesn't read `DATABASE_URL`; match its host, port, user and database. Generating Prisma Client does not create tables.

```sh
mysql -h 127.0.0.1 -P 3306 -u dayr -p dayr < libs/db/prisma/schema.sql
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

Keep the workspace dependencies and build outputs. Set `NODE_ENV=production` in `.env`. Run each command as a separate service from the repository root, after MySQL and Redis are ready. Configure startup on boot, failure restarts and log rotation with your process manager.

```sh
node --env-file=.env apps/api/dist/main.js
node --env-file=.env apps/worker/dist/main.js
node --env-file=.env apps/web/scripts/next.mjs start --hostname 127.0.0.1
```

API listens on `127.0.0.1:1225` by default. Web uses `WEB_PORT` (default `1224`) and reads `API_PORT` at runtime without a rebuild. For a separate API host set server-only `API_ORIGIN` and keep the API private. Check `curl -fsS http://127.0.0.1:1225/health`, then sign in and scan a photo. The health endpoint tests HTTP liveness, not database connectivity or job processing.

## Password changes and administrator recovery

Use **Settings → Account** with your current password. Renaming keeps devices signed in; changing the password signs out all devices.

If locked out, run `docker compose exec api node apps/api/dist/setup.js --reset` on the server, or `pnpm auth:reset` from the repository root. Verify the administrator and database before typing `RESET`. This revokes administrator sessions and prints a new setup code. Reload Web and reclaim the account. Memberships, sources, albums, ratings and pins are preserved. **Never clear MySQL to reset a password.**

## Operations

### Remote access

Proxy HTTPS to `127.0.0.1:1224` on the same host. Set `BETTER_AUTH_URL` to the exact public Web origin including any nonstandard port, not the internal API. Forward `Origin`, cookies, `Set-Cookie` and `X-DayR-Request`. Don't cache `/api/v1`. Allow enough time and request size for 10 files of 50 MiB each plus multipart overhead. Keep API, MySQL and Redis private. Protect and persist `APP_DATA_ROOT/auth.secret`; see [authentication settings](apps/api/README.md#authentication).

### Backup, upgrade and rollback

1. Drain jobs and stop writes. For Docker, run `docker compose stop web api worker`, then export the database. Check that the command succeeds and test restoring the backup.

   ```sh
   (umask 077; docker compose exec -T mysql sh -c \
     'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump --single-transaction --no-tablespaces -u dayr dayr' \
     > "$HOME/dayr-$(date +%Y%m%d-%H%M%S).sql")
   ```

2. Run `docker compose stop`. Back up originals, `.env`, `compose.yaml` and the entire `DATA_DIR`. Staged uploads may be the only copies. Back up equivalent paths on native installations. Removing containers does not delete bind-mounted data. Verify the host paths before restarting, especially after moving the Compose file.
3. Record the current version. Review [database upgrades](libs/db/README.md), including the [additive authentication upgrade for Phase 1 libraries](libs/db/README.md#phase-2-upgrade). Apply only relevant changes. Never replay the snapshot or run `prisma db push` on an existing database. The [library schema](docs/product-specs/libraries.md) has no in-place upgrade from the old single-user schema. Rescanning cannot restore metadata.
4. Docker: `latest` does not update running containers automatically. Check the [release notes](https://github.com/CodecWang/day-r/releases/latest) and merge any Compose changes without overwriting custom mounts or passwords. To switch from a pinned version, use the latest Compose file and remove `DAYR_IMAGE` from `.env`. To stay pinned, update the file and image tag together. Run `docker compose pull && docker compose up -d --wait`. Native: update source, reinstall locked dependencies, regenerate Prisma Client, rebuild and restart all three processes.
5. Verify sign-in, scans and previews. To roll back, restore matching application, database, queue, storage and keys in isolation and verify before switching back.

### Troubleshooting

| Symptom | Check first |
| --- | --- |
| Startup failure or 502 | `docker compose ps -a` and `docker compose logs --tail=100 schema api worker web`; check ports, MySQL initialization and Redis. |
| Sign-in rejected | Browser origin, `WEB_PORT`, `BETTER_AUTH_URL`, proxy headers and setup code expiry. |
| Empty folders or failed uploads | Host mount, Docker file sharing and enabled sources. Uploads need an explicit writable, non-ignored destination. |
| Stalled scans or missing previews | Worker logs, Redis, free space and image decoder support. For unreliable network filesystem events, use [scheduled scans](.env.example). |
