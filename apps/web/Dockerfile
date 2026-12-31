# syntax=mirror.gcr.io/docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM mirror.gcr.io/library/node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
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

FROM mirror.gcr.io/nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e AS runtime
ENV API_UPSTREAM=http://api:3000 APP_COMMIT="" APP_RELEASE=""
COPY apps/web/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1
