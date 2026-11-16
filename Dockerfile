# syntax=docker/dockerfile:1.7
# Production image of the TanStack Start app (Refs #64).
ARG BUN_VERSION=1.3.14

# ---------------------------------------------------------------------------
# build: install dependencies, build the client and SSR bundles, scan the
# client bundle for server-only content.
# ---------------------------------------------------------------------------
FROM oven/bun:${BUN_VERSION}-slim AS build
WORKDIR /repo
ENV NODE_ENV=production

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .

# A value only the build knows: `check:client` fails if a bundler ever inlines
# `process.env` into the client artifacts. Never set a real secret here.
ARG NFE_PRIVATE_BUNDLE_CANARY=nfe-private-bundle-canary-7c1e4b
ENV NFE_PRIVATE_BUNDLE_CANARY=${NFE_PRIVATE_BUNDLE_CANARY}
# Public browser error reporting, inlined by Vite. Empty = reporting off.
ARG VITE_GLITCHTIP_DSN=
ARG VITE_GLITCHTIP_ENVIRONMENT=production
ARG VITE_RELEASE=
ENV VITE_GLITCHTIP_DSN=${VITE_GLITCHTIP_DSN} \
    VITE_GLITCHTIP_ENVIRONMENT=${VITE_GLITCHTIP_ENVIRONMENT} \
    VITE_RELEASE=${VITE_RELEASE}
RUN bun run build

# ---------------------------------------------------------------------------
# runtime-deps: production dependencies only. The SSR bundle
# externalizes its packages, so they must exist next to `dist/` at runtime.
# ---------------------------------------------------------------------------
FROM oven/bun:${BUN_VERSION}-slim AS runtime-deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

# ---------------------------------------------------------------------------
# runtime: alpine + ffmpeg (media processing spawns ffmpeg/ffprobe) + curl for
# the container health check. Runs as the unprivileged `bun` user. No source,
# no env file: configuration comes from the
# environment at run time (see docs/production.md).
# ---------------------------------------------------------------------------
FROM oven/bun:${BUN_VERSION}-alpine AS runtime
RUN apk add --no-cache ffmpeg curl ca-certificates
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
# Same public browser DSN as the build: its host is allowed in the CSP connect-src.
ARG VITE_GLITCHTIP_DSN=
ENV VITE_GLITCHTIP_DSN=${VITE_GLITCHTIP_DSN}

COPY --chown=bun:bun package.json ./package.json
COPY --from=runtime-deps --chown=bun:bun /app/node_modules ./node_modules
COPY --from=build --chown=bun:bun /repo/dist ./dist
COPY --chown=bun:bun server ./server

USER bun
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT}/healthz" || exit 1
CMD ["bun", "server/production.ts"]
