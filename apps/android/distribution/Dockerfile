# syntax=docker/dockerfile:1
ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-slim AS statements
ARG ENVIRONMENT
WORKDIR /app
COPY tools/android tools/android
COPY apps/android/apps.json apps/android/apps.json
RUN mkdir -p /out/.well-known \
    && node tools/android/cli.mjs statements "${ENVIRONMENT:?the environment whose statements this image serves}" \
       > /out/.well-known/assetlinks.json

FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
COPY apps/android/distribution/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=statements /out /srv
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:8080/healthz || exit 1
