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
RUN pnpm --filter @day-r/db exec prisma generate && \
    pnpm nx run-many -t build -p api worker web --parallel=1

FROM node:26-trixie-slim AS production
WORKDIR /app
ARG npm_config_registry=https://registry.npmjs.org/
ARG pnpm_config_registry=${npm_config_registry}
COPY --from=deps /app/ ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"
RUN pnpm install --prod --frozen-lockfile

FROM node:26-trixie-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && \
    rm -rf /var/lib/apt/lists/* && install -d -o node -g node /data
COPY --from=production /app/ ./
COPY --from=build /app/libs/db/dist libs/db/dist
COPY --from=build /app/libs/dto/dist libs/dto/dist
COPY --from=build /app/libs/queue/dist libs/queue/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/worker/dist apps/worker/dist
COPY --from=build --chown=node:node /app/apps/web/.next apps/web/.next
COPY apps/web/public apps/web/public
COPY apps/web/next.config.js apps/web/
COPY apps/web/scripts/next.mjs apps/web/scripts/
COPY apps/web/src/lib/server-config.mjs apps/web/src/lib/
COPY libs/db/prisma/schema.sql /app/schema.sql
USER node
CMD ["node", "apps/web/scripts/next.mjs", "start"]
