# syntax=mirror.gcr.io/docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM mirror.gcr.io/library/node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base
ENV CI=1 HUSKY=0 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/masks/package.json apps/masks/
COPY apps/render/package.json apps/render/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/sakuga-vfx/package.json packages/sakuga-vfx/
COPY .claude/skills/package.json .claude/skills/
RUN npm install --global corepack@0.37.0 && corepack enable && corepack install

FROM base AS build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --filter "@my-home/api..."
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @my-home/api build

FROM base AS viewer
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --filter "@my-home/web..."
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/sakuga-vfx packages/sakuga-vfx
COPY apps/web apps/web
RUN pnpm --filter @my-home/web build:mcp-app

FROM base AS prod-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --prod --ignore-scripts --store-dir /pnpm-store \
      --filter @my-home/api

FROM mirror.gcr.io/library/node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 NODE_OPTIONS=--enable-source-maps
RUN apt-get update \
    && apt-get install -y --no-install-recommends fontconfig fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY apps/api/package.json ./apps/api/
COPY apps/api/drizzle ./apps/api/drizzle
COPY apps/api/media-migrations ./apps/api/media-migrations
COPY apps/api/userdata-migrations ./apps/api/userdata-migrations
COPY apps/api/access-migrations ./apps/api/access-migrations
COPY apps/api/diagnostics-migrations ./apps/api/diagnostics-migrations
COPY data/homes ./data/homes
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=viewer /app/apps/web/mcp-app/dist/viewer.html ./apps/api/mcp-app/viewer.html
COPY apps/web/src/mcp-app/host/host.js ./apps/api/mcp-app/host.js
WORKDIR /app/apps/api
RUN mkdir .data && chown node:node .data
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/server.js"]
