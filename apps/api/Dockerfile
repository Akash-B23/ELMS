# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.24.0 --activate

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --frozen-lockfile --filter @elms/shared --filter @elms/api...

FROM deps AS builder
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
RUN pnpm --filter @elms/shared build \
 && pnpm --filter @elms/api db:generate \
 && pnpm --filter @elms/api build

FROM node:22-alpine AS runtime-base
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S elms && adduser -S elms -G elms \
 && mkdir -p /app/apps/api/uploads && chown -R elms:elms /app
COPY --from=builder --chown=elms:elms /app/node_modules ./node_modules
COPY --from=builder --chown=elms:elms /app/package.json ./package.json
COPY --from=builder --chown=elms:elms /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=builder --chown=elms:elms /app/packages/shared ./packages/shared
COPY --from=builder --chown=elms:elms /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=elms:elms /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder --chown=elms:elms /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=elms:elms /app/apps/api/prisma ./apps/api/prisma

USER elms
WORKDIR /app/apps/api

FROM runtime-base AS worker
CMD ["node", "dist/worker.js"]

FROM runtime-base AS api
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health || exit 1
CMD ["node", "dist/server.js"]
