<p align="center">
  <img src="apps/web/public/apple-touch-icon.png" width="88" height="88" alt="DayR Orbit logo">
</p>

<h1 align="center">Dayℝ</h1>

<p align="center">English · <a href="README.cn.md">简体中文</a></p>

Dayℝ is a modern, self-hosted, privacy-first AI photo management app with family sharing, multi-user support, and fluid animations. Every day, right here!

| I want to…                                                           | Start here                                                                          |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Run DayR on a computer or NAS with my existing photos                | [One-command Docker Compose installation](#docker-compose)                          |
| Change the code or run tests                                         | [Developer setup](#developer-setup)                                                 |
| Use multiple photo folders or existing PostgreSQL and Redis services | [Manual Docker setup](docs/docker-config.md) · [Run without Docker](docs/native.md) |

<a id="docker-compose"></a>

## Docker Compose deployment

### Automatic installation

- Prerequisite: Docker Desktop (Linux containers on Windows) or Docker Engine with Compose v2.20 or newer.

Create an **empty directory** for DayR's application data, separate from your photos. Run the installer from that directory.

**macOS / Linux / NAS · Bash**:

```bash
mkdir dayr-deploy && cd dayr-deploy
script=$(curl -fsSL https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.sh) && DAYR_LANG=en bash -c "$script" dayr
```

**Windows · PowerShell**:

```powershell
& ([scriptblock]::Create((Invoke-RestMethod 'https://raw.githubusercontent.com/CodecWang/day-r/main/tools/configure-compose.ps1'))) -Language en
```

- Enter the absolute path to your photo folder, such as `/volume1/photos` or `D:\Photos`.
- Press Enter to keep read/write access and uploads enabled (recommended), or enter `n` for read-only access.

Check the folder and permissions, then enter `y` to save the configuration, pull the images and start DayR. The installer prints a setup code in the terminal. Open [http://localhost:1224](http://localhost:1224) and enter the code within **15 minutes** to create your administrator account. If the code expires or you lose it, run `docker compose exec api node apps/api/dist/setup.js` in the deployment directory to generate a new one.

### Stop, restart or recreate services

Run these commands in the deployment directory. You don't need to rerun the installer.

| Task                                                        | Command                                                                                      |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Stop services without removing containers                   | `docker compose stop`                                                                        |
| Start stopped services or apply configuration changes       | `docker compose up -d --wait`                                                                |
| Restart services without applying configuration changes     | `docker compose restart`                                                                     |
| Recreate containers and networks while keeping data volumes | Run `docker compose down`, then `docker compose up -d --wait` if the first command succeeds. |

See the [administration guide](docs/operations.md) for library management, account recovery, backups and troubleshooting.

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

Make sure Docker is running and press Enter to accept the default. The script creates `.env` and starts dedicated PostgreSQL and Redis instances with Docker Compose. Confirm initialization of the empty database when prompted. The script then generates and displays the administrator setup code automatically.

#### Option 2: Connect to existing PostgreSQL and Redis services

Prepare a development database with PostgreSQL 17 or newer and pgvector 0.8 or newer. Enter `2` and provide the PostgreSQL and Redis connection details. The script saves them in `.env`. When prompted to issue a setup code, enter `y`.

- If the database is empty, the script asks for confirmation before initializing it.
- Use a dedicated Redis instance with `maxmemory-policy` set to `noeviction`. Never share a database or queue with production.

#### Option 3: Edit `.env` manually

For more control, enter `3`. The script copies `.env.example` to `.env` and exits.

1. Set `DATABASE_URL`, `REDIS_URL` and `LIBRARY_TIME_ZONE`.
2. Point `APP_DATA_ROOT` to a writable directory for application data. List your existing photo directories in `STORAGE_DIRS`, for example `'[{"path":"/srv/photos"}]'`. Keep application data separate from your photos. See [.env.example](.env.example) for optional settings.
3. Save `.env`, rerun `pnpm dev:setup` and enter `y` when prompted to generate a setup code.

<a id="start-dev"></a>

### Start the development environment

Run `pnpm dev` to start Web, API and Worker together. Open [http://localhost:1224](http://localhost:1224) and create your administrator account within **15 minutes** of generating the setup code.

- Options 1 and 2 use `data/dev/photos` for photos. Option 3 uses the directories you configured.
- If the code expires or you lose it, run `pnpm auth:setup` from the repository root to generate a new one.

### Monorepo

DayR uses Nx to manage project dependencies, builds and tests in a single repository. Shared libraries live in [libs](libs). The three main applications live in [apps](apps):

- [Web](apps/web/README.md): The Next.js frontend for browsing photos, searching and managing albums.
- [API](apps/api/README.md): The Fastify backend that authenticates users, checks permissions and manages library data.
- [Worker](apps/worker/README.md): Processes queued jobs to scan photos, extract metadata and generate previews.

Run these commands from the repository root:

```sh
pnpm nx show projects                       # List all projects
pnpm nx show project api                    # Show API configuration and available tasks
pnpm nx graph                               # View the project dependency graph
pnpm nx test web                            # Run Web unit tests
pnpm nx run-many -t lint typecheck          # Lint and type-check projects
pnpm nx run-many -t build -p api worker web # Build all three applications
```
