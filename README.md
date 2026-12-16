# DayR

[Product specifications](docs/product-specs/README.md) ·
[Offline people recognition](docs/product-specs/people.md)

Use Node.js 26 or newer. The photo worker uses the native Temporal API.

For a new installation, [initialize an empty MySQL 8.4 database](libs/db/README.md#initializing-a-new-database)
with [schema.sql](libs/db/prisma/schema.sql), then generate Prisma Client.
The [library foundation](docs/product-specs/libraries.md) requires a fresh
database. Do not import the snapshot over an existing installation. No
in-place upgrade from the single-user schema is included. For a Phase 1
library, use the [additive authentication upgrade](libs/db/README.md#phase-2-upgrade).

## API and shared DTOs

- [Fastify API](apps/api/README.md): photo, album, and content source endpoints.
- [Zod DTO library](libs/dto/README.md): shared request and response contracts.
- [Photo worker](apps/worker/README.md): BullMQ/Redis scanning and upload ingestion.
- [Shared queue library](libs/queue/README.md): validated jobs and connection factories.
- [Web app](apps/web/README.md): photo library, albums, upload/scan progress,
  bilingual settings, and themes.
- [Deployment storage](docs/storage.md): shared absolute paths, container mounts,
  bounded directory browsing, and application content sources.

Copy [`.env.example`](.env.example) to `.env` in the workspace root and replace
the placeholder database credentials and media path. Nx automatically loads
this file for both API and worker; `.env` is ignored by Git.
Configure `DATABASE_URL`, `APP_DATA_ROOT`, `STORAGE_DIRS`, and `REDIS_URL` for
your existing Redis instance (default `redis://127.0.0.1:6379`). Then run
`pnpm exec nx serve api` (port 1225) and `pnpm exec nx serve worker` in separate
terminals. The queue prefix is fixed to `day-r`.
Both backend processes use the same storage paths. Select content sources
after startup in [Content sources](docs/product-specs/content-sources.md); they must remain inside deployment
storage roots. In container deployments, configured paths must match container
mount targets; see the deployment storage guide above.
`APP_DATA_ROOT` holds thumbnails, optional local models and temporary upload staging, not photo
originals. Uploads require an explicit `targetDir` inside an enabled
content source; the destination must be writable and not ignored.

Web defaults to port `1224`, and API defaults to `1225`. Set independent
`WEB_PORT` and `API_PORT` values in the root `.env` or deployment environment
to override them, then restart the services. Run Web with
`pnpm exec nx dev web`, or build and use `pnpm exec nx start web`
for production. Worker does not expose a listening port.
The Web API proxy follows `API_PORT` at runtime without rebuilding Web.
For an API on another host/container, set server-only `API_ORIGIN` explicitly.
Only Web needs to be exposed to browsers; keep API, MySQL and Redis on a
trusted/private network.

## First sign-in

Run `pnpm auth:setup` locally from the repository root against the configured
database. Enter the single-use code in Web within 15 minutes and choose a
username and password. Running the command again replaces an unused code;
it cannot reset a claimed account. No email or public registration is needed.

For non-local deployment set `BETTER_AUTH_URL` to the exact public HTTPS
origin of Web, not the internal API URL. Keep the signing key private and
persistent; see [authentication settings](apps/api/README.md#authentication).

## Password changes and administrator recovery

Use **Settings → Account** to change your username or password. Both dialogs
require your current password. Renaming keeps all devices signed in; use the
new username next time. Changing your password signs out every device.

If locked out, run `pnpm auth:reset` from the server's repository root.
Check the database and administrator shown before typing `RESET`. This
revokes the default administrator's logins and prints a new 15-minute
setup code. Reload Web and claim the account with the new code. If the
code expires, run `pnpm auth:setup` again. Keep both commands and their
output private; anyone with the code can claim the administrator.

Recovery preserves the application user, memberships, sources, albums,
ratings and pins. **Do not clear MySQL to reset a password.** Emptying the
tables also removes the bootstrap user and library required by setup.

<a alt="Nx logo" href="https://nx.dev" target="_blank" rel="noreferrer"><img src="https://raw.githubusercontent.com/nrwl/nx/master/images/nx-logo.png" width="45"></a>

✨ Your new, shiny [Nx workspace](https://nx.dev) is ready ✨.

[Learn more about this workspace setup and its capabilities](https://nx.dev/nx-api/next?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects) or run `npx nx graph` to visually explore what was created. Now, let's get you up to speed!

## Run tasks

Nx project names are unscoped (`web`, `web-e2e`, `api`, `api-e2e`, `worker`,
`db`, `dto`, and `queue`); npm package names retain the `@day-r/` scope.
E2E projects use `projectType: "application"` and a `-e2e` name suffix so Nx
Graph groups them under E2E Tests.

`pnpm exec nx run-many -t lint` checks internal JavaScript and TypeScript imports
with Nx's Oxlint module-boundary rule. Web and server projects can import
libraries on their own platform or from `platform:shared`; shared libraries can
only import other shared libraries. This does not change E2E task dependencies.

Oxfmt groups and sorts JavaScript and TypeScript imports, treating `@day-r/` and
`@/` as internal. It also sorts Tailwind CSS classes in `class`/`className`,
`@apply`, and `cn`, `clsx`, `cva`, and `twMerge` calls, using the web app's
Tailwind v4 stylesheet at `apps/web/src/app/global.css`. This runs with VS Code's
format-on-save. To format a file manually, run
`pnpm exec oxfmt path/to/file.ts`. To format existing frontend classes, run
`pnpm exec oxfmt 'apps/web/src/**/*.{tsx,css}'`; add `--check` to verify formatting
without writing files.

To run the dev server for your app, use:

```sh
npx nx dev web
```

To create a production bundle:

```sh
npx nx build web
```

To see all available targets to run for a project, run:

```sh
npx nx show project web
```

These targets are either [inferred automatically](https://nx.dev/concepts/inferred-tasks?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects) or defined in the `project.json` or `package.json` files.

[More about running tasks in the docs &raquo;](https://nx.dev/features/run-tasks?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects)

## Add new projects

While you could add new projects to your workspace manually, you might want to leverage [Nx plugins](https://nx.dev/concepts/nx-plugins?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects) and their [code generation](https://nx.dev/features/generate-code?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects) feature.

Use the plugin's generator to create new projects.

To generate a new application, use:

```sh
npx nx g @nx/next:app demo
```

To generate a new library, use:

```sh
npx nx g @nx/react:lib mylib
```

You can use `npx nx list` to get a list of installed plugins. Then, run `npx nx list <plugin-name>` to learn about more specific capabilities of a particular plugin. Alternatively, [install Nx Console](https://nx.dev/getting-started/editor-setup?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects) to browse plugins and generators in your IDE.

[Learn more about Nx plugins &raquo;](https://nx.dev/concepts/nx-plugins?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects) | [Browse the plugin registry &raquo;](https://nx.dev/plugin-registry?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects)

## Continuous integration

The [PR quality gate](docs/architecture/quality-gate.md) compares production
bundles, page loads and dependency changes against `main`, and tests critical
side effects. See the guide for budgets, approvals and branch protection.

[Daily CI](.github/workflows/ci.yml) runs on pull requests, pushes to `main`
and manual dispatch. New runs supersede older runs on the same ref. It uses
the PR base or last successful `main` push so a failed or cancelled run
does not lose coverage. Documentation-only changes skip dependency installation
and tests. No successful baseline or changes to workspace-wide files (including
the lockfile and CI) select all projects.

For changes in `apps/` or `libs/`, `pnpm nx show projects --affected` selects
projects and their dependents. Only changes affecting `api-e2e` start MySQL
and Redis; only changes affecting `web-e2e` start Chromium. Shared DTO
changes normally trigger both. The checks job summarizes the selected projects.

[Full regression](.github/workflows/regression.yml) reuses these jobs without
change filtering, including Chromium, Firefox and WebKit. It runs on `v*`
tags, Sundays at 03:00 Asia/Shanghai (Saturday 19:00 UTC), or via **Actions →
Full regression → Run workflow**. Neither workflow deploys or needs Nx Cloud.

- Node 26 supplies native Temporal. The worker uses the CPU bindings bundled
  with ONNX Runtime, not the optional GPU installer. CI checks both at startup.
- Install with `pnpm install --frozen-lockfile`, then validate and generate
  Prisma Client before running `pnpm nx run-many -t lint typecheck` and
  `pnpm nx run-many -t build`.
- A separate job runs [MySQL integration tests](libs/db/README.md).
  CI imports the same SQL snapshot into four isolated databases and checks
  for Prisma model drift. These databases and a Redis service cover photo attributes, API and
  worker recognition state, and [ingestion E2E](apps/api-e2e/README.md#ingestion-e2e).
  The latter starts its own API and worker and checks HTTP health. No local
  photo library, external model weights or production credentials are needed.
- Separate Chromium, Firefox and WebKit jobs exercise the production web app.
  Failed browser jobs retain Playwright diagnostics for seven days.

## Install Nx Console

Nx Console is an editor extension that enriches your developer experience. It lets you run tasks, generate code, and improves code autocompletion in your IDE. It is available for VSCode and IntelliJ.

[Install Nx Console &raquo;](https://nx.dev/getting-started/editor-setup?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects)

## Useful links

Learn more:

- [Learn more about this workspace setup](https://nx.dev/nx-api/next?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects)
- [Learn about Nx on CI](https://nx.dev/ci/intro/ci-with-nx?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects)
- [Releasing Packages with Nx release](https://nx.dev/features/manage-releases?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects)
- [What are Nx plugins?](https://nx.dev/concepts/nx-plugins?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects)

And join the Nx community:

- [Discord](https://go.nx.dev/community)
- [Follow us on X](https://twitter.com/nxdevtools) or [LinkedIn](https://www.linkedin.com/company/nrwl)
- [Our Youtube channel](https://www.youtube.com/@nxdevtools)
- [Our blog](https://nx.dev/blog?utm_source=nx_project&utm_medium=readme&utm_campaign=nx_projects)
