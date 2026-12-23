---
title: Run without Docker
description: Build and run all three services with your own PostgreSQL and Redis.
---

## 1. Prepare the environment and build

Prepare Node.js and pnpm as in [Developer setup](https://github.com/CodecWang/day-r#developer-setup). Run `pnpm dev:setup` and choose option 2 or 3 to connect to dedicated PostgreSQL and Redis services. Initialize only an empty database. Skip `pnpm dev`.

Use identical absolute paths for API and worker in `.env`:

```dotenv
APP_DATA_ROOT=/volume1/.day-r
STORAGE_DIRS='[{"path":"/volume1/photos"},{"path":"/volume1/family"}]'
```

Mount SMB/NFS shares on the host first. Use filesystem paths, not network URLs. Application data must be writable; uploads also require write access to their destination.

Use a dedicated, unprivileged system account that can read the original photos and write to the application data directory. Run this command from the repository root:

```sh
pnpm nx run-many -t build -p api worker web
```

## 2. Start the services

Set `NODE_ENV=production` in `.env`. Keep the workspace dependencies and build outputs. Once PostgreSQL and Redis are ready, run each command from the repository root using systemd, another process manager or three separate terminals.

```sh
node --env-file=.env apps/api/dist/main.js
node --env-file=.env apps/worker/dist/main.js
node --env-file=.env apps/web/scripts/next.mjs start --hostname 127.0.0.1
```

Configure all three processes to start on boot, restart on failure and rotate logs.

- API listens on `127.0.0.1:1225` by default. If it runs on a separate host, restrict access to the private network.
- Web uses port `1224` by default and reads `API_PORT` at runtime. Set `API_ORIGIN` on the Web server if the API runs on a separate host. For remote access, configure an [HTTPS reverse proxy](/en/operations/#remote-access).
- Worker needs no exposed ports.

## 3. Verify the deployment

```sh
curl -fsS http://127.0.0.1:1225/health
```

The health endpoint checks only the API process, not database connectivity or background jobs. Use the code from setup for [first sign-in](/en/install/#first-sign-in), scan a photo and verify that a preview appears.

Before upgrading, [back up](/en/backup/) and stop the services. Update source, reinstall locked dependencies, regenerate Prisma Client, rebuild and restart all three processes.
