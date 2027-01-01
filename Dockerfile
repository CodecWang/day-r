# syntax=docker/dockerfile:1
# Run Prisma and Nx natively, even when building a foreign runtime image.
FROM --platform=$BUILDPLATFORM node:26-trixie-slim AS deps
WORKDIR /app
ARG npm_config_registry=https://registry.npmjs.org/
ARG pnpm_config_registry=${npm_config_registry}
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
COPY apps/api/package.json apps/api/
COPY apps/api-e2e/package.json apps/api-e2e/
COPY apps/web/package.json apps/web/
COPY apps/web-e2e/package.json apps/web-e2e/
COPY apps/worker/package.json apps/worker/
COPY libs/db/package.json libs/db/
COPY libs/dto/package.json libs/dto/
COPY libs/queue/package.json libs/queue/

FROM deps AS build
ENV NX_DAEMON=false NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl
RUN pnpm install --frozen-lockfile
COPY . .
ENV DAYR_STANDALONE=1
RUN pnpm --filter @day-r/db exec prisma generate && \
    pnpm nx run-many -t build -p api worker web --parallel=1

FROM node:26-trixie-slim AS production
WORKDIR /app
ARG npm_config_registry=https://registry.npmjs.org/
ARG pnpm_config_registry=${npm_config_registry}
COPY --from=deps /app/ ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
RUN pnpm --filter-prod @day-r/api... --filter-prod @day-r/worker... install --prod --frozen-lockfile
COPY tools/docker/runtime.mjs tools/docker/
RUN node tools/docker/runtime.mjs

FROM node:26-trixie-slim AS heic-build
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev libheif-dev
COPY apps/worker/tools/dayr-heic.c /
RUN gcc -O2 -Wall -Wextra -o /dayr-heic /dayr-heic.c -lheif

FROM node:26-trixie-slim AS runtime
LABEL org.opencontainers.image.licenses="AGPL-3.0-only"
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates libheif1 libheif-plugin-libde265 && \
    rm -rf /var/lib/apt/lists/* && install -d -o node -g node /data
COPY --from=heic-build /dayr-heic /usr/local/bin/
RUN dayr-heic --check
COPY --from=production /runtime/ ./
COPY --from=build /app/libs/db/dist libs/db/dist
COPY --from=build /app/libs/dto/dist libs/dto/dist
COPY --from=build /app/libs/queue/dist libs/queue/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/worker/dist apps/worker/dist
# Use the worker's target-native Sharp, not the copy traced on the build host.
COPY --from=build --exclude=node_modules/.pnpm/@img+* --exclude=node_modules/.pnpm/sharp@* \
    --exclude=node_modules/.pnpm/node_modules/@img /app/apps/web/.next/standalone/ ./
COPY --from=build /app/apps/web/.next/static apps/web/.next/static
COPY apps/web/public apps/web/public
COPY apps/web/scripts/standalone.mjs apps/web/scripts/
COPY apps/web/src/lib/server-config.mjs apps/web/src/lib/
COPY libs/db/prisma/schema.sql /app/schema.sql
COPY tools/docker/init-postgres.sql /app/init-postgres.sql
COPY LICENSE THIRD_PARTY_NOTICES.md /app/
USER node
CMD ["node", "apps/web/scripts/standalone.mjs"]
