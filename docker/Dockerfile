# Three images from one file:
#   docker build -f docker/Dockerfile --target api .      the API and its commands
#   docker build -f docker/Dockerfile --target worker .   the jobs, the PDF browser, migrations
#   docker build -f docker/Dockerfile --target web .      Caddy with the web app
# A test keeps the versions below equal to .nvmrc, package.json and the lockfile.

FROM node:26.14.0-bookworm-slim AS node

# Playwright's own image has the browser, OpenSSL and every other library that the worker needs.
FROM mcr.microsoft.com/playwright:v1.66.1-noble AS browser
COPY --from=node /usr/local/bin/node /usr/local/bin/node

# ---- Build ----
FROM node AS source
RUN npm install --global pnpm@9.15.9
WORKDIR /app
# Download first, so that a change of our code does not download everything again.
COPY pnpm-lock.yaml ./
RUN pnpm fetch --ignore-scripts
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY scripts/bundle.mjs scripts/
COPY packages packages
COPY apps apps
RUN pnpm install --frozen-lockfile --offline --ignore-scripts \
  && pnpm --filter @ds/db exec prisma generate

FROM source AS server-build
RUN pnpm --filter @ds/api --filter @ds/worker build

FROM source AS web-build
# These values become part of the public web app.
ARG EXPO_PUBLIC_API_URL
ARG EXPO_PUBLIC_SENTRY_DSN=
ARG EXPO_PUBLIC_SUPPORT_CONTACT=
ARG EXPO_PUBLIC_APP_ENV=
ARG EXPO_PUBLIC_APP_RELEASE=
RUN test -n "$EXPO_PUBLIC_API_URL" && CI=1 EXPO_OFFLINE=1 pnpm --filter @ds/app build

# ---- API ----
# Only the packages that a program needs while it runs, in the versions of the lockfile.
# "pnpm deploy" would be shorter, but pnpm 9 ignores the lockfile there.
FROM source AS api-packages
WORKDIR /packages
RUN cd /app && cp --parents package.json pnpm-lock.yaml pnpm-workspace.yaml \
  packages/*/package.json apps/api/package.json /packages/
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@ds/api..." \
  --config.shamefully-hoist=true
# Prisma's command line comes along with its client. The API never runs it, so leave it out.
RUN cd node_modules/.pnpm && rm -rf prisma@* @prisma+engines@* @prisma+studio-core@* \
  @prisma+dev@* @prisma+config@* @electric-sql+* effect@* mysql2@* typescript@* elkjs@*

FROM node AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-packages /packages ./
COPY docker/rds-ca.pem /etc/ssl/rds-ca.pem
COPY --from=server-build /app/apps/api/dist apps/api/dist
# How to run this version. The server takes these files out of the image.
COPY docker-compose.prod.yml deploy/server/ deploy/
USER 1000:1000
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=4s --start-period=30s --start-interval=1s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "apps/api/dist/index.js"]

# ---- Worker, and the commands that need more than Node ----
FROM browser AS worker-packages
RUN npm install --global pnpm@9.15.9
WORKDIR /packages
COPY --from=source /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=source /app/packages/db/package.json packages/db/
COPY --from=source /app/packages/integrations/package.json packages/integrations/
COPY --from=source /app/packages/shared/package.json packages/shared/
COPY --from=source /app/apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@ds/worker..." \
  --config.shamefully-hoist=true
# Fetch Prisma's migration engine for exactly this system, and stop if it did not arrive.
RUN cd node_modules/.pnpm/@prisma+engines@*/node_modules/@prisma/engines \
  && node scripts/postinstall.js && ls schema-engine-*

FROM browser AS worker
ENV NODE_ENV=production
WORKDIR /app
COPY --from=worker-packages /packages ./
COPY docker/rds-ca.pem /etc/ssl/rds-ca.pem
# Our SQL files, for "migrate".
COPY packages/db/prisma.config.ts packages/db/
COPY packages/db/prisma packages/db/prisma
COPY apps/worker/assets apps/worker/assets
COPY --from=server-build /app/apps/worker/dist apps/worker/dist
USER 1000:1000
# The worker touches this file with every heartbeat, twice a minute.
HEALTHCHECK --interval=15s --timeout=4s --start-period=60s --start-interval=2s --retries=3 \
  CMD ["node", "-e", "process.exit(Date.now() - require('fs').statSync('/tmp/driving-school-worker').mtimeMs < 90000 ? 0 : 1)"]
CMD ["node", "--enable-source-maps", "apps/worker/dist/index.js"]

# ---- Web ----
FROM caddy:2.11.9-alpine AS web
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/app/dist /srv
