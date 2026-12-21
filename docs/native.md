# Run DayR without Docker

English · [简体中文](native.cn.md)

## 1. Prepare the environment and build

Follow option 2 or 3 in [Developer setup](../README.md#developer-setup) to connect to existing PostgreSQL and Redis services, install dependencies, initialize the database and generate Prisma Client. Skip `pnpm dev`.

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
- Web uses port `1224` by default and reads `API_PORT` at runtime. Set `API_ORIGIN` on the Web server if the API runs on a separate host. For remote access, configure an [HTTPS reverse proxy](operations.md#remote-access).
- Worker needs no exposed ports.

## 3. Verify the deployment

```sh
curl -fsS http://127.0.0.1:1225/health
```

The health endpoint checks only the API process, not database connectivity or background jobs. Open [http://localhost:1224](http://localhost:1224), complete [first sign-in](operations.md#first-sign-in), scan a photo and verify that a preview appears.
