# syntax=docker/dockerfile:1
# One image for staging and prod: the Hono server, which serves the API and the built SPA.
# Environment-specific settings (database URLs, secrets, Sentry) come from Fly at runtime.
#
#   docker build -t ping .
#
# The deploy workflows also pass a Sentry token as a build secret, so the build uploads the
# source maps (ADR 0011). Without it, as above, the build skips the upload.
#
# Keep the Node major in step with .nvmrc.
FROM node:26.15.1-slim AS base
ENV CI=true
WORKDIR /app
# Node 25+ ships without corepack, so install the pnpm version package.json pins.
COPY package.json ./
RUN npm install --global --no-fund --no-audit \
      "$(node -p "require('./package.json').packageManager")"

# The manifests every install needs, copied first so a source change keeps the
# dependency layers cached.
FROM base AS manifests
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/

# Builds the SPA into apps/web/dist and the server into apps/server/dist.
FROM manifests AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json tsconfig.json ./
COPY scripts/build-server.ts scripts/
COPY apps/web apps/web
COPY apps/server apps/server
COPY packages/shared packages/shared
RUN pnpm build

# Source maps (ADR 0011): with a token, add debug IDs to the built JavaScript and upload the
# maps to Sentry for this release. With or without one, delete every map, so none reaches
# the image. Sentry applies the maps on its side, so Node never needs --enable-source-maps.
# The token arrives as a build secret: it stays out of the image and its layers, and a
# changed token doesn't bust the cache. SENTRY_RELEASE is the commit, like the release the
# server reads from FLY_IMAGE_REF, and it's declared here so the build above stays cached.
ARG SENTRY_RELEASE
ARG SENTRY_ORG
ENV SENTRY_PROJECT=ping \
    SENTRY_CLI_NO_TELEMETRY=1
RUN --mount=type=secret,id=SENTRY_AUTH_TOKEN \
    set -e; \
    if [ -s /run/secrets/SENTRY_AUTH_TOKEN ]; then \
      if [ -z "$SENTRY_RELEASE" ] || [ -z "$SENTRY_ORG" ]; then \
        echo "Set SENTRY_RELEASE and SENTRY_ORG with the SENTRY_AUTH_TOKEN build secret" >&2; \
        exit 1; \
      fi; \
      export SENTRY_AUTH_TOKEN="$(cat /run/secrets/SENTRY_AUTH_TOKEN)" SENTRY_ORG; \
      pnpm sourcemaps:upload; \
    else \
      echo "No SENTRY_AUTH_TOKEN build secret, so the source maps aren't uploaded."; \
    fi; \
    find apps/web/dist apps/server/dist -name '*.map' -delete

# The server's production dependencies and nothing else.
FROM manifests AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter "@ping/server..."

FROM node:26.15.1-slim
ENV NODE_ENV=production \
    PORT=8080
WORKDIR /app
COPY --from=prod-deps /app ./
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist
USER node
WORKDIR /app/apps/server
EXPOSE 8080
# Plain Node on the prebuilt bundle (scripts/build-server.ts): no pnpm wrapper and no
# TypeScript compiling at startup, because prod has 256 MB. index.ts handles SIGINT and
# SIGTERM, so Node can be PID 1.
CMD ["node", "dist/index.js"]
