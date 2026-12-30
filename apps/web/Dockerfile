# syntax=mirror.gcr.io/docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM mirror.gcr.io/library/node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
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
RUN corepack enable && corepack install
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --filter "@my-home/web..."
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/sakuga-vfx packages/sakuga-vfx
COPY apps/web apps/web
COPY tools/info-tips tools/info-tips
ARG VITE_BUILD_ID=dev
ARG INFO_TIPS=optional
RUN pnpm --filter @my-home/web build \
    && if [ "$INFO_TIPS" = required ]; then node tools/info-tips/check.mjs apps/web/dist/info-tips; fi

FROM mirror.gcr.io/nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6 AS runtime
ENV API_UPSTREAM=http://api:3000 APP_COMMIT="" APP_RELEASE=""
COPY apps/web/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1
