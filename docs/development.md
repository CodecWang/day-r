# Development and CI

Start with [developer setup](../README.md#developer-setup) or [开发者上手](../README.cn.md#development). For self-hosting without a checkout, use [Docker Compose](../README.md#docker-compose).

## User guide

Keep user workflows, installation, deployment and operations in the
[Starlight site](../apps/docs/). Reserve this directory for development,
design, architecture and technical specifications. Link to the canonical
page rather than duplicating its instructions.

The site is independent of the photo server. After
`pnpm install --frozen-lockfile`, run `pnpm nx dev docs` for live editing.
Edit [Chinese pages](../apps/docs/src/content/docs/) and the corresponding
[English pages](../apps/docs/src/content/docs/en/) together. Add new page
slugs to the sidebar in [astro.config.mjs](../apps/docs/astro.config.mjs).
Everything in [apps/docs/public](../apps/docs/public/) is published, so use public assets only.

Run `pnpm nx build docs` followed by `pnpm nx preview docs` to test the static
site and Pagefind search. No application services or environment files are needed.

[Deploy user guide](../.github/workflows/pages.yml) publishes `apps/docs/dist/`
to GitHub Pages on pushes to `main` that change the guide, public images or
build configuration. To republish, run that workflow manually on `main`.
In **Settings → Pages**, use **GitHub Actions** as the source and set the
custom domain to `dayr.codec.wang`. Point the `dayr` DNS CNAME at
`codecwang.github.io` and enforce HTTPS once the certificate is ready.

## Development commands

Run from the repository root. Use a dedicated development database and queue;
never point the worker at production. Shell variables take precedence over `.env`.
If setup fails or jobs stall, see [local troubleshooting](troubleshooting.md).

- `pnpm dev:setup` installs locked dependencies, generates Prisma Client, builds
  the shared database and queue libraries, checks storage and services, and
  reuses `pnpm auth:setup` for first sign-in. It preserves existing `.env` files,
  claimed accounts and unexpired codes. Run `pnpm auth:setup` to replace a lost code.
- `pnpm dev:doctor` checks the local setup without installing, starting services
  or writing to the database. Required failures return a nonzero status.
- `pnpm dev` runs all three application processes. Ctrl+C stops them, not Docker.
- `pnpm dev:https` runs the same services with [HTTPS on a trusted LAN](dev-https.md).

Without `.env`, interactive setup asks how to configure the two services.
It does not discover containers or probe default ports.

1. **Managed Docker** (Enter, also the non-interactive default): start dedicated containers.
2. **Existing services**: enter PostgreSQL host, port, database, username and
   password, then Redis host, port and optional credentials. Passwords are
   hidden and stored in the private `.env`. Use a dedicated development
   database and queue. Container ports must be reachable from the process
   running setup; internal Compose names only work on the same network.
3. **Manual**: create `.env` from `.env.example` and stop. Edit the URLs and
   storage settings, then rerun setup. Use this for TLS or custom URL options.

Existing `.env` files skip the menu. For a new guided configuration, unset
shell overrides for `DATABASE_URL` and `REDIS_URL` first.

In managed mode, Docker Compose starts PostgreSQL 17 and Redis 8
on loopback ports 15432 and 16379. Keep the generated `.env`: its `DAYR_DEV_ID`
selects the project's persistent volumes. Application data and photos live under
`data/dev/appdata` and `data/dev/photos`. To stop and later restart services:

```sh
docker compose --env-file .env -f tools/dev/compose.yaml stop
pnpm dev:setup
```

For external services, create the database and enable pgvector 0.8+ first.
Use dedicated Redis with `noeviction`. Setup creates the application data directory
and asks before loading the schema into an empty database or issuing an admin
code. It does not migrate existing schemas.

On Windows run the same pnpm commands in PowerShell or Command Prompt.
Use Docker Desktop with Linux containers for managed services. For manual
configuration use `APP_DATA_ROOT=C:/DayR/data` and `STORAGE_DIRS='[{"path":"D:/Photos"}]'`
to avoid escaping backslashes in JSON. Keep `.env` private.

HEIC is optional. Setup checks `DAYR_HEIC_PATH` or `dayr-heic` on `PATH`.
On Windows supply `dayr-heic.exe`; setup skips system package installation.
On macOS and Linux it can build a workspace-local helper in
`node_modules/.bin` and asks before installing missing Homebrew or Debian
packages. For manual installation see the [worker guide](../apps/worker/README.md).
An HEIC warning does not block development with other image formats.

## Workspace map

| Nx project | Responsibility |
| --- | --- |
| [web](../apps/web/README.md) | Next.js photo library, upload and scan progress, bilingual settings, themes and same-origin proxy. Read the [UI guidelines](../apps/web/AGENTS.md) before editing UI. |
| [api](../apps/api/README.md) | Fastify routes, authentication, albums and content sources |
| [worker](../apps/worker/README.md) | BullMQ jobs, image processing and offline recognition |
| [dto](../libs/dto/README.md) | Shared Zod request and response contracts |
| [db](../libs/db/README.md) | PostgreSQL schema, Prisma Client and data access |
| [queue](../libs/queue/README.md) | Job validation, Redis connections and shared storage rules |

Nx names are unscoped; npm packages retain `@day-r/`. `api-e2e` and `web-e2e` use `projectType: "application"` and the `-e2e` suffix so Nx Graph groups them under E2E Tests. Targets can be inferred by plugins as well as explicitly configured.

```sh
pnpm nx graph
pnpm nx show project api
pnpm nx test dto
pnpm nx run-many -t lint typecheck
pnpm nx run-many -t build -p api worker web
pnpm nx start web   # after a production build
```

Nx's Oxlint module-boundary rule checks JavaScript and TypeScript imports. Web and server projects can import their own platform or `platform:shared`; shared libraries can import only shared libraries. These rules do not change E2E task dependencies.

Oxfmt groups `@day-r/` and `@/` imports as internal. It sorts Tailwind classes in `class`, `className`, `@apply`, `cn`, `clsx`, `cva` and `twMerge` using the [Tailwind v4 stylesheet](../apps/web/src/app/global.css). VS Code supports format-on-save.

Web lint uses [oxlint-tailwindcss](https://oxlint-tailwindcss.pages.dev/) with the same stylesheet to check canonical classes, CSS variable shorthand, scale tokens and deprecated utilities. Oxfmt remains responsible for sorting. Review scale suggestions before applying them: replacing pixels with a theme token can change sizing at other root font sizes. Tailwind CSS IntelliSense may suggest additional rewrites, especially for arbitrary selectors.

```sh
pnpm exec oxfmt path/to/file.ts
pnpm exec oxfmt --check 'apps/web/src/**/*.{tsx,css}'
pnpm nx run web:lint
pnpm exec oxlint --fix apps/web/src/path/to/component.tsx
```

## Local commit checks

`pnpm install --frozen-lockfile` installs the [Lefthook pre-commit hook](../lefthook.yml) in a local checkout. If hooks were skipped during installation, run `pnpm exec lefthook install`. To check the current index without committing, run `git hook run pre-commit`.

The hook formats staged JavaScript, TypeScript, JSON, JSONC, CSS and YAML with Oxfmt (excluding `pnpm-lock.yaml`), runs Oxlint without fixes on staged JavaScript and TypeScript, then checks the staged diff for whitespace errors. Lefthook temporarily hides unstaged edits to partially staged files. Formatting changes remain staged even if a later check fails; review them with `git diff --cached` before retrying.

Type checks, builds and tests stay in CI rather than blocking local commits or pushes.

## Tests and continuous integration

The [PR quality gate](architecture/quality-gate.md) compares production bundles, page loads and dependencies against `main` and checks critical side effects. See the guide for budgets, approvals and branch protection.

[Daily CI](../.github/workflows/ci.yml) runs on pull requests, pushes to `main` and manual dispatch. New runs supersede older runs on the same ref. The baseline is the PR base or last successful `main` push, so cancellations and failures don't lose coverage. With a baseline, docs-only changes skip installation and testing unless they affect the user guide or its public images. Without one, or when workspace-wide files change, CI selects all projects.

For `apps/` and `libs/` changes, `pnpm nx show projects --affected` selects projects and dependents. Only `api-e2e` starts PostgreSQL and Redis; only `web-e2e` starts Chromium. Shared DTO changes typically affect both. The checks job summarizes the selection.

[Full regression](../.github/workflows/regression.yml) runs without change filtering on `v*` tags, Sundays at 03:00 Asia/Shanghai (Saturday 19:00 UTC), or via **Actions → Full regression → Run workflow**. Neither CI path requires Nx Cloud.

- CI verifies Node 26's native Temporal and ONNX Runtime's bundled CPU bindings, not the optional GPU installer. Install with `pnpm install --frozen-lockfile`, then validate and generate Prisma Client before checking and building.
- [PostgreSQL integration tests](../libs/db/README.md) load the snapshot into five isolated databases and check Prisma drift. These databases and Redis cover photo attributes, API and worker recognition state, and [ingestion E2E](../apps/api-e2e/README.md#ingestion-e2e). The latter starts its own API and worker and checks HTTP health. Never use a production library, database or queue for tests. No external model weights are required.
- Separate Chromium, Firefox and WebKit jobs exercise the production Web app. Failed browser jobs retain Playwright diagnostics for seven days.
  On Linux, run Firefox under a virtual display for MapLibre WebGL support. Use one worker so browser windows do not interfere with hover and focus: `xvfb-run -a pnpm nx run web-e2e:e2e -- --project=firefox --headed --workers=1`.

## Build a local image

Use BuildKit with the Dockerfile 1.19+ frontend (`COPY --exclude`). From the checkout root, build once and use a separate deployment directory. This avoids confusing the development `.env` with the Compose configuration.

```sh
docker build -t dayr:local .
mkdir ../dayr-local
cp compose.yaml ../dayr-local/
cd ../dayr-local
```

Follow [the Compose configuration steps](https://dayr.codec.wang/en/docker-config/#env). Before starting, set `DAYR_IMAGE=dayr:local` in `.env`. Skip `docker compose pull` and run `docker compose up -d --wait`. PostgreSQL and Redis are pulled if missing. Rebuild after changing source and run `up` again.

For a trusted npm mirror, add `--build-arg npm_config_registry=https://registry.example.org/` to `docker build`, substituting a credential-free URL. Never pass tokens in build arguments.

See the [image size benchmark](architecture/benchmarks/2026-12-18-docker-image.md) for before/after measurements, runtime dependency selection and checks to run after upgrading pnpm, Next.js, Prisma, Sharp or ONNX Runtime.

## Publish a version

Pushing a stable `vMAJOR.MINOR.PATCH` tag to `CodecWang/day-r` runs full regression first. On success, the publish job builds a Linux `amd64`/`arm64` manifest and pushes `ghcr.io/codecwang/day-r:<tag>` with the workflow token. Prisma generation and Nx builds run on the builder's native architecture; production dependencies are installed separately for each target architecture. Scheduled runs, manual runs and prerelease tags do not publish. Nothing deploys to a running server.

The publish job creates a GitHub Release with generated notes and the tagged `compose.yaml` as an asset. Only the highest published stable version updates both `ghcr.io/codecwang/day-r:latest` and the [latest Compose download](https://github.com/CodecWang/day-r/releases/latest/download/compose.yaml). The image alias reuses the multi-platform digest without rebuilding. Publishing is serialized so older runs cannot race a newer release. A rerun can finish an interrupted release without replacing a successfully uploaded asset.

Actions needs package and repository contents write access. Ensure the GHCR package is public and verify an anonymous pull. Use a new tag for each release. The app image includes the SQL snapshot, so users need only the matching Compose file and their own `.env`, not the repository.
