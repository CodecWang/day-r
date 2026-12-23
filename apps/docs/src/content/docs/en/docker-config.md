---
title: Configure Docker Compose
description: Choose mounts, permissions, environment variables and persistent storage.
---

For one photo directory, try the [one-command installer](/en/install/). Run all commands on the Docker host.

**Existing installation?** Back up `.env` and all Compose files in the original deployment directory. Skip the download and password generation. [Edit settings](#env), [add folders](#folders) or [resume startup](#start). Read [version management](/en/docker-version/) before changing versions.

**Windows PowerShell:** Run the [one-command installer](/en/install/), then edit `.env` using the table in step 2. Skip the Bash commands below. Use paths such as `D:/Family Photos`; network shares must be accessible to Docker Desktop. Copied paths use Windows separators.

The Windows installer stores application data, PostgreSQL and Redis in Docker named volumes instead of `DATA_DIR`. Include those volumes in backups. **Do not run `docker compose down -v` or overwrite the generated `compose.override.yaml`.** Merge extra mounts into its existing `api` and `worker` entries, keeping `appdata:/data`.

## 1. Download Compose

Use Docker Compose v2.20 or later, Bash, curl and OpenSSL. Choose a persistent location outside your photo directories. Select a [published PostgreSQL release](https://github.com/CodecWang/day-r/releases) and use the same tag for the file and image. If no compatible release is available, use the [local image build](https://github.com/CodecWang/day-r/blob/main/docs/development.md#build-a-local-image).

```bash
read -r -p 'PostgreSQL release tag: ' version
mkdir dayr && cd dayr &&
curl -fsSL "https://raw.githubusercontent.com/CodecWang/day-r/$version/compose.yaml" -o compose.yaml &&
grep -q DAYR_DB_PASSWORD compose.yaml
```

<a id="env"></a>

## 2. Create and edit `.env`

For a **new installation only**, run this beside `compose.yaml` in the same shell. For a local build, set `image=dayr:local` first. The command generates two independent passwords and refuses to overwrite `.env`. Keep the file private. The developer `.env.example` is not a Compose template.

```bash
(
  set -euC
  umask 077
  grep -q DAYR_DB_PASSWORD compose.yaml || { echo 'Expected PostgreSQL Compose'; exit 1; }
  db=$(openssl rand -hex 32)
  root=$(openssl rand -hex 32)
  cat > .env <<EOF
DAYR_IMAGE=${image:-ghcr.io/codecwang/day-r:${version:?Set the release tag}}
PHOTOS_DIR='/volume1/photos'
PHOTOS_READ_ONLY=true
DAYR_DB_PASSWORD=$db
POSTGRES_PASSWORD=$root
DATA_DIR=./data
WEB_PORT=1224
LIBRARY_TIME_ZONE=Asia/Shanghai
BETTER_AUTH_URL=
EOF
)
```

Open `.env` in an editor, e.g. `nano .env`. **Change `PHOTOS_DIR` first, then check permissions, disk location and time zone.** Start with read-only access to an existing collection. Enable uploads after verifying the scan. Leave the network settings unchanged for local access unless the port is taken.

| Variable               | Recommendation                                                                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DAYR_IMAGE`           | Pin the image to match the Compose file. Some releases require an explicit image. `latest` can change on the next pull.                                                                        |
| `PHOTOS_DIR`           | Required. An existing absolute path on the Docker host, mounted at `/photos`.                                                                                                                  |
| `PHOTOS_READ_ONLY`     | `true` if omitted. The installer writes `false` unless you choose read-only. Uploads require `false` and write access for UID/GID 1000. Disk deletion also requires per-source permission.     |
| `DAYR_DB_PASSWORD`     | Required. Keep the generated 64-character hex password used by DayR to connect to PostgreSQL.                                                                                                  |
| `POSTGRES_PASSWORD`    | Required. Separate PostgreSQL administrator password. Neither password is your DayR login.                                                                                                     |
| `COMPOSE_PROJECT_NAME` | Defaults to the directory name. Keep the installer-generated name. Use distinct names and ports for separate installations.                                                                    |
| `DATA_DIR`             | Defaults to `./data` beside `compose.yaml`. Choose a persistent local disk separate from all photos. [Move existing data](/en/backup/#move) first. An empty directory starts a fresh instance. |
| `WEB_PORT`             | Defaults to `1224`, bound to `127.0.0.1` only.                                                                                                                                                 |
| `DAYR_LANG`            | Web default (`zh` or `en`) saved by the installer. Saved user preferences take precedence. Leave empty to use the browser language, falling back to Chinese.                                   |
| `LIBRARY_TIME_ZONE`    | Defaults to `Asia/Shanghai`. Set your library's IANA time zone.                                                                                                                                |
| `BETTER_AUTH_URL`      | Leave empty locally. For remote access see [HTTPS reverse proxy](/en/operations/#remote-access).                                                                                               |

<a id="folders"></a>

## 3. Add more photo directories if needed

For a single directory, [skip to startup](#start). If all folders share the same permissions under `/photos`, select individual subdirectories as content sources after signing in. Do not select both a parent and its child.

For separate disks, `.env` alone cannot create mounts. To keep `/photos` and add a read-only `/archive`, append these lines to `.env`. Both host directories must already exist and must not overlap. Mount network shares on the host first.

```dotenv
ARCHIVE_DIR='/volume2/archive'
ARCHIVE_READ_ONLY=true
```

Create `compose.override.yaml` beside `compose.yaml`:

```yaml
x-archive: &archive
  type: bind
  source: ${ARCHIVE_DIR:?Set ARCHIVE_DIR}
  target: /archive
  read_only: ${ARCHIVE_READ_ONLY:-true}
  bind:
    create_host_path: false

x-storage: &storage
  volumes:
    - *archive
  environment:
    STORAGE_DIRS: '[{"path":"/photos"},{"path":"/archive"}]'

services:
  api: *storage
  worker: *storage
```

Compose loads the override automatically. If using explicit files, pass `-f compose.yaml -f compose.override.yaml`. Include both in backups. For each additional directory, add its own mount and permission settings and include its unique **container path** in `STORAGE_DIRS`. API and worker must see identical paths. Keep existing container paths stable.

### Show and copy host paths

The bundled Compose file uses `PHOTOS_DIR` automatically. For example, `/photos/trip/a.jpg` appears as `/volume1/photos/trip/a.jpg` on the NAS, not a local path on the browser's computer.

For multiple mounts, replace the `environment` block under `x-storage` above with the following. Only users who can already see a path see its host equivalent.

```yaml
environment:
  STORAGE_DIRS: '[{"path":"/photos","displayPathEnv":"DAYR_DISPLAY_PHOTOS"},{"path":"/archive","displayPathEnv":"DAYR_DISPLAY_ARCHIVE"}]'
  DAYR_DISPLAY_PHOTOS: ${PHOTOS_DIR:?Set PHOTOS_DIR}
  DAYR_DISPLAY_ARCHIVE: ${ARCHIVE_DIR:?Set ARCHIVE_DIR}
```

<a id="start"></a>

## 4. Validate and start

Run each command in the deployment directory. Stop on errors. `config --quiet` validates without printing passwords. Skip `pull` for configuration-only changes to avoid an unintended upgrade.

```sh
docker compose config --quiet
docker compose config --images
docker compose pull
docker compose up -d --wait
docker compose ps
```

After edits run `docker compose up -d --wait`; `restart` does not reload settings. On failure check `docker compose ps -a` and `docker compose logs --tail=100`. The one-shot `schema` service normally shows `Exited (0)`.

## 5. Sign in and verify the mounts

If the administrator is unclaimed and you have no valid code, [generate one](/en/help/#setup). Complete [first sign-in](/en/install/#first-sign-in), replacing port `1224` if needed.

Mounting folders does not add them to the library. In Content sources, select the photo and archive folders or their subdirectories by host folder name. Scan a small folder first and verify the photos appear and the read-only archive cannot receive uploads.

## Public demo (demo branch only)

The demo entry lets visitors switch languages and remembers their choice in
the browser. With no saved choice or `DAYR_LANG`, the demo follows the browser
language and falls back to English.

**`DAYR_DEMO_MODE=true` makes the default library (ID 1) publicly browsable.**
Use dedicated sample photos, storage, PostgreSQL and Redis. Check rights, paths,
faces and GPS/EXIF data; visitors can still save previews.

Build `docker build -t dayr:demo .` from this branch and use its Compose file
with `DAYR_IMAGE=dayr:demo` and `PHOTOS_READ_ONLY=true`. Skip `docker compose pull`.
Keep public access closed and demo mode off while setting up the administrator,
scanning the sample source and generating previews and optional AI indexes.
Then set `DAYR_DEMO_MODE=true` and `BETTER_AUTH_URL` to the public HTTPS origin.
Run `docker compose up -d --wait` and verify **Try the demo** in a private window
before opening the Web proxy. Close public access before disabling demo mode
for maintenance. Never expose API or database ports.

For an existing demo database, back up and stop old services, run
`libs/db/prisma/changes/demo-albums.sql` and `libs/db/prisma/changes/demo-tags.sql`
in order as the table owner (skip scripts already applied), then upgrade
both the guest and admin services. Fresh databases need no migration.

Guests get one-hour viewer sessions with a countdown, private albums, tags,
favorites, ratings and pins. They can organize existing photos, see the
library name, task history and live progress, model status, map preferences,
dashboard and About. Task filenames, member details and source locations are
omitted from demo settings. New guests get editable private copies of sample
albums and their photo links, not copies of the files. Sample tags remain read-only.
Each new session inherits the default administrator's album pins and pin times.
Changes to these pins affect only the guest's copies.
OpenStreetMap is enabled on demo entry. Switch to offline in Settings → Map. When enabled,
opening maps discloses the visitor's IP address and viewed area to OpenStreetMap. Simulated
uploads preview files, detect duplicate names within the selection and show
progress locally without sending files or filenames or creating jobs. Real
uploads, original downloads, regular login and management are unavailable.
Logout deletes the guest, their albums, tags and links, never photos. The demo API cleans up expired guests
at startup and every ten minutes. Hybrid and semantic searches share a limit
of 30 requests per minute per API instance. Add rate limits at the public proxy.

<a id="data"></a>

## Where data lives

Docker creates the data subdirectories on first start. Use a local filesystem supporting Linux permissions and ownership. If you pre-create `appdata`, grant UID/GID 1000 write access.

| Data                                             | Container path             | Persistent location       |
| ------------------------------------------------ | -------------------------- | ------------------------- |
| Originals and completed uploads                  | `/photos`                  | Host `PHOTOS_DIR`         |
| Previews, models, staged uploads and signing key | `/data`                    | `DATA_DIR/appdata`        |
| Accounts, libraries, albums and ratings          | `/var/lib/postgresql/data` | `DATA_DIR/postgres`       |
| Queued jobs                                      | Redis `/data`              | `DATA_DIR/redis` with AOF |

The `schema` service stages the database snapshot and role setup in `postgres-init`, a disposable named volume without user data. PostgreSQL enables pgvector and imports the snapshot **only on an empty database directory**. Changing `.env` does not rotate existing passwords.
